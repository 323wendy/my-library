/* ============================================================
   나만의 기록 — 금고 (첫 화면 잠금 + 기록 전체 암호화)

   · 앱을 열면 첫 화면에 비밀번호 잠금이 나오고, 비밀번호를 넣어야
     기록이 열립니다. 한 번 열면 새로고침/탭을 닫기 전까지 메모리에만 남습니다.
   · 열쇠는 비밀번호에서 PBKDF2-SHA256(반복 210,000회)로 만들고,
     모든 기록(books · videos · webtoons · diary)은 AES-GCM으로 암호화해
     *.enc.json 으로 저장합니다. → 공개 저장소여도 내용이 보이지 않습니다.
   · 열쇠와 비밀번호는 이 기기 메모리에만 있고 어디에도 저장하지 않습니다.
     공개로 올라가는 것은 salt와 암호문(vault.enc.json, *.enc.json)뿐입니다.
   ============================================================ */
(function (root) {
  'use strict';

  var C = root.Shelf;
  var HEADER_FILE = 'vault.enc.json';
  var LS_HEADER = 'reading-app:vault:header';     /* 공개 머리말(salt·iter·확인용 암호문) 캐시 */
  var LS_PREFIX = 'reading-app:vault:';           /* 암호문 캐시(평문 아님) */
  var CFG_KEY = 'reading-app:sync';               /* 앱 동기화 설정(같은 토큰·저장소) */
  var API = 'https://api.github.com';
  var DEFAULT_REPO = '323wendy/my-library';
  var ITER = 210000;
  var MIN_LEN = 4;
  var CHECK_TEXT = '나만의 기록 금고';

  var hooks = {};
  var els = {};
  var st = {
    header: null,        /* 공개 머리말 {v, alg, kdf, iter, salt, check} */
    key: null,           /* CryptoKey (메모리에만) */
    salt: '',
    iter: ITER,
    unlocked: false,
    busy: false,
    mode: 'locked',      /* locked | setup | open */
    token: '',
    repo: DEFAULT_REPO,
    branch: 'main',
    keys: {},            /* salt|iter → CryptoKey */
    lastError: ''
  };

  var ui = { mode: 'unlock', buf: '', first: '' };

  /* ---------------- 작은 도우미 ---------------- */

  function $(id) { return document.getElementById(id); }

  function subtle() {
    return (root.crypto && root.crypto.subtle) ? root.crypto.subtle : null;
  }

  function cryptoOK() {
    return !!(subtle() && root.crypto && typeof root.crypto.getRandomValues === 'function');
  }

  function randomBytes(n) {
    var a = new Uint8Array(n);
    root.crypto.getRandomValues(a);
    return a;
  }

  function toB64(bytes) {
    var arr = new Uint8Array(bytes);
    var bin = '';
    for (var i = 0; i < arr.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
    }
    return root.btoa(bin);
  }

  function fromB64(text) {
    var bin = root.atob(String(text || ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function enc(text) { return new TextEncoder().encode(String(text)); }
  function dec(bytes) { return new TextDecoder('utf-8').decode(new Uint8Array(bytes)); }

  function randId() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') {
      try { return root.crypto.randomUUID(); } catch (e) { /* noop */ }
    }
    return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function hm(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var h = d.getHours();
    var m = ('0' + d.getMinutes()).slice(-2);
    var ap = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (!hh) hh = 12;
    return ap + ' ' + hh + ':' + m;
  }

  /* ---------------- 암호화 ---------------- */

  function deriveKey(password, saltBytes, iter) {
    var s = subtle();
    return s.importKey('raw', enc(password), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return s.deriveKey(
        { name: 'PBKDF2', salt: saltBytes, iterations: iter || ITER, hash: 'SHA-256' },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    });
  }

  /* salt마다 열쇠를 하나씩 만들어 둡니다(비밀번호를 바꿔도 예전 파일을 열 수 있게). */
  function keyFor(salt, iter) {
    var k = String(salt) + '|' + String(iter || ITER);
    if (st.keys[k]) return Promise.resolve(st.keys[k]);
    return deriveKey(st.busyPassword || '', fromB64(salt), iter).then(function (key) {
      st.keys[k] = key;
      return key;
    });
  }

  function encryptWith(key, salt, iter, text) {
    var iv = randomBytes(12);
    return subtle().encrypt({ name: 'AES-GCM', iv: iv }, key, enc(text)).then(function (buf) {
      return {
        v: 1,
        alg: 'AES-GCM',
        kdf: 'PBKDF2-SHA256',
        iter: iter || ITER,
        salt: salt,
        iv: toB64(iv),
        data: toB64(buf),
        savedAt: new Date().toISOString()
      };
    });
  }

  function decryptWith(key, envelope) {
    return subtle().decrypt({ name: 'AES-GCM', iv: fromB64(envelope.iv) }, key, fromB64(envelope.data))
      .then(function (buf) { return dec(buf); });
  }

  function isEnvelope(o) {
    return !!(o && typeof o === 'object' && o.alg === 'AES-GCM' && o.salt && o.iv && o.data);
  }

  /* 금고 머리말은 암호문과 모양이 다릅니다(확인용 암호문이 check 안에). */
  function isHeader(o) {
    return !!(o && typeof o === 'object' && o.alg === 'AES-GCM' && o.salt && o.check && o.check.iv && o.check.data);
  }

  /* 지금 열쇠로 무엇이든 암호문으로 감쌉니다. */
  function encryptJSON(value, key, salt, iter) {
    var k = key || st.key;
    var s = salt || st.salt;
    var itr = iter || st.iter;
    if (!k || !s) return Promise.reject(new Error('금고가 잠겨 있어요.'));
    var text = typeof value === 'string' ? value : JSON.stringify(value);
    return encryptWith(k, s, itr, text);
  }

  /* 암호문을 풉니다. (envelope에 적힌 salt로 그 열쇠를 찾습니다) */
  function decryptJSON(envelope) {
    if (!isEnvelope(envelope)) {
      /* 암호문이 아니면(예전 평문) 그대로 돌려줍니다. */
      return Promise.resolve(envelope);
    }
    return keyFor(envelope.salt, envelope.iter).then(function (key) {
      return decryptWith(key, envelope).then(function (text) {
        return JSON.parse(text);
      });
    });
  }

  function exportEnvelopeText(envelope) {
    return JSON.stringify(envelope, null, 2) + '\n';
  }

  /* ---------------- 설정(토큰·저장소) ---------------- */

  function readCfg() {
    try {
      var d = JSON.parse(root.localStorage.getItem(CFG_KEY) || 'null') || {};
      if (typeof d.token === 'string') st.token = d.token;
      if (typeof d.repo === 'string' && d.repo) st.repo = d.repo;
    } catch (e) { /* noop */ }
  }

  function hasToken() { return !!st.token; }

  /* ---------------- 머리말(공개 정보) ---------------- */

  function readLocalHeader() {
    try {
      var d = JSON.parse(root.localStorage.getItem(LS_HEADER) || 'null');
      return isHeader(d) ? d : null;
    } catch (e) { return null; }
  }

  function writeLocalHeader(h) {
    try { root.localStorage.setItem(LS_HEADER, JSON.stringify(h)); } catch (e) { /* noop */ }
  }

  function parseHeader(text) {
    if (!text) return null;
    try {
      var d = JSON.parse(text);
      return isHeader(d) ? d : null;
    } catch (e) { return null; }
  }

  function request(method, url, body) {
    readCfg();
    var headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (st.token) headers['Authorization'] = 'Bearer ' + st.token;
    var opts = { method: method, headers: headers, mode: 'cors', cache: 'no-store', credentials: 'omit' };
    if (body) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(API + url, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error(friendlyError(res.status, data));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    }, function () {
      var err = new Error('인터넷에 연결하지 못했어요.');
      err.status = 0;
      throw err;
    });
  }

  function friendlyError(status, data) {
    var api = (data && data.message) || '';
    if (status === 401) return '동기화 토큰이 만료됐어요. 설정에서 다시 연결해 주세요.';
    if (status === 403) return /rate limit/i.test(api) ? 'GitHub 요청 한도를 넘었어요.' : '이 토큰으로는 저장소에 쓸 수 없어요.';
    if (status === 404) return '저장소에서 파일을 찾지 못했어요.';
    if (status === 409 || status === 422) return '다른 기기에서 먼저 저장했어요.';
    if (status >= 500) return 'GitHub가 잠시 응답하지 않아요.';
    return api || '저장소와 통신하지 못했어요.';
  }

  function filePath(file) {
    return '/repos/' + st.repo + '/contents/' + file;
  }

  function readRemoteText(file) {
    readCfg();
    if (st.token) {
      var url = filePath(file) + '?ref=' + encodeURIComponent(st.branch) + '&_=' + Date.now();
      return request('GET', url).then(function (data) {
        var text = '';
        if (data && data.content) {
          try { text = C.base64ToUtf8(data.content); } catch (e) { text = ''; }
        }
        return { text: text, sha: (data && data.sha) || null };
      }, function (err) {
        if (err.status === 404) return { text: '', sha: null, missing: true };
        throw err;
      });
    }
    /* 토큰이 없을 때도 공개된 파일은 읽을 수 있어요(읽기만). */
    if (!root.location || !/^https?:$/.test(root.location.protocol)) {
      return Promise.resolve({ text: '', sha: null, missing: true });
    }
    return fetch(file + '?t=' + Date.now(), { cache: 'no-store' }).then(function (res) {
      if (!res || !res.ok) return { text: '', sha: null, missing: true };
      return res.text().then(function (text) { return { text: text, sha: null }; });
    }, function () { return { text: '', sha: null, missing: true }; });
  }

  function putRemoteText(file, text, sha, message) {
    readCfg();
    if (!st.token) return Promise.reject(new Error('동기화 토큰이 없어 이 기기에만 저장했어요.'));
    var body = { message: message || '나만의 기록 암호화 저장', content: C.utf8ToBase64(text), branch: st.branch };
    if (sha) body.sha = sha;
    return request('PUT', filePath(file), body).then(function (res) {
      return { sha: (res && res.content && res.content.sha) || sha || null };
    });
  }

  function deleteRemoteText(file, sha, message) {
    readCfg();
    if (!st.token) return Promise.reject(new Error('동기화 토큰이 없어요.'));
    return request('DELETE', filePath(file), { message: message, sha: sha, branch: st.branch });
  }

  /* 공개 머리말 읽기: GitHub(토큰) → 사이트(공개 파일) 순서로 확인합니다. */
  function readRemoteHeader() {
    var tried = [];
    function attempt() {
      return readRemoteText(HEADER_FILE).then(function (r) {
        var h = parseHeader(r.text);
        if (h) return h;
        return null;
      }, function (err) { tried.push(err); return null; });
    }
    readCfg();
    if (st.token) {
      return attempt().then(function (h) {
        if (h) return h;
        return fetchSiteHeader();
      });
    }
    return fetchSiteHeader();
  }

  function fetchSiteHeader() {
    if (!root.location || !/^https?:$/.test(root.location.protocol)) return Promise.resolve(null);
    return fetch(HEADER_FILE + '?t=' + Date.now(), { cache: 'no-store' }).then(function (res) {
      if (!res || !res.ok) return null;
      return res.text().then(function (text) { return parseHeader(text); });
    }, function () { return null; });
  }

  function sameHeader(a, b) {
    return !!(a && b && a.salt === b.salt && String(a.iter) === String(b.iter));
  }

  /* 열려 있는 기기에서 새 비밀번호로 머리말을 만들고, 연결된 저장소에도 올립니다. */
  function makeHeader(password, saltB64, iter) {
    return deriveKey(password, fromB64(saltB64), iter).then(function (key) {
      return encryptWith(key, saltB64, iter, CHECK_TEXT).then(function (check) {
        return {
          v: 1,
          app: '나만의 기록',
          kind: 'vault',
          alg: 'AES-GCM',
          kdf: 'PBKDF2-SHA256',
          iter: iter,
          salt: saltB64,
          check: { iv: check.iv, data: check.data },
          updatedAt: new Date().toISOString()
        };
      });
    });
  }

  /* 열쇠가 이 머리말의 열쇠인지 확인용 암호문을 풀어 봅니다. */
  function verifyHeader(header, password) {
    if (!header || !header.check) return Promise.reject(new Error('금고 정보가 없어요.'));
    var iter = Number(header.iter) || ITER;
    return deriveKey(password, fromB64(header.salt), iter).then(function (key) {
      var fake = { alg: 'AES-GCM', iv: header.check.iv, data: header.check.data, salt: header.salt, iter: iter };
      return decryptWith(key, fake).then(function (text) {
        if (String(text).indexOf(CHECK_TEXT) !== 0) throw new Error('비밀번호가 맞지 않아요.');
        return key;
      });
    });
  }

  /* ---------------- 이 기기 암호문 캐시 ---------------- */

  function localKey(name) {
    return LS_PREFIX + name.replace(/[^a-z0-9:_-]/gi, '_');
  }

  function localGet(name) {
    var raw = null;
    try { raw = root.localStorage.getItem(localKey(name)); } catch (e) { return Promise.resolve(null); }
    if (!raw) return Promise.resolve(null);
    var envelope = null;
    try { envelope = JSON.parse(raw); } catch (e) { return Promise.resolve(null); }
    if (!isEnvelope(envelope)) return Promise.resolve(null);
    return decryptJSON(envelope).then(function (value) { return value; }, function () { return null; });
  }

  function localSet(name, value) {
    if (!st.unlocked || !st.key) return Promise.reject(new Error('금고가 잠겨 있어요.'));
    return encryptJSON(value).then(function (envelope) {
      try {
        root.localStorage.setItem(localKey(name), JSON.stringify(envelope));
        return true;
      } catch (e) {
        /* 브라우저 저장 공간이 가득 찼을 때: 화면은 그대로 쓰고 다음에 다시 시도합니다. */
        return false;
      }
    }, function () { return false; });
  }

  function localRemove(name) {
    try { root.localStorage.removeItem(localKey(name)); } catch (e) { /* noop */ }
  }

  /* ---------------- 기록 파일(암호문) 읽기/쓰기 ---------------- */

  function encName(file) {
    return String(file).replace(/\.json$/i, '.enc.json');
  }

  /* 암호문 파일 → {data, sha, missing} / 암호문이 아니면 missing 처리 */
  function readEnc(file) {
    return readRemoteText(file).then(function (r) {
      if (r.missing || !r.text) return { data: null, sha: r.sha || null, missing: true };
      var parsed = null;
      try { parsed = JSON.parse(r.text); } catch (e) { parsed = null; }
      if (!isEnvelope(parsed)) return { data: null, sha: r.sha || null, missing: true, notEnc: true };
      return decryptJSON(parsed).then(function (data) {
        return { data: data, sha: r.sha || null, missing: false };
      });
    });
  }

  /* 예전 평문 파일 읽기(처음 암호화로 옮길 때만 씁니다). */
  function readPlain(file) {
    return readRemoteText(file).then(function (r) {
      if (r.missing || !r.text) return { data: null, sha: r.sha || null, missing: true };
      var parsed = null;
      try { parsed = JSON.parse(r.text); } catch (e) { parsed = null; }
      if (parsed === null) return { data: null, sha: r.sha || null, missing: true };
      return { data: parsed, sha: r.sha || null, missing: false };
    });
  }

  function writeEnc(file, value, sha, message) {
    return encryptJSON(value).then(function (envelope) {
      var text = exportEnvelopeText(envelope);
      return putRemoteText(file, text, sha, message).then(function (r) {
        return { sha: r.sha, text: text };
      });
    });
  }

  /* 저장소에 금고 머리말이 없으면 지금 머리말을 올립니다(다른 기기가 같은 비밀번호를 쓸 수 있게). */
  function ensureRemoteHeader() {
    readCfg();
    if (!st.token || !st.header) return Promise.resolve({ ok: false, reason: 'no-token' });
    return readRemoteText(HEADER_FILE).then(function (r) {
      if (r.text) return { ok: true, already: true };
      var text = JSON.stringify(st.header, null, 2) + '\n';
      return putRemoteText(HEADER_FILE, text, r.sha, '나만의 기록 금고 머리말').then(function () {
        return { ok: true };
      });
    }, function () { return { ok: false }; });
  }

  /* ---------------- 잠금 화면 ---------------- */

  function showLock() {
    if (!els.screen) return;
    els.screen.hidden = false;
    var app = $('app');
    if (app) app.hidden = true;
    renderLock();
    setTimeout(function () {
      if (els.input && !els.input.hidden) { try { els.input.focus(); } catch (e) { /* noop */ } }
    }, 60);
  }

  function hideLock() {
    if (els.screen) els.screen.hidden = true;
    var app = $('app');
    if (app) app.hidden = false;
    document.body.classList.remove('is-locked');
  }

  function renderLock() {
    var setup = ui.mode === 'setup';
    if (els.title) els.title.textContent = setup ? '금고 만들기' : '나만의 기록';
    if (els.lead) {
      els.lead.textContent = setup
        ? '처음 쓰는 비밀번호를 정해 주세요.'
        : '비밀번호를 넣으면 기록이 열려요.';
    }
    if (els.emoji) els.emoji.textContent = setup ? '🔐' : '🗂️';
    if (els.confirmWrap) els.confirmWrap.hidden = !setup;
    if (els.submit) els.submit.textContent = setup ? '금고 만들기' : '열기';
    if (els.note) {
      els.note.textContent = setup
        ? '이 비밀번호는 어디에도 저장되지 않아요. 잊으면 기록을 열 수 없으니 꼭 기억해 주세요.'
        : '';
    }
    if (els.hint) els.hint.hidden = setup;
    if (els.msg) { els.msg.textContent = ''; els.msg.hidden = true; }
    if (els.input) {
      els.input.value = '';
      els.input.placeholder = setup ? '새 비밀번호 (4자 이상)' : '비밀번호';
      els.input.autocomplete = setup ? 'new-password' : 'current-password';
    }
    if (els.confirm) els.confirm.value = '';
  }

  function lockError(text) {
    if (!els.msg) return;
    els.msg.textContent = text;
    els.msg.hidden = false;
    if (els.card) {
      els.card.classList.remove('shake');
      void els.card.offsetWidth;
      els.card.classList.add('shake');
    }
  }

  function setBusy(on) {
    st.busy = on;
    if (els.submit) els.submit.disabled = on;
    if (els.input) els.input.disabled = on;
    if (els.confirm) els.confirm.disabled = on;
    if (els.lead && on) els.lead.textContent = ui.mode === 'setup' ? '금고를 만들고 있어요…' : '확인하고 있어요…';
    if (!on) renderLeadOnly();
  }

  function renderLeadOnly() {
    var setup = ui.mode === 'setup';
    if (els.lead) {
      els.lead.textContent = setup
        ? '처음 쓰는 비밀번호를 정해 주세요.'
        : '비밀번호를 넣으면 기록이 열려요.';
    }
  }

  /* ---------------- 열기 / 만들기 ---------------- */

  function setupVault(password) {
    if (password.length < MIN_LEN) {
      lockError('비밀번호는 ' + MIN_LEN + '자 이상으로 정해 주세요.');
      return Promise.resolve({ ok: false });
    }
    if (!cryptoOK()) {
      lockError('이 브라우저에서는 암호화를 쓸 수 없어요. 크롬·사파리 최신 버전에서 열어 주세요.');
      return Promise.resolve({ ok: false });
    }
    var salt = toB64(randomBytes(16));
    return makeHeader(password, salt, ITER).then(function (header) {
      st.busyPassword = password;
      return verifyHeader(header, password).then(function (key) {
        st.header = header;
        st.key = key;
        st.salt = header.salt;
        st.iter = Number(header.iter) || ITER;
        st.keys[header.salt + '|' + st.iter] = key;
        writeLocalHeader(header);
        st.unlocked = true;
        st.created = true;
        st.mode = 'open';
        ensureRemoteHeader().catch(function () {});
        return { ok: true };
      });
    });
  }

  function tryUnlock(password) {
    var candidates = [];
    var local = readLocalHeader();
    return readRemoteHeader().then(function (remote) {
      if (remote) candidates.push(remote);
      if (local && !sameHeader(local, remote)) candidates.push(local);
      if (!candidates.length && local) candidates.push(local);
      var i = 0;
      function next() {
        if (i >= candidates.length) return Promise.resolve(null);
        var h = candidates[i++];
        return verifyHeader(h, password).then(function (key) {
          return { header: h, key: key };
        }, function () { return next(); });
      }
      return next();
    }).then(function (found) {
      if (!found) return { ok: false, message: '비밀번호가 맞지 않아요.' };
      st.busyPassword = password;
      st.header = found.header;
      st.key = found.key;
      st.salt = found.header.salt;
      st.iter = Number(found.header.iter) || ITER;
      st.keys[st.salt + '|' + st.iter] = found.key;
      writeLocalHeader(found.header);
      st.unlocked = true;
      st.mode = 'open';
      return { ok: true };
    });
  }

  function submit() {
    if (st.busy) return;
    var password = els.input ? els.input.value : '';
    if (!password) {
      lockError('비밀번호를 넣어 주세요.');
      return;
    }
    if (ui.mode === 'setup') {
      if (els.confirm && password !== els.confirm.value) {
        lockError('두 번 넣은 비밀번호가 달라요. 다시 확인해 주세요.');
        return;
      }
    }
    setBusy(true);
    var job = ui.mode === 'setup' ? setupVault(password) : tryUnlock(password);
    job.then(function (r) {
      setBusy(false);
      if (!r || !r.ok) {
        lockError((r && r.message) || '비밀번호가 맞지 않아요.');
        if (els.input) { els.input.value = ''; try { els.input.focus(); } catch (e) { /* noop */ } }
        return;
      }
      st.lastError = '';
      ui.mode = 'unlock';
      hideLock();
      var created = !!st.created;
      st.created = false;
      if (typeof hooks.onUnlock === 'function') {
        try { hooks.onUnlock({ created: created }); } catch (e) { /* noop */ }
      }
    }, function (err) {
      setBusy(false);
      lockError((err && err.message) || '확인하지 못했어요. 잠시 뒤 다시 해 주세요.');
    });
  }

  /* 다시 잠그기 — 메모리의 열쇠와 기록을 지우고 잠금 화면으로 돌아갑니다. */
  function lock(opts) {
    st.unlocked = false;
    st.key = null;
    st.salt = '';
    st.keys = {};
    st.busyPassword = '';
    st.mode = 'locked';
    ui = { mode: 'unlock', buf: '', first: '' };
    if (typeof hooks.onLock === 'function') {
      try { hooks.onLock(opts || {}); } catch (e) { /* noop */ }
    }
    ui.mode = st.header ? 'unlock' : 'setup';
    showLock();
  }

  /* ---------------- 예전 평문 정리(사용자가 직접 누를 때만) ---------------- */

  /* books.json · videos.json · webtoons.json 같은 평문 파일을 지웁니다.
     암호문 파일이 모두 있고 잘 열리는지 확인한 뒤에만 지웁니다. */
  function purgePlaintext() {
    var files = ['books.json', 'videos.json', 'webtoons.json'];
    if (!st.token) return Promise.resolve({ ok: false, message: '동기화 토큰이 없어 저장소 파일을 지울 수 없어요.' });
    var done = [];
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () {
        return readEnc(encName(file)).then(function (r) {
          if (!r || r.missing) throw new Error(encName(file) + ' 암호문이 아직 없어요. 먼저 동기화해 주세요.');
          return readRemoteText(file);
        }).then(function (r) {
          if (!r || r.missing) return null;
          return deleteRemoteText(file, r.sha, '평문 기록 정리(암호화 완료)').then(function () { done.push(file); });
        });
      });
    });
    return chain.then(function () {
      return { ok: true, removed: done };
    }, function (err) {
      return { ok: false, message: (err && err.message) || '평문 파일을 지우지 못했어요.' };
    });
  }

  /* ---------------- 시작 ---------------- */

  function collectEls() {
    els = {
      screen: $('lock-screen'),
      card: $('lock-card'),
      title: $('lock-title'),
      lead: $('lock-lead'),
      emoji: $('lock-emoji'),
      input: $('lock-input'),
      confirm: $('lock-confirm'),
      confirmWrap: $('lock-confirm-wrap'),
      submit: $('lock-submit'),
      msg: $('lock-msg'),
      note: $('lock-note'),
      hint: $('lock-hint'),
      show: $('lock-show')
    };
  }

  function bindLockUI() {
    var form = $('lock-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        submit();
      });
    }
    if (els.show) {
      els.show.addEventListener('click', function () {
        if (!els.input) return;
        var on = els.input.type === 'password';
        els.input.type = on ? 'text' : 'password';
        els.show.textContent = on ? '숨기기' : '보기';
        els.show.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
  }

  function init(h) {
    hooks = h || {};
    collectEls();
    bindLockUI();
    if (!els.screen) return;
    readCfg();
    st.mode = 'locked';
    document.body.classList.add('is-locked');

    /* 공개 머리말이 있는지 확인해 '처음 만들기'와 '열기'를 고릅니다. */
    readRemoteHeader().then(function (remote) {
      var header = remote || readLocalHeader();
      if (header) {
        st.header = header;
        writeLocalHeader(header);
        ui.mode = 'unlock';
      } else {
        ui.mode = 'setup';
      }
      showLock();
      if (typeof hooks.onReady === 'function') {
        try { hooks.onReady({ hasVault: !!header }); } catch (e) { /* noop */ }
      }
    }, function () {
      ui.mode = readLocalHeader() ? 'unlock' : 'setup';
      showLock();
    });
  }

  root.ShelfVault = {
    init: init,
    lock: lock,
    isUnlocked: function () { return st.unlocked; },
    hasVault: function () { return !!st.header; },
    header: function () { return st.header; },
    salt: function () { return st.salt; },
    /* 암호화·복호화 */
    encrypt: function (value) { return encryptJSON(value); },
    decrypt: function (envelope) { return decryptJSON(envelope); },
    encryptText: function (text) {
      return encryptJSON(String(text)).then(function (envelope) { return exportEnvelopeText(envelope); });
    },
    isEnvelope: isEnvelope,
    /* 이 기기 암호문 캐시 */
    localGet: localGet,
    localSet: localSet,
    localRemove: localRemove,
    /* 저장소 파일 */
    encName: encName,
    readEnc: readEnc,
    readPlain: readPlain,
    writeEnc: writeEnc,
    readText: readRemoteText,
    ensureRemoteHeader: ensureRemoteHeader,
    purgePlaintext: purgePlaintext,
    /* 설정 */
    reloadConfig: readCfg,
    hasToken: hasToken,
    repo: function () { return st.repo; },
    /* 예전 이름 호환 */
    _crypto: { deriveKey: deriveKey, toB64: toB64, fromB64: fromB64, keyFor: keyFor }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
