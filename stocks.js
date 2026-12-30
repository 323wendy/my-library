/* ============================================================
   나만의 기록 — 📈 주식 탭 (my-stocks 통합)

   · '나만의 주식 기록'의 화면·계산·시세를 그대로 옮겨 왔습니다.
   · 첫 화면 금고(나만의 기록 비밀번호)를 한 번 열면 추가 비밀번호 없이 열립니다.
   · 기록은 금고 열쇠로 암호화해 stocks.enc.json 하나에 저장하고,
     ☁️ 동기화(GitHub)에도 같은 파일로 함께 오갑니다.
   · 화면의 모든 id 앞에는 stk- 를 붙였고, 스타일은 stocks.css 의 #view-stocks 안에서만 적용됩니다.
   ============================================================ */
(function (root) {
  'use strict';

  var C = root.StocksCore;
  var Q = root.StocksQuotes;

  var FILE = 'stocks.enc.json';       /* 금고 비밀번호로 암호화한 주식 기록 */
  var LS_DOC = 'stocks';              /* 이 기기에 남기는 암호문 캐시(평문 아님) */
  var UI_KEY = 'my-library:stocks:ui';

  var state = {
    data: null,
    sha: null,
    loading: null,
    missingRemote: false,
    started: false,
    shown: false,
    loaded: false,
    status: '',
    savedAt: '',
    hooks: null,
    unlocked: false,
    view: 'assets',
    account: C.ALL,
    series: { total: true, deposits: true },
    dirty: false,
    saving: false,
    needsSave: false,
    saveTimer: null,
    pollTimer: null,
    syncPhase: 'off',
    syncMessage: '',
    tradeEditId: null,
    cashEditId: null,
    exchangeEditId: null,
    dividendEditId: null,
    snapMonth: null,
    pnlEditId: null,
    pnlTaxYear: '',
    pnlOpen: {},
    sectorSym: '',
    confirmResolve: null,
    connecting: false,
    quotes: null,
    quoteBusy: false,
    quoteDone: 0,
    quoteTotal: 0,
    quoteError: '',
    maBuffer: 0,
    ma5Open: '',           /* 펼쳐 둔 5주선 구간(up · down · flat) — 기본은 접힘 */
    histKey: ''            /* 매매 기록을 펼쳐 둔 보유 카드(계좌|종목) — 기본은 닫힘 */
  };

  var form = {
    trade: { account: '', side: 'buy', currency: 'KRW' },
    cash: { account: '', type: 'deposit' },
    exchange: { account: '', direction: 'krw_to_usd' },
    dividend: { account: '', currency: 'USD' },
    snap: { mode: 'accounts' }
  };

  var el = {};
  var openStack = [];
  var toastTimer = null;

  var TINT_HEX = {
    mint: '#8ad2b6',
    sky: '#9dc2ee',
    peach: '#f2c096',
    lavender: '#b3a6e6',
    butter: '#e8cd7c',
    rose: '#f0aaa3'
  };

  function $(id) { return document.getElementById('stk-' + id); }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 2800);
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

  function tintDot(name) {
    return '<i class="tint-dot" style="background:' + TINT_HEX[C.accountTint(name)] + '" aria-hidden="true"></i>';
  }

  /* ---------------- 모달 ---------------- */

  function openModal(node, focusSelector) {
    if (!node || openStack.indexOf(node) >= 0) return;
    node.hidden = false;
    openStack.push(node);
    document.body.classList.add('modal-open');
    Array.prototype.forEach.call(node.querySelectorAll('.form-body'), function (b) { b.scrollTop = 0; });
    if (focusSelector) {
      setTimeout(function () {
        var f = node.querySelector(focusSelector);
        if (f && !('ontouchstart' in window)) { try { f.focus(); } catch (e) { /* noop */ } }
      }, 260);
    }
  }

  function closeModal(node) {
    if (!node) return;
    node.hidden = true;
    var i = openStack.indexOf(node);
    if (i >= 0) openStack.splice(i, 1);
    if (!openStack.length) document.body.classList.remove('modal-open');
  }

  function closeTop() {
    var node = openStack[openStack.length - 1];
    if (node) closeModal(node);
  }

  function askConfirm(opts) {
    opts = opts || {};
    el.confirmTitle.textContent = opts.title || '확인';
    el.confirmMessage.textContent = opts.message || '';
    el.confirmOk.textContent = opts.okText || '확인';
    el.confirmOk.className = opts.danger === false ? 'btn-primary' : 'btn-danger';
    openModal(el.confirmModal);
    return new Promise(function (resolve) { state.confirmResolve = resolve; });
  }

  function settleConfirm(ok) {
    closeModal(el.confirmModal);
    var resolve = state.confirmResolve;
    state.confirmResolve = null;
    if (resolve) resolve(ok);
  }

  /* ---------------- 열기: 나만의 기록 금고 하나로 ---------------- */

  function vault() { return root.ShelfVault; }

  function ready() {
    var v = vault();
    return !!(v && typeof v.isUnlocked === 'function' && v.isUnlocked());
  }

  function syncModule() { return root.ShelfSync; }

  function hasToken() {
    var s = syncModule();
    return !!(s && typeof s.hasToken === 'function' && s.hasToken());
  }

  function statusNode() {
    return el.status || document.getElementById('stk-status');
  }

  function setStatus(text) {
    state.status = text || '';
    var node = statusNode();
    if (node) node.textContent = state.status;
  }

  function clockLabel(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return '';
    var h = d.getHours();
    var m = ('0' + d.getMinutes()).slice(-2);
    return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + ':' + m;
  }

  /* 이 기기 암호문 캐시 — 인터넷이 없어도 마지막으로 본 기록을 열 수 있게 */
  function readCache() {
    var v = vault();
    if (!v || !ready() || typeof v.localGet !== 'function') return Promise.resolve(null);
    return v.localGet(LS_DOC).then(function (d) {
      if (!d || typeof d !== 'object') return null;
      return (d.data && typeof d.data === 'object') ? d.data : d;
    }, function () { return null; });
  }

  function writeCache(payload) {
    var v = vault();
    if (!v || !ready() || typeof v.localSet !== 'function') return Promise.resolve(false);
    return v.localSet(LS_DOC, { kind: 'stocks', data: payload, savedAt: new Date().toISOString() });
  }

  /* 저장소의 암호문 → 이 기기 암호문 순서로 기록을 불러옵니다. */
  function loadAll() {
    if (!ready()) return Promise.resolve({ ok: false, reason: 'locked' });
    if (state.loading) return state.loading;
    state.loading = (async function () {
      var v = vault();
      var remote = null;
      try { remote = await v.readEnc(FILE); } catch (e) { remote = null; }
      var cached = await readCache();
      var remoteData = (remote && !remote.missing && remote.data) ? remote.data : null;
      state.sha = (remote && remote.sha) || null;
      state.missingRemote = !remoteData;

      var base;
      if (remoteData) {
        base = C.normalizeData(remoteData);
        if (cached) {
          var merged = C.mergeData(cached, remoteData);
          if (C.fingerprint(merged) !== C.fingerprint(base)) { base = merged; state.dirty = true; }
        }
      } else {
        base = C.normalizeData(cached || C.emptyData());
        if (cached) state.dirty = true;
      }

      state.data = base;
      state.unlocked = true;
      state.loaded = true;
      loadUI();
      render();
      syncUI();
      notifySummary();
      if (state.dirty) scheduleSave(600);
      return { ok: true };
    })();
    return state.loading.then(function (r) {
      state.loading = null;
      return r;
    }, function (e) {
      state.loading = null;
      setStatus('주식 기록을 열지 못했어요.');
      return { ok: false, error: e };
    });
  }

  function countRows(data) {
    if (!data) return 0;
    return (data.trades || []).length;
  }

  /* ☁️ 동기화가 부를 때: 최신 원격을 받아 이 기기 기록과 합칩니다. */
  async function syncPull(reason) {
    if (!ready()) return { ok: false, reason: 'locked' };
    if (!state.loaded) await loadAll();
    if (!state.loaded) return { ok: false };
    if (state.saving) return { ok: false, reason: 'busy' };
    var v = vault();
    var remote;
    try {
      remote = await v.readEnc(FILE);
    } catch (e) {
      return { ok: false, error: e };
    }
    if (!remote || remote.missing || !remote.data) {
      if (state.dirty) return saveNow({ retried: true });
      return { ok: true, pushed: false };
    }
    var payload = C.normalizeData(remote.data);
    state.sha = remote.sha || state.sha;
    var merged = state.dirty ? C.mergeData(state.data, payload) : payload;
    if (C.fingerprint(merged) !== C.fingerprint(state.data)) {
      state.data = merged;
      render();
      writeCache(state.data);
    }
    if (state.dirty || C.fingerprint(merged) !== C.fingerprint(payload)) {
      return saveNow({ retried: true });
    }
    syncUI();
    return { ok: true, pushed: false };
  }

  /* ☁️ 동기화 목록에 주식 기록을 올립니다(영어 답안과 같은 방식). */
  function registerSync() {
    var s = syncModule();
    if (!s || typeof s.registerExtra !== 'function') return;
    s.registerExtra('stocks', {
      label: '주식',
      unit: '건',
      count: function () { return state.loaded ? countRows(state.data) : null; },
      sync: function (reason) { return syncPull(reason); },
      push: function () { return saveNow({ retried: true }); }
    });
  }

  /* ---------------- 저장 ---------------- */

  /* ---------------- 저장 ---------------- */

  function scheduleSave(delay) {
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () { state.saveTimer = null; saveNow(); }, typeof delay === 'number' ? delay : 700);
  }

  async function saveNow(opts) {
    opts = opts || {};
    if (!state.unlocked || !state.data) return { ok: false };
    if (state.saving) { state.needsSave = true; return { ok: false, busy: true }; }
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
    if (!ready()) { state.dirty = true; return { ok: false, reason: 'locked' }; }

    state.saving = true;
    state.needsSave = false;
    state.dirty = false;

    var payload = C.normalizeData(JSON.parse(JSON.stringify(state.data)));
    payload.updatedAt = new Date().toISOString();
    var v = vault();
    var out = null;

    try {
      await writeCache(payload);
      if (!hasToken()) {
        setStatus('이 기기에만 저장했어요 · ' + clockLabel());
        out = { ok: true, local: true };
      } else {
        setStatus('☁️ 저장하고 있어요…');
        var res = await v.writeEnc(FILE, payload, state.sha, '나만의 기록 · 주식 기록 업데이트 (' + countRows(payload) + '건)');
        state.sha = (res && res.sha) || state.sha;
        state.savedAt = new Date().toISOString();
        out = { ok: true, sha: state.sha };
        syncUI();
      }
    } catch (err) {
      if ((err.status === 409 || err.status === 422) && !opts.retried) {
        /* 다른 기기에서 먼저 저장했어요: 최신 sha만 받아 한 번 더 */
        try {
          var fresh = await v.readEnc(FILE);
          state.sha = (fresh && fresh.sha) || null;
        } catch (e) { state.sha = null; }
        out = { ok: false, retry: true };
      } else {
        state.dirty = true;
        setStatus('저장하지 못했어요. 잠시 뒤 다시 시도할게요.');
        out = { ok: false, error: err };
      }
    } finally {
      state.saving = false;
      if (state.needsSave) { state.needsSave = false; scheduleSave(600); }
    }

    if (out && out.retry) {
      state.dirty = true;
      return saveNow({ retried: true });
    }
    if (out && !out.ok) scheduleSave(20000);
    return out;
  }

  function commit() {
    if (!state.data) return;
    state.data.updatedAt = new Date().toISOString();
    state.dirty = true;
    render();
    scheduleSave();
  }

  /* ---------------- 상태 줄 ---------------- */

  function syncUI() {
    var node = statusNode();
    if (!node) return;
    if (!state.loaded) { node.textContent = state.status || ''; return; }
    if (!hasToken()) {
      setStatus('이 기기에만 저장돼요 · ☁️ 동기화는 위 버튼에서 연결');
      return;
    }
    var s = syncModule();
    var st = s && typeof s.getStatus === 'function' ? s.getStatus() : null;
    var repo = st && st.repo ? st.repo : 'GitHub';
    if (st && st.phase === 'syncing') { setStatus('☁️ 동기화하고 있어요…'); return; }
    if (st && st.phase === 'error') { setStatus('☁️ ' + (st.error || '동기화에 문제가 있어요')); return; }
    var when = clockLabel(state.savedAt || '');
    setStatus('☁️ ' + repo + ' · ' + countRows(state.data) + '건' + (when ? ' · ' + when + ' 저장' : ''));
  }

  /* 위쪽 요약줄(나만의 기록 머리말)에 주식 기록 수를 알려 줍니다. */
  function notifySummary() {
    if (!state.hooks || typeof state.hooks.setSummary !== 'function') return;
    try { state.hooks.setSummary(countRows(state.data)); } catch (e) { /* noop */ }
  }

  /* ---------------- 화면 ---------------- */

  function loadUI() {
    try {
      var d = JSON.parse(root.localStorage.getItem(UI_KEY) || 'null') || {};
      if (d.view && ['assets', 'trades', 'cash', 'pnl', 'exchange', 'dividend'].indexOf(d.view) >= 0) state.view = d.view;
      if (typeof d.account === 'string') state.account = d.account;
      if (d.series && typeof d.series === 'object') {
        state.series.total = d.series.total !== false;
        state.series.deposits = d.series.deposits !== false;
      }
    } catch (e) { /* noop */ }
    if (state.account !== C.ALL && state.data && C.accountFilters(state.data.accounts).indexOf(state.account) < 0) state.account = C.ALL;
  }

  function saveUI() {
    try {
      root.localStorage.setItem(UI_KEY, JSON.stringify({
        view: state.view,
        account: state.account,
        series: state.series
      }));
    } catch (e) { /* noop */ }
  }

  function render() {
    if (!state.data) return;
    renderAccounts();
    renderTabs();
    renderQuoteBar();
    renderHeaderSummary();
    renderAssets();
    renderHoldings();
    renderTrades();
    renderCash();
    renderExchange();
    renderDividend();
    renderPnl();
    syncUI();
  }

  function renderTabs() {
    Array.prototype.forEach.call(el.tabs.querySelectorAll('.tab'), function (b) {
      var on = b.getAttribute('data-view') === state.view;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    el.viewAssets.hidden = state.view !== 'assets';
    el.viewTrades.hidden = state.view !== 'trades';
    el.viewCash.hidden = state.view !== 'cash';
    el.viewExchange.hidden = state.view !== 'exchange';
    el.viewDividend.hidden = state.view !== 'dividend';
    el.viewPnl.hidden = state.view !== 'pnl';
    if (state.view === 'pnl') scrollPnlToEnd();
  }

  /* 실현손익 막대는 가장 최근 달이 보이도록 오른쪽 끝에서 시작합니다. */
  function scrollPnlToEnd() {
    var sc = el.pnlBars ? el.pnlBars.querySelector('.bars-scroll') : null;
    if (sc && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = sc.scrollWidth;
  }

  /* ---------------- 현재가 새로고침 ---------------- */

  function quoteTargets() {
    var seen = {};
    var out = [];
    C.holdings(state.data, C.ALL).forEach(function (h) {
      var sym = h.symbol || h.name;
      var key = Q.symKey(sym);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push({ symbol: sym, currency: h.currency });
    });
    return out;
  }

  function renderQuoteBar() {
    if (!el.quoteBar) return;
    var busy = state.quoteBusy;
    var q = liveQuotes();
    el.btnQuote.disabled = busy;
    el.btnQuote.classList.toggle('is-busy', busy);
    el.quoteBtnText.textContent = busy ? '불러오는 중' : '현재가 새로고침';

    if (busy) {
      el.quoteState.textContent = '시세를 불러오는 중';
      el.quoteState.className = '';
      var done = state.quoteTotal ? ' (' + Math.min(state.quoteDone, state.quoteTotal) + '/' + state.quoteTotal + ')' : '';
      el.quoteDetail.textContent = '네이버·야후에서 최신 시세와 5주선을 받아오고 있어요' + done;
      return;
    }

    if (!q) {
      el.quoteState.textContent = '매수금액 기준';
      el.quoteState.className = '';
      el.quoteDetail.textContent = state.quoteError || '🔄를 누르면 최신 시세·환율로 평가금액을 다시 계산해요';
      return;
    }

    var fresh = Q.isFresh(q);
    el.quoteState.textContent = fresh ? '현재가 기준' : '현재가 기준 · 오래됨';
    el.quoteState.className = fresh ? 'is-live' : 'is-stale';
    var bits = [stampText(q.fetchedAt) + ' 조회'];
    if (q.fx) bits.push('1달러 ' + C.fmtRate(q.fx) + '원');
    var total = q.requested || (Q.count(q) + ((q.missing && q.missing.length) || 0));
    bits.push(Q.pricedCount(q) + '/' + total + '종목 반영');
    var maN = Q.maCount(q);
    if (maN && maN < Q.pricedCount(q)) bits.push('5주선 ' + maN + '종목');
    var text = bits.join(' · ');
    if (q.missing && q.missing.length) {
      text += ' · ' + q.missing.slice(0, 2).join(', ') + (q.missing.length > 2 ? ' 외' : '') + '는 매수금액 기준';
    }
    if (state.quoteError) text += ' · ' + state.quoteError;
    el.quoteDetail.textContent = text;
  }

  async function refreshQuotes(manual) {
    if (!state.data || state.quoteBusy) return;
    var targets = quoteTargets();
    if (!targets.length) {
      if (manual) toast('아직 보유 종목이 없어요. 매매를 먼저 남겨 주세요.');
      return;
    }
    if (typeof root.fetch !== 'function') {
      if (manual) toast('이 브라우저에서는 시세를 불러올 수 없어요.');
      return;
    }

    state.quoteBusy = true;
    state.quoteError = '';
    state.quoteDone = 0;
    state.quoteTotal = targets.length;
    renderQuoteBar();

    try {
      var q = await Q.refresh(targets, {
        onProgress: function (done, total) {
          state.quoteDone = done;
          state.quoteTotal = total;
          renderQuoteBar();
        }
      });
      state.quotes = q;
      var n = Q.pricedCount(q);
      if (!n) {
        state.quoteError = '지금은 시세를 못 받았어요. 잠시 뒤 다시 눌러 주세요.';
        if (manual) toast('시세를 못 불러왔어요. 잠시 뒤 다시 눌러 주세요.');
      } else if (manual) {
        var msg = n + '종목 현재가를 불러왔어요.';
        if (q.missing && q.missing.length) msg += ' ' + q.missing.length + '종목은 매수금액 기준이에요.';
        toast(msg);
      }
    } catch (e) {
      state.quoteError = '지금은 시세를 못 받았어요. 잠시 뒤 다시 눌러 주세요.';
      if (manual) toast('시세를 못 불러왔어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      state.quoteBusy = false;
      render();
    }
  }

  function renderAccounts() {
    var filters = C.accountFilters(state.data.accounts);
    var html = '';
    filters.forEach(function (name, i) {
      var on = state.account === name ? ' is-on' : '';
      var dot = name === C.ALL ? '' : tintDot(name);
      html += '<button type="button" class="chip' + on + '" data-f="' + i + '">' + dot + esc(name) + '</button>';
    });
    html += '<button type="button" class="chip chip-add" data-add="1">+ 계좌</button>';
    el.accountChips.innerHTML = html;
  }

  function renderHeaderSummary() {
    var s = C.summary(state.data, state.account);
    var who = state.account === C.ALL ? '전체' : state.account;
    if (s.total === null) {
      el.summary.textContent = who + ' · 아직 자본 기록이 없어요';
    } else {
      el.summary.textContent = who + ' · ' + C.fmtCompactWon(s.total);
    }
  }

  /* ---------------- 자산 탭 ---------------- */

  /* 이 기기에 저장된 시세가 있고 한 종목이라도 값이 있으면 '현재가 기준' */
  function liveQuotes() {
    var q = state.quotes;
    return (q && Q.count(q)) ? q : null;
  }

  /* 11/28 13:48 */
  function stampText(iso) {
    var d = new Date(iso);
    if (!iso || !isFinite(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------------- 네이버 증권 차트(fchart) 링크 ---------------- */

  /* 해외 종목·ETF는 네이버 reutersCode(거래소 접미사 포함)로 차트 주소가 열립니다.
     접미사는 종목마다 달라(예: QLD·SPY·VOO·GLD·O·KO는 접미사 없음, BRK.B는 BRKb)
     실제 fchart 페이지가 열리는 값을 하나씩 확인해 적었습니다. */
  var NAVER_US_CODE = {
    SOXL: 'SOXL.K', TQQQ: 'TQQQ.O', QQQ: 'QQQ.O', SCHD: 'SCHD.K', JEPQ: 'JEPQ.O',
    GOOGL: 'GOOGL.O', MSFT: 'MSFT.O', AMZN: 'AMZN.O', NVDA: 'NVDA.O', AVGO: 'AVGO.O',
    IEF: 'IEF.O', USMV: 'USMV.K', SGOV: 'SGOV.K', VOO: 'VOO', O: 'O',
    BMNR: 'BMNR.K', ETHT: 'ETHT.K', TSLL: 'TSLL.O', CONL: 'CONL.O', CRCL: 'CRCL.K',
    MSTR: 'MSTR.O', TSLA: 'TSLA.O', KO: 'KO',
    QLD: 'QLD', UPRO: 'UPRO.K', SPY: 'SPY', GLD: 'GLD', SCHG: 'SCHG.K', TLT: 'TLT.O',
    APP: 'APP.O', SPCX: 'SPCX.O', 'BRK.B': 'BRKb'
  };

  function naverChartUrl(sym) {
    var s = String(sym || '').trim();
    if (!s) return '';
    var up = s.toUpperCase();
    if (NAVER_US_CODE[up]) {
      return 'https://m.stock.naver.com/fchart/foreign/stock/' + encodeURIComponent(NAVER_US_CODE[up]);
    }
    /* 국내 주식·ETF: 6자리 영숫자 KRX 코드(예: 360200 · 0193T0) */
    if (/^\d[0-9A-Z]{5}$/.test(up)) {
      return 'https://m.stock.naver.com/fchart/domestic/stock/' + up;
    }
    /* 모르는 해외 티커: 거래소 접미사를 알 수 없으니 네이버 증권 검색 결과로 보내요 */
    return 'https://m.stock.naver.com/search?query=' + encodeURIComponent(s);
  }

  /* ---------------- 5주선 (주봉 종가 5개 평균) ---------------- */

  var MA5_KEY = 'my-library:stocks:ma5buf';

  function readMa5Buf() {
    try {
      var v = Number(root.localStorage.getItem(MA5_KEY));
      return v === 1 || v === 2 ? v : 0;
    } catch (e) { return 0; }
  }

  function saveMa5Buf(v) {
    try { root.localStorage.setItem(MA5_KEY, String(v)); } catch (e) { /* noop */ }
  }

  function ma5Of(price) {
    var ma = price ? Number(price.ma) : 0;
    return ma > 0 ? ma : null;
  }

  /* 현재가가 5주선에서 얼마나 떨어져 있는지(%) */
  function ma5Dev(price, ma) {
    if (!price || !(ma > 0)) return 0;
    return ((Number(price.p) - ma) / ma) * 100;
  }

  /* 이격도 표시용 — 0.05% 미만은 '-0%' 대신 '0%'로 */
  function ma5Pct(dev) {
    return C.fmtPct(Math.abs(dev) < 0.05 ? 0 : dev);
  }

  /* 판정: up(5주선 위) / down(아래) / flat(필터 안쪽 = 횡보 관망) */
  function ma5Verdict(price, buffer) {
    var ma = ma5Of(price);
    if (!ma) return null;
    var dev = ma5Dev(price, ma);
    var b = Math.abs(Number(buffer) || 0);
    if (b > 0 && Math.abs(dev) < b) return { state: 'flat', dev: dev, ma: ma };
    return { state: dev >= 0 ? 'up' : 'down', dev: dev, ma: ma };
  }

  function ma5Word(state, label) {
    var mid = label ? label + ' ' : '';
    if (state === 'up') return '▲ ' + mid + '5주선 위';
    if (state === 'down') return '▼ ' + mid + '5주선 아래';
    return '◆ ' + mid + '횡보 관망';
  }

  /* 한 종목의 5주선 정보 — 레버리지 ETF는 기초지수로 판정 */
  function ma5Info(h, q) {
    if (!q) return null;
    var sym = h.symbol || h.name;
    var buf = state.maBuffer;
    var und = Q.underlyingOf(sym);
    if (und) {
      var undPrice = C.quotePrice(q, und);
      var uv = ma5Verdict(undPrice, buf);
      if (uv) {
        return {
          und: und, v: uv, kind: /^\d/.test(und) ? 'KRW' : 'USD',
          own: ma5Verdict(C.quotePrice(q, sym), buf)
        };
      }
    }
    var v = ma5Verdict(C.quotePrice(q, sym), buf);
    if (!v) return null;
    return { und: '', v: v, kind: h.currency, own: null };
  }

  function ma5Badge(h, q) {
    var info = ma5Info(h, q);
    if (!info) return '';
    var v = info.v;
    var tip;
    if (info.und) {
      var up = C.quotePrice(q, info.und);
      tip = info.und + ' 5주선 ' + C.fmtPrice(v.ma, info.kind)
        + ' · ' + info.und + ' 현재가 ' + C.fmtPrice(up.p, info.kind)
        + ' · 레버리지 ETF는 기초지수 기준';
    } else {
      tip = '5주선 ' + C.fmtPrice(v.ma, info.kind) + ' · 주봉 종가 5개 평균(이번 주 포함)';
    }
    return '<i class="ma5 ' + v.state + '" title="' + esc(tip) + '">'
      + ma5Word(v.state, info.und) + '<em>' + esc(ma5Pct(v.dev)) + '</em></i>';
  }

  /* 배지 옆 작은 글씨 — 기초지수 기준이면 본종목 이격도, 아니면 5주선 값 */
  function ma5Note(h, q) {
    var info = ma5Info(h, q);
    if (!info) return '';
    if (info.und) {
      if (!info.own) return '';
      return '<small>' + esc((h.symbol || h.name)) + ' 자체 ' + esc(ma5Pct(info.own.dev)) + '</small>';
    }
    return '<small>5주선 ' + esc(C.fmtPrice(info.v.ma, info.kind)) + '</small>';
  }

  function ma5FilterHint() {
    if (!state.maBuffer) return '5주선과의 이격도 그대로 위·아래를 나눠요';
    return '5주선에서 ±' + state.maBuffer + '% 안쪽은 횡보로 보고 관망으로 표시해요';
  }

  function renderMa5Filter() {
    if (!el.ma5Filter) return;
    Array.prototype.forEach.call(el.ma5Filter.querySelectorAll('.ma5-fbtn'), function (b) {
      var on = Number(b.getAttribute('data-buf')) === state.maBuffer;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (el.ma5Hint) el.ma5Hint.textContent = ma5FilterHint();
  }

  function bindMa5Filter() {
    if (!el.ma5Filter) return;
    el.ma5Filter.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.ma5-fbtn') : null;
      if (!btn) return;
      var v = Number(btn.getAttribute('data-buf'));
      state.maBuffer = (v === 1 || v === 2) ? v : 0;
      saveMa5Buf(state.maBuffer);
      renderMa5Filter();
      renderMa5();
      renderHoldings();
    });
  }

  /* 5주선 구간(위·아래·횡보) 접기/펼치기 — 한 번에 한 구간만 펼침 */
  var MA5_SECTIONS = {
    up: { label: '5주선 위', arrow: '▲' },
    down: { label: '5주선 아래', arrow: '▼' },
    flat: { label: '횡보 관망', arrow: '◆' }
  };

  function bindMa5Toggle() {
    if (!el.ma5Sum) return;
    el.ma5Sum.onclick = function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.ma5-sec-btn') : null;
      if (!btn || btn.disabled) return;
      var key = btn.getAttribute('data-bucket');
      if (!MA5_SECTIONS[key]) return;
      state.ma5Open = state.ma5Open === key ? '' : key;
      renderMa5();
    };
  }

  /* 자산 탭 — 보유 종목이 5주선 위인지 아래인지 한눈에 */
  function renderMa5() {
    if (!el.ma5Card) return;
    var list = C.holdings(state.data, state.account);
    if (!list.length) { el.ma5Card.hidden = true; return; }
    el.ma5Card.hidden = false;

    var q = liveQuotes();
    var seen = {};
    var rows = [];
    list.forEach(function (h) {
      var sym = h.symbol || h.name;
      var key = Q.symKey(sym);
      if (seen[key]) return;
      seen[key] = true;
      rows.push({ sym: sym, h: h, info: q ? ma5Info(h, q) : null });
    });

    var known = rows.filter(function (r) { return !!r.info; });

    if (!q) {
      el.ma5Sub.textContent = '주봉 종가 5개 평균보다 현재가가 위인지 아래인지';
      el.ma5Sum.innerHTML = '';
      el.ma5List.innerHTML = '<p class="empty-mini"><b>아직 5주선을 못 봤어요</b>위쪽 🔄 현재가 새로고침을 누르면 5주선 위·아래가 나와요.</p>';
      return;
    }

    el.ma5Sub.textContent = '5주선(주봉 종가 5개 평균) 기준'
      + (state.maBuffer ? ' · ±' + state.maBuffer + '% 안쪽은 횡보' : '')
      + ' · ' + stampText(q.fetchedAt) + ' 조회';

    if (!known.length) {
      el.ma5Sum.innerHTML = '';
      el.ma5List.innerHTML = '<p class="empty-mini"><b>5주선 값을 못 받았어요</b>잠시 뒤 🔄 현재가 새로고침을 다시 눌러 주세요.</p>';
      return;
    }

    var counts = { up: 0, down: 0, flat: 0 };
    var groups = { up: [], down: [], flat: [] };
    known.forEach(function (r) {
      counts[r.info.v.state] += 1;
      groups[r.info.v.state].push(r);
    });
    if (state.ma5Open && !(counts[state.ma5Open] > 0)) state.ma5Open = '';

    var sumHtml = '';
    ['up', 'down', 'flat'].forEach(function (key) {
      if (key === 'flat' && !counts.flat) return;
      var sec = MA5_SECTIONS[key];
      var open = state.ma5Open === key;
      sumHtml += '<button type="button" class="ma5-sec-btn ' + key + (open ? ' is-open' : '') + '"'
        + ' data-bucket="' + key + '" aria-expanded="' + (open ? 'true' : 'false') + '"'
        + ' aria-controls="stk-ma5-list"' + (counts[key] ? '' : ' disabled') + '>'
        + '<i class="arw" aria-hidden="true">' + sec.arrow + '</i>'
        + '<span class="lbl">' + sec.label + '</span>'
        + '<b>' + counts[key] + '</b><span class="unit">개</span>'
        + '<i class="chev" aria-hidden="true">▾</i></button>';
    });
    sumHtml += '<span class="ma5-total">' + known.length + '종목 확인'
      + (known.length < rows.length ? ' · ' + (rows.length - known.length) + '종목은 값 없음' : '')
      + ' · ' + (state.ma5Open ? '다시 누르면 접혀요' : '구간을 누르면 종목이 펼쳐져요') + '</span>';
    el.ma5Sum.innerHTML = sumHtml;

    if (!state.ma5Open) { el.ma5List.innerHTML = ''; return; }
    var openKey = state.ma5Open;
    var openSec = MA5_SECTIONS[openKey];
    var items = groups[openKey].slice().sort(function (a, b) { return Math.abs(b.info.v.dev) - Math.abs(a.info.v.dev); });
    el.ma5List.innerHTML = '<div class="ma5-panel ' + openKey + '" role="region" aria-label="' + openSec.label + ' 종목 목록">'
      + '<div class="ma5-panel-head"><span class="arw">' + openSec.arrow + '</span>'
      + '<span>' + openSec.label + '</span><b>' + items.length + '종목</b>'
      + '<small>이격도 큰 순서</small></div>'
      + '<div class="ma5-items">' + items.map(function (r) {
        var v = r.info.v;
        var tip = r.sym + (r.info.und ? ' → ' + r.info.und : '')
          + ' · 5주선 ' + C.fmtPrice(v.ma, r.info.kind) + ' · 이격도 ' + ma5Pct(v.dev);
        return '<a class="ma5-item ' + v.state + '" href="' + esc(naverChartUrl(r.sym)) + '"'
          + ' target="_blank" rel="noopener noreferrer"'
          + ' title="' + esc(tip) + ' · 네이버 증권 차트 열기">'
          + '<i class="arw" aria-hidden="true">' + openSec.arrow + '</i>'
          + '<b>' + esc(r.sym) + '</b>'
          + (r.info.und ? '<small>' + esc(r.info.und) + '</small>' : '')
          + '<em>' + esc(ma5Pct(v.dev)) + '</em>'
          + '<i class="nvd" aria-hidden="true">↗</i></a>';
      }).join('') + '</div></div>';
  }

  function renderAssets() {
    var q = liveQuotes();
    if (q) renderHeroLive(q);
    else renderHeroSnapshot();

    renderMa5();
    renderMa5Filter();
    renderChart();
    renderSectors();
    renderSnapTable();
  }

  /* 스냅샷(월별 기록) 기준 카드 */
  function renderHeroSnapshot() {
    var s = C.summary(state.data, state.account);

    if (s.total === null) {
      el.heroTotal.textContent = '아직 없음';
      el.heroTotal.className = 'hero-value empty';
      el.heroAsOf.textContent = '아직 기록 전';
      el.heroDeposit.textContent = C.fmtCompactWon(s.cumulative);
      el.heroPl.textContent = '—';
      el.heroPl.className = '';
      el.heroPct.textContent = '';
      el.heroPct.className = '';
      el.heroNote.textContent = '아직 평가자본 기록이 없어요. 아래 ‘+ 스냅샷’으로 이번 달 자본을 남겨 주세요.';
    } else {
      el.heroTotal.textContent = C.fmtWon(s.total);
      el.heroTotal.className = 'hero-value';
      el.heroAsOf.textContent = C.monthLabel(s.month) + ' 기준';
      el.heroDeposit.textContent = C.fmtCompactWon(s.cumulative);
      var pl = s.pl;
      el.heroPl.textContent = C.fmtSigned(pl, C.fmtCompactWon);
      el.heroPl.className = pl > 0 ? 'up' : (pl < 0 ? 'down' : '');
      var enoughDeposits = s.cumulative > 0 && s.cumulative >= s.total * 0.1;
      el.heroPct.textContent = enoughDeposits ? C.fmtPct(s.returnPct) : '—';
      el.heroPct.className = enoughDeposits && s.returnPct > 0 ? 'up' : (enoughDeposits && s.returnPct < 0 ? 'down' : '');
      var notes = [];
      if (s.pendingFlows) notes.push(C.monthLabelKo(s.month) + ' 이후 입출금 ' + C.fmtSigned(s.pendingFlows, C.fmtCompactWon) + '은 다음 스냅샷에 반영돼요.');
      if (!enoughDeposits) notes.push('넣은 돈 기록이 아직 적어 수익률은 숨겼어요. 입출금 탭에 그동안 넣은 돈을 기록하면 정확해져요.');
      if (state.account !== C.ALL && hasTotalOnlySnapshots()) notes.push('총액만 적은 달은 계좌별 그래프에서 빠져요.');
      el.heroNote.textContent = notes.join(' ');
    }
  }

  /* 현재가 · 실시간 환율 기준 카드 */
  function renderHeroLive(q) {
    var v = C.valuate(state.data, state.account, q);
    var s = C.summary(state.data, state.account);

    el.heroTotal.textContent = C.fmtWon(v.total);
    el.heroTotal.className = 'hero-value';
    el.heroAsOf.textContent = stampText(q.fetchedAt) + ' 현재가 기준';
    el.heroDeposit.textContent = C.fmtCompactWon(s.cumulative);

    var pl = v.total - s.cumulative;
    el.heroPl.textContent = C.fmtSigned(pl, C.fmtCompactWon);
    el.heroPl.className = pl > 0 ? 'up' : (pl < 0 ? 'down' : '');

    var enoughDeposits = s.cumulative > 0 && s.cumulative >= v.total * 0.1;
    var pct = (enoughDeposits && s.cumulative) ? (pl / Math.abs(s.cumulative)) * 100 : null;
    el.heroPct.textContent = pct === null ? '—' : C.fmtPct(pct);
    el.heroPct.className = pct === null ? '' : (pct > 0 ? 'up' : (pct < 0 ? 'down' : ''));

    var notes = ['환율 1달러 ' + C.fmtRate(v.fx) + '원 적용'];
    if (!v.missing.length) {
      notes[0] += ' · 보유 ' + v.symbols + '종목 모두 현재가 반영.';
    } else {
      notes[0] += ' · 보유 ' + v.symbols + '종목 중 ' + v.pricedSymbols + '종목만 현재가 반영.';
      notes.push('시세를 못 받은 ' + v.missing.length + '종목(' + v.missing.slice(0, 3).join(', ') + (v.missing.length > 3 ? ' 외' : '') + ')은 매수금액으로 계산했어요.');
    }
    if (v.month) notes.push('예수금은 ' + C.monthLabelKo(v.month) + ' 스냅샷 기준이에요.');
    if (v.count && v.priced) notes.push('보유 종목 평가손익 ' + C.fmtSigned(v.stockPl, C.fmtCompactWon) + ' (' + C.fmtPct(v.stockPct) + ').');
    el.heroNote.textContent = notes.join(' ');
  }

  /* ---------------- 분야별 투자 비중 ---------------- */

  var SECTOR_COLORS = {
    '지수(S&P·나스닥)': '#8fb8e8',
    '반도체': '#8ec6a9',
    '빅테크·개별주': '#f2c48d',
    '배당·방어': '#b9a7e8',
    '코인 관련': '#f0a3a0',
    '금·원자재': '#e8d07a',
    '현금·단기채': '#c8d1dd',
    '기타': '#aab4c0'
  };

  function sectorColor(name) { return SECTOR_COLORS[name] || '#aab4c0'; }

  function renderSectors() {
    var q = liveQuotes();
    var b = q
      ? C.sectorBreakdown(state.data, state.account, { amountOf: function (h) { return C.holdingValue(h, q, state.data); } })
      : C.sectorBreakdown(state.data, state.account);
    if (!b.list.length) {
      el.sectorSub.textContent = '';
      el.sectorChart.innerHTML = '<p class="empty-mini"><b>아직 보유 종목이 없어요</b>매매를 남기면 분야별 비중이 그려져요.</p>';
      return;
    }

    var label = (q ? '현재가 평가금액 ' : '매수금액 ') + C.fmtCompactWon(b.cost);
    if (b.cash > 0) label += ' + 예수금 ' + C.fmtCompactWon(b.cash);
    var tail = ' · 종목 분야는 매매·보유 탭에서 바꿀 수 있어요';
    if (q) {
      var miss = C.valuate(state.data, state.account, q).missing.length;
      if (miss) tail = ' · ' + miss + '종목은 매수금액 기준' + tail;
      tail = ' · ' + stampText(q.fetchedAt) + ' 조회' + tail;
    }
    el.sectorSub.textContent = label + ' 기준' + tail;

    var R = 52;
    var len = 2 * Math.PI * R;
    var start = 0;
    var segs = '';
    b.list.forEach(function (x) {
      var arc = (x.pct / 100) * len;
      if (arc <= 0.2) return;
      var gap = b.list.length > 1 ? 1.4 : 0;
      var shown = Math.max(0.8, arc - gap);
      segs += '<circle cx="64" cy="64" r="' + R + '" fill="none" stroke="' + sectorColor(x.sector)
        + '" stroke-width="20" stroke-dasharray="' + shown.toFixed(2) + ' ' + (len - shown).toFixed(2)
        + '" stroke-dashoffset="' + (-start).toFixed(2) + '"><title>' + esc(x.sector) + ' ' + x.pct.toFixed(1) + '% · ' + C.fmtWon(x.amount) + '</title></circle>';
      start += arc;
    });

    var donut = '<svg class="sector-donut" viewBox="0 0 128 128" role="img" aria-label="분야별 투자 비중 원그래프">'
      + '<g transform="rotate(-90 64 64)">' + segs + '</g>'
      + '<text class="donut-top" x="64" y="62" text-anchor="middle">' + C.fmtCompact(b.total) + '</text>'
      + '<text class="donut-bottom" x="64" y="80" text-anchor="middle">나누어 담은 금액</text>'
      + '</svg>';

    var legend = b.list.map(function (x) {
      return '<div class="sector-row">'
        + '<i class="sector-dot" style="background:' + sectorColor(x.sector) + '" aria-hidden="true"></i>'
        + '<span class="sector-name">' + esc(x.sector) + '</span>'
        + '<b class="sector-pct">' + x.pct.toFixed(1) + '%</b>'
        + '<span class="sector-amt">' + C.fmtCompactWon(x.amount) + (x.count ? ' · ' + x.count + '종목' : '') + '</span>'
        + '</div>';
    }).join('');

    el.sectorChart.innerHTML = '<div class="sector-donut-wrap">' + donut + '</div>'
      + '<div class="sector-legend">' + legend + '</div>';
  }

  function openSector(symbol) {
    state.sectorSym = symbol;
    var current = C.sectorOf(state.data, symbol);
    el.sectorNote.textContent = symbol + ' 종목을 어느 분야로 볼까요?';
    var opts = C.SECTORS.slice();
    if (current && opts.indexOf(current) < 0) opts.push(current);
    el.sectorSelect.innerHTML = opts.map(function (s) {
      return '<option value="' + esc(s) + '"' + (s === current ? ' selected' : '') + '>' + esc(s) + '</option>';
    }).join('');
    el.sectorError.hidden = true;
    openModal(el.sectorModal, '#sector-select');
  }

  function saveSector() {
    var sym = state.sectorSym;
    if (!sym) return;
    var val = el.sectorSelect.value;
    if (!val) { el.sectorError.textContent = '분야를 골라 주세요.'; el.sectorError.hidden = false; return; }
    if (!state.data.sectors) state.data.sectors = {};
    state.data.sectors[String(sym).toUpperCase()] = val;
    state.sectorSym = '';
    commit();
    closeModal(el.sectorModal);
    toast(sym + ' 분야를 ' + val + '로 바꿨어요.');
  }

  function hasTotalOnlySnapshots() {
    return (state.data.snapshots || []).some(function (s) { return s.mode !== 'accounts'; });
  }

  function renderSnapTable() {
    var rows = C.series(state.data, state.account).slice().reverse();
    el.snapSub.textContent = rows.length
      ? rows.length + '개월 기록 · 달을 누르면 고칠 수 있어요'
      : '달마다 자본을 남기면 그래프가 채워져요';

    if (!rows.length) {
      el.snapTable.innerHTML = '<p class="snap-empty">아직 스냅샷이 없어요.<br>‘+ 스냅샷’으로 이번 달 총자본을 남겨 보세요.</p>';
      return;
    }

    var html = '<div class="snap-head"><span>월</span><span>총자본</span><span>순입금</span><span>증감</span></div>';
    rows.forEach(function (r) {
      var change = r.change;
      var changeClass = change === null ? '' : (change > 0 ? 'up' : (change < 0 ? 'down' : ''));
      var changeText = change === null ? '<span class="none">—</span>' : C.fmtSigned(change, C.fmtCompact);
      var sub = '';
      if (r.investing !== null) {
        sub = '<span class="sub">투자 ' + C.fmtSigned(r.investing, C.fmtCompact) + '</span>';
      }
      var netClass = r.netMonth > 0 ? 'up' : (r.netMonth < 0 ? 'down' : '');
      html += '<button type="button" class="snap-row" data-month="' + r.month + '">'
        + '<span class="snap-month">' + C.monthLabel(r.month) + '</span>'
        + '<span class="snap-cell total">' + (r.total === null ? '<span class="none">—</span>' : C.fmtCompact(r.total)) + '</span>'
        + '<span class="snap-cell ' + netClass + '">' + (r.netMonth ? C.fmtSigned(r.netMonth, C.fmtCompact) : '—') + '</span>'
        + '<span class="snap-cell ' + changeClass + '">' + changeText + sub + '</span>'
        + '</button>';
    });
    el.snapTable.innerHTML = html;
  }

  function axisFmt(n) {
    var v = Math.abs(n);
    var sign = n < 0 ? '-' : '';
    if (v >= 1e8) return sign + (v / 1e8).toFixed(v >= 1e9 ? 0 : 1).replace(/\.0$/, '') + '억';
    if (v >= 1e4) return sign + Math.round(v / 1e4).toLocaleString('ko-KR') + '만';
    return sign + Math.round(v).toLocaleString('ko-KR');
  }

  function renderChart() {
    var all = C.series(state.data, state.account);
    var rows = all.filter(function (r) { return r.total !== null; });
    var svg = el.chart;
    var showTotal = state.series.total;
    var showDep = state.series.deposits;

    Array.prototype.forEach.call(el.legend.querySelectorAll('.legend-item'), function (b) {
      var key = b.getAttribute('data-series');
      var on = key === 'total' ? showTotal : showDep;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    el.chartTip.hidden = true;
    if (el.chartNote) { el.chartNote.hidden = true; el.chartNote.textContent = ''; }
    if (!rows.length) {
      svg.innerHTML = '';
      svg.style.display = 'none';
      el.chartEmpty.hidden = false;
      el.chartEmpty.textContent = state.data.snapshots.length
        ? '이 계좌는 계좌별로 적은 스냅샷이 없어 그래프를 그릴 수 없어요. 스냅샷을 ‘계좌별’로 남겨 주세요.'
        : '스냅샷을 남기면 월별 그래프가 그려져요.';
      return;
    }

    svg.style.display = '';
    el.chartEmpty.hidden = true;
    if (el.chartNote && rows.length === 1) {
      el.chartNote.hidden = false;
      el.chartNote.textContent = '스냅샷이 한 달뿐이라 점으로 보여요. 다음 달을 기록하면 선이 그려져요.';
    }

    var W = 480, H = 280;
    var L = 10, R = 58, T = 18, B = 30;
    var iw = W - L - R, ih = H - T - B;

    var vals = [];
    if (showTotal) rows.forEach(function (r) { vals.push(r.total); });
    if (showDep) rows.forEach(function (r) { vals.push(r.cumulative); });
    if (!vals.length) vals = rows.map(function (r) { return r.total; });

    var min = Math.min.apply(null, vals);
    var max = Math.max.apply(null, vals);
    if (min === max) { min -= Math.abs(min || 1) * 0.08; max += Math.abs(max || 1) * 0.08; }
    var pad = (max - min) * 0.08;
    min -= pad; max += pad;
    if (min > 0 && min < (max - min) * 0.4) min = 0;

    function X(i) { return rows.length === 1 ? L + iw / 2 : L + (iw * i) / (rows.length - 1); }
    function Y(v) { return T + ih - ((v - min) / (max - min)) * ih; }

    var out = '';
    out += '<defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="#2f8f70" stop-opacity="0.20"/>'
      + '<stop offset="100%" stop-color="#2f8f70" stop-opacity="0"/>'
      + '</linearGradient></defs>';

    /* 가로 눈금 */
    for (var g = 0; g <= 4; g++) {
      var val = max - ((max - min) * g) / 4;
      var gy = T + (ih * g) / 4;
      out += '<line class="grid-line" x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) + '"/>';
      out += '<text class="axis-text" x="' + (W - 4) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end">' + axisFmt(val) + '</text>';
    }

    /* x축 이름 */
    var labelIdx = [];
    if (rows.length <= 5) {
      for (var i = 0; i < rows.length; i++) labelIdx.push(i);
    } else {
      for (var k = 0; k < 5; k++) labelIdx.push(Math.round((k * (rows.length - 1)) / 4));
    }
    labelIdx = labelIdx.filter(function (v, i, a) { return a.indexOf(v) === i; });
    labelIdx.forEach(function (i) {
      var m = rows[i].month;
      var anchor = i === 0 ? 'start' : (i === rows.length - 1 ? 'end' : 'middle');
      var lx = i === 0 ? L : (i === rows.length - 1 ? W - R : X(i));
      out += '<text class="axis-text' + (i === rows.length - 1 ? '' : ' dim') + '" x="' + lx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '">'
        + m.slice(2, 4) + '.' + m.slice(5, 7) + '</text>';
    });

    var totalPts = rows.map(function (r, i) { return [X(i), Y(r.total)]; });
    var depPts = rows.map(function (r, i) { return [X(i), Y(r.cumulative)]; });

    if (showDep && rows.length > 1) {
      out += '<path class="line-deposits" d="M' + depPts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L') + '"/>';
    }
    if (showTotal && rows.length > 1) {
      var dArea = 'M' + totalPts[0][0].toFixed(1) + ' ' + (T + ih).toFixed(1)
        + ' L' + totalPts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L')
        + ' L' + totalPts[totalPts.length - 1][0].toFixed(1) + ' ' + (T + ih).toFixed(1) + ' Z';
      out += '<path d="' + dArea + '" fill="url(#chart-fill)"/>';
      out += '<path class="line-total" d="M' + totalPts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L') + '"/>';
    }

    if (rows.length <= 24) {
      if (showDep) {
        depPts.forEach(function (p) {
          out += '<circle class="dot-deposits" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.6"/>';
        });
      }
      if (showTotal) {
        totalPts.forEach(function (p, i) {
          var r = i === totalPts.length - 1 ? 4.2 : 3;
          out += '<circle class="dot-total" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + r + '"/>';
        });
      }
    } else if (showTotal) {
      var last = totalPts[totalPts.length - 1];
      out += '<circle class="dot-total" cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="4"/>';
    }

    out += '<line class="guide" id="chart-guide" x1="0" y1="' + T + '" x2="0" y2="' + (T + ih) + '" style="opacity:0"/>';
    out += '<rect class="hit" id="chart-hit" x="' + L + '" y="' + T + '" width="' + iw + '" height="' + ih + '"/>';

    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.innerHTML = out;

    bindChart(rows, { W: W, H: H, L: L, T: T, iw: iw, ih: ih, X: X, Y: Y });
  }

  function bindChart(rows, geo) {
    var svg = el.chart;
    var tip = el.chartTip;
    var guide = svg.querySelector('#chart-guide');
    var hit = svg.querySelector('#chart-hit');
    if (!hit) return;

    function showAt(clientX) {
      var rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      var px = ((clientX - rect.left) / rect.width) * geo.W;
      var step = rows.length === 1 ? 1 : geo.iw / (rows.length - 1);
      var idx = Math.max(0, Math.min(rows.length - 1, Math.round((px - geo.L) / step)));
      var r = rows[idx];
      var x = geo.X(idx);

      if (guide) {
        guide.setAttribute('x1', x.toFixed(1));
        guide.setAttribute('x2', x.toFixed(1));
        guide.style.opacity = '1';
      }

      var yv = state.series.total ? r.total : r.cumulative;
      var y = geo.Y(yv);

      tip.innerHTML = '<div class="tip-month">' + C.monthLabelKo(r.month) + '</div>'
        + '<div class="tip-row"><span>총자본</span><b>' + C.fmtCompactWon(r.total) + '</b></div>'
        + '<div class="tip-row"><span>누적 순입금</span><b>' + C.fmtCompactWon(r.cumulative) + '</b></div>'
        + '<div class="tip-row"><span>이 달 순입금</span><b>' + C.fmtSigned(r.netMonth, C.fmtCompactWon) + '</b></div>'
        + (r.change === null ? '' : '<div class="tip-row"><span>월간 증감</span><b>' + C.fmtSigned(r.change, C.fmtCompactWon) + '</b></div>');
      tip.hidden = false;

      var left = (x / geo.W) * rect.width;
      var top = (y / geo.H) * rect.height - 10;
      var tw = tip.offsetWidth || 140;
      left = Math.max(tw / 2 + 4, Math.min(rect.width - tw / 2 - 4, left));
      top = Math.max(tip.offsetHeight + 4, top);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }

    function hide() {
      tip.hidden = true;
      if (guide) guide.style.opacity = '0';
    }

    hit.addEventListener('pointermove', function (e) { showAt(e.clientX); });
    hit.addEventListener('pointerdown', function (e) { showAt(e.clientX); });
    hit.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'mouse') hide();
    });
    svg.addEventListener('pointerleave', function () { hide(); });
  }

  /* ---------------- 보유 · 매매 ---------------- */

  /* ---------------- 종목별 매매 기록(보유 카드 펼침) ---------------- */

  function symKeyOf(v) { return String(v === null || v === undefined ? '' : v).trim().toUpperCase(); }

  /* 보유 카드 하나에 해당하는 매매 기록 — 카드와 같은 종목(티커/코드)이고 현재 계좌 필터 범위.
     계좌가 ‘전체’면 다른 계좌의 같은 종목 거래도 함께 보여 주고 줄 끝에 계좌 이름을 붙입니다.
     정렬은 거래 탭과 같은 C.tradesOf(날짜·기록 내림차순 → 위가 최근) 그대로입니다. */
  function histTradesOf(title) {
    var want = symKeyOf(title);
    return C.tradesOf(state.data, state.account).filter(function (t) {
      return symKeyOf(t.symbol || t.name) === want;
    });
  }

  /* 종목 하나의 매도 실현손익 합계 — 보유 계산(C.holdings)과 같은 이동평균 원가를
     계좌·통화별로 따로 따라가며, 매도마다 (매도가 − 그때 평단) × 수량을 더합니다.
     USD 거래는 달러로, KRW 거래는 원으로 계산합니다(환전 손익은 섞지 않음). */
  function histRealizedOf(list) {
    var st = {};
    var out = { sells: 0, usdSells: 0, krwSells: 0, usd: 0, krw: 0 };
    list.slice().reverse().forEach(function (t) {
      var k = t.account + '|' + t.currency;
      var s = st[k] || (st[k] = { qty: 0, cost: 0 });
      if (t.side === 'buy') {
        s.qty += t.qty;
        s.cost += t.price * t.qty;
        return;
      }
      out.sells += 1;
      var sellQty = s.qty > 0 ? Math.min(s.qty, t.qty) : 0;
      var avg = s.qty > 0 ? s.cost / s.qty : 0;
      var pnl = (t.price - avg) * sellQty;
      if (sellQty) {
        s.qty -= sellQty;
        s.cost -= avg * sellQty;
        if (s.qty <= 1e-9) { s.qty = 0; s.cost = 0; }
      }
      if (t.currency === 'USD') { out.usd += pnl; out.usdSells += 1; }
      else { out.krw += pnl; out.krwSells += 1; }
    });
    return out;
  }

  function signedUsd(v) {
    var n = Math.round((Number(v) || 0) * 100) / 100;
    if (n > 0) return '+' + C.fmtUsd(n);
    if (n < 0) return C.fmtUsd(n);
    return '$0.00';
  }

  function histRowHTML(t, multiAcc) {
    var d = String(t.date || '');
    var date = d.length >= 10 ? d.slice(2, 4) + '.' + d.slice(5, 7) + '.' + d.slice(8, 10) : d;
    var side = t.side === 'buy' ? 'buy' : 'sell';
    return '<li class="hist-row">'
      + '<span class="hist-date">' + esc(date) + '</span>'
      + '<span class="badge ' + side + '">' + (side === 'buy' ? '매수' : '매도') + '</span>'
      + '<span class="hist-price">' + esc(C.fmtPrice(t.price, t.currency)) + '</span>'
      + '<span class="hist-qty">' + esc(C.fmtQty(t.qty)) + '주</span>'
      + (multiAcc ? '<span class="hist-acc">' + esc(t.account) + '</span>' : '')
      + '</li>';
  }

  function histPanelHTML(h, list, idx) {
    var title = h.symbol || h.name;
    var r = histRealizedOf(list);
    var pnl;
    if (!r.sells) {
      pnl = '<span class="hist-pnl-label">실현손익</span><b class="muted">없음</b>';
    } else {
      var parts = [];
      var num = 0;
      if (r.usdSells) { parts.push(signedUsd(r.usd)); num = r.usd; }
      if (r.krwSells) {
        parts.push(C.fmtSigned(Math.round(r.krw), C.fmtWon));
        if (!r.usdSells) num = r.krw;
      }
      var toneCls = num > 0 ? 'up' : (num < 0 ? 'down' : '');
      pnl = '<span class="hist-pnl-label">실현손익</span><b class="' + toneCls + '">' + esc(parts.join(' · ')) + '</b>';
    }
    var accs = {};
    list.forEach(function (t) { accs[t.account] = 1; });
    var multiAcc = Object.keys(accs).length > 1;
    var rows = list.length
      ? list.map(function (t) { return histRowHTML(t, multiAcc); }).join('')
      : '<li class="hist-empty">매매 기록이 없어요.</li>';
    var fold = list.length > 6
      ? '<button type="button" class="hist-fold" data-hist-close="1" aria-label="매매 기록 접기">접기 <i aria-hidden="true">▲</i></button>'
      : '';
    return '<div class="hist-panel" id="hist-panel-' + idx + '" role="region" aria-label="' + esc(title) + ' 매매 기록">'
      + '<div class="hist-head">'
      + '<span class="hist-title">' + esc(title) + ' 매매 기록 <b>' + list.length + '건</b></span>'
      + '<button type="button" class="hist-x" data-hist-close="1" aria-label="매매 기록 닫기" title="닫기">✕</button>'
      + '</div>'
      + '<div class="hist-pnl">' + pnl + '</div>'
      + '<ul class="hist-list">' + rows + '</ul>'
      + fold
      + '</div>';
  }

  function toggleHist(key) {
    state.histKey = state.histKey === key ? '' : key;
    renderHoldings();
  }

  function renderHoldings() {
    var list = C.holdings(state.data, state.account);
    var cost = list.reduce(function (s, h) { return s + h.costKRW; }, 0);
    var q = liveQuotes();
    var v = q ? C.valuate(state.data, state.account, q) : null;

    el.holdCount.textContent = list.length ? list.length + '종목' : '—';
    el.holdCost.textContent = C.fmtCompactWon(cost);

    if (v) {
      el.holdEvalStat.hidden = false;
      el.holdPlStat.hidden = false;
      el.holdEval.textContent = C.fmtWon(v.value);
      el.holdPl.innerHTML = esc(C.fmtSigned(v.stockPl, C.fmtCompactWon))
        + ' <small>' + esc(C.fmtPct(v.stockPct)) + '</small>';
      el.holdPl.className = v.stockPl > 0 ? 'up' : (v.stockPl < 0 ? 'down' : '');
      el.holdSub.textContent = '현재가 기준 · ' + stampText(q.fetchedAt) + ' 조회 · 1달러 ' + C.fmtRate(v.fx) + '원';
    } else {
      el.holdEvalStat.hidden = true;
      el.holdPlStat.hidden = true;
      el.holdSub.textContent = '평균 매수단가와 매수금액(원)';
    }

    if (!list.length) {
      el.holdings.innerHTML = '<p class="empty-mini"><b>아직 보유 종목이 없어요</b>‘+ 매매’로 첫 매수를 남겨 보세요.</p>';
      return;
    }

    el.holdings.innerHTML = list.map(function (h, idx) {
      var title = h.symbol || h.name;
      var histKey = h.account + '|' + title;
      var open = state.histKey === histKey;
      var full = (h.symbol && h.name && h.name !== h.symbol) ? '<div class="holding-full">' + esc(h.name) + '</div>' : '';
      var maRow = '';
      /* 라벨과 값을 한 줄에 나란히 — 모든 항목을 한 격자에 모아 길이를 줄입니다. */
      var cells = [
        '<div><span>수량</span><b>' + C.fmtQty(h.qty) + '주</b></div>',
        '<div><span>평단</span><b title="평균 매수단가">' + C.fmtPrice(h.avgNative, h.currency) + '</b></div>',
        '<div><span>매수금액</span><b title="' + esc(C.fmtWon(h.costKRW)) + '">' + esc(C.fmtCompactWon(h.costKRW)) + '</b></div>'
      ];
      if (q) {
        var price = C.quotePrice(q, title);
        var val = C.holdingValue(h, q, state.data);
        var plv = val - h.costKRW;
        var plp = h.costKRW ? (plv / h.costKRW) * 100 : null;
        var chg = (price && price.pct !== null && price.pct !== undefined)
          ? '<small class="chg ' + (price.pct > 0 ? 'up' : (price.pct < 0 ? 'down' : '')) + '">' + esc(C.fmtPct(price.pct)) + '</small>'
          : '';
        var badge = ma5Badge(h, q);
        if (badge) {
          maRow = '<div class="holding-ma">' + badge + ma5Note(h, q) + '</div>';
        }
        cells.push('<div><span>현재가</span>'
          + (price
            ? '<b>' + esc(C.fmtPrice(price.p, h.currency)) + '</b>' + chg
            : '<b class="muted">—</b><small class="chg">시세 없음</small>')
          + '</div>');
        cells.push('<div><span>평가금액</span><b' + (price ? '' : ' class="muted"') + ' title="' + esc(C.fmtWon(val)) + '">' + esc(C.fmtCompactWon(val)) + '</b></div>');
        cells.push('<div><span>평가손익</span>'
          + (price
            ? '<b class="' + (plv > 0 ? 'up' : (plv < 0 ? 'down' : '')) + '" title="' + esc(C.fmtWon(plv)) + '">' + esc(C.fmtSigned(plv, C.fmtCompactWon)) + '</b>'
              + '<small class="chg ' + (plv > 0 ? 'up' : (plv < 0 ? 'down' : '')) + '">' + esc(C.fmtPct(plp)) + '</small>'
            : '<b class="muted">—</b>')
          + '</div>');
      }
      var histPanel = open ? histPanelHTML(h, histTradesOf(title), idx) : '';
      return '<div class="holding' + (open ? ' is-hist-open' : '') + '">'
        + '<div class="holding-top">'
        + '<div class="holding-name" data-hist-key="' + esc(histKey) + '">'
        + '<div class="holding-symbol">'
        + '<span class="holding-sym">' + esc(title) + '</span>'
        + '<span class="cur">' + esc(h.currency) + '</span>'
        + '<a class="holding-chart" href="' + esc(naverChartUrl(title)) + '"'
        + ' target="_blank" rel="noopener noreferrer"'
        + ' title="' + esc(title) + ' · 네이버 증권 차트 열기" aria-label="' + esc(title) + ' 네이버 증권 차트 열기">'
        + '<i class="nvd" aria-hidden="true">↗</i></a>'
        + '<button type="button" class="hist-btn' + (open ? ' is-open' : '') + '" data-hist-key="' + esc(histKey) + '"'
        + ' aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="hist-panel-' + idx + '"'
        + ' title="' + esc(title) + ' 매매 기록 보기" aria-label="' + esc(title) + ' 매매 기록 보기">'
        + '<i class="hist-ico" aria-hidden="true">≡</i></button>'
        + '</div>'
        + full + '</div>'
        + '<div class="holding-tags">'
        + '<span class="account-tag">' + tintDot(h.account) + esc(h.account) + '</span>'
        + '<button type="button" class="sector-tag" data-sector-sym="' + esc(title) + '" title="분야 바꾸기">'
        + esc(C.sectorOf(state.data, title)) + '</button>'
        + '</div>'
        + '</div>'
        + '<div class="holding-grid' + (q ? ' is-live' : '') + '">' + cells.join('') + '</div>'
        + maRow + histPanel + '</div>';
    }).join('');
  }

  function renderTrades() {
    var list = C.tradesOf(state.data, state.account);
    el.tradeSub.textContent = list.length ? list.length + '건' : '';

    if (!list.length) {
      el.tradeList.innerHTML = '<p class="empty-mini"><b>아직 매매 내역이 없어요</b>매수·매도를 남기면 보유 현황이 자동으로 계산돼요.</p>';
      return;
    }

    var groups = {};
    var order = [];
    list.forEach(function (t) {
      var m = t.date.slice(0, 7);
      if (!groups[m]) { groups[m] = []; order.push(m); }
      groups[m].push(t);
    });

    var html = '';
    order.forEach(function (m) {
      var items = groups[m];
      var buySum = 0;
      var sellSum = 0;
      items.forEach(function (t) {
        var v = t.price * t.qty * (t.currency === 'USD' ? t.fx : 1);
        if (t.side === 'buy') buySum += v; else sellSum += v;
      });
      var sums = [];
      if (buySum || !sellSum) sums.push('매수 ' + C.fmtCompactWon(buySum));
      if (sellSum) sums.push('매도 ' + C.fmtCompactWon(sellSum));
      html += '<div class="record-month"><span>' + C.monthLabelKo(m) + ' · ' + items.length + '건</span>'
        + '<span class="sum">' + sums.join(' · ') + '</span></div>';

      items.forEach(function (t) {
        var native = t.price * t.qty;
        var krw = native * (t.currency === 'USD' ? t.fx : 1);
        var title = t.symbol || t.name;
        var sub = (t.symbol && t.name && t.name !== t.symbol) ? '<span class="nm">' + esc(t.name) + '</span>' : '';
        var amountSub = t.currency === 'USD' ? '<span class="sub">약 ' + C.fmtCompactWon(krw) + '</span>' : '';
        html += '<button type="button" class="record" data-trade="' + esc(t.id) + '">'
          + '<div class="record-title"><span class="badge ' + t.side + '">' + (t.side === 'buy' ? '매수' : '매도') + '</span>'
          + '<span class="sym">' + esc(title) + '</span>' + sub + '</div>'
          + '<div class="record-sub"><span>' + C.dayLabel(t.date) + '</span><span>·</span><span>' + esc(t.account) + '</span>'
          + '<span>·</span><span>' + C.fmtQty(t.qty) + '주 @ ' + C.fmtPrice(t.price, t.currency) + '</span></div>'
          + '<div class="record-amount">' + C.fmtPrice(native, t.currency) + amountSub + '</div>'
          + (t.memo ? '<div class="record-memo">' + esc(t.memo) + '</div>' : '')
          + '</button>';
      });
    });
    el.tradeList.innerHTML = html;
  }

  /* ---------------- 입출금 ---------------- */

  function renderCash() {
    var flows = C.cashflowsOf(state.data, state.account);
    var monthly = C.monthlyCashflow(state.data, state.account);
    var thisM = C.thisMonth();
    var thisNet = monthly[thisM] ? monthly[thisM].net : 0;
    el.cashMonth.textContent = C.fmtCompactWon(thisNet);
    el.cashMonth.className = thisNet > 0 ? '' : (thisNet < 0 ? 'down' : '');
    var totalNet = C.netDeposits(state.data, { account: state.account });
    el.cashTotal.textContent = C.fmtCompactWon(totalNet);
    el.cashTotal.className = totalNet < 0 ? 'down' : '';
    el.cashSub.textContent = flows.length ? flows.length + '건' : '';

    renderBars(monthly);

    if (!flows.length) {
      el.cashList.innerHTML = '<p class="empty-mini"><b>아직 입출금 내역이 없어요</b>매달 넣은 돈과 뺀 돈을 남겨 보세요.</p>';
      return;
    }

    var groups = {};
    var order = [];
    flows.forEach(function (c) {
      var m = c.date.slice(0, 7);
      if (!groups[m]) { groups[m] = []; order.push(m); }
      groups[m].push(c);
    });

    var html = '';
    order.forEach(function (m) {
      var items = groups[m];
      var net = monthly[m] ? monthly[m].net : 0;
      html += '<div class="record-month"><span>' + C.monthLabelKo(m) + ' · ' + items.length + '건</span>'
        + '<span class="sum">' + C.fmtSigned(net, C.fmtCompactWon) + '</span></div>';
      items.forEach(function (c) {
        html += '<button type="button" class="record" data-cash="' + esc(c.id) + '">'
          + '<div class="record-title"><span class="badge ' + c.type + '">' + (c.type === 'deposit' ? '입금' : '출금') + '</span>'
          + '<span class="sym">' + esc(c.memo || (c.type === 'deposit' ? '현금 입금' : '현금 출금')) + '</span></div>'
          + '<div class="record-sub"><span>' + C.dayLabel(c.date) + '</span><span>·</span><span>' + esc(c.account) + '</span></div>'
          + '<div class="record-amount ' + c.type + '">' + (c.type === 'deposit' ? '+' : '−') + C.fmtInt(c.amount) + '원</div>'
          + '</button>';
      });
    });
    el.cashList.innerHTML = html;
  }

  function renderBars(monthly) {
    var months = Object.keys(monthly).sort();
    if (!months.length) {
      el.cashBars.innerHTML = '<p class="empty-mini">입출금을 남기면 달마다 막대로 보여요.</p>';
      return;
    }
    var vals = months.map(function (m) { return monthly[m].net; });
    var hasNeg = vals.some(function (v) { return v < 0; });
    var hasPos = vals.some(function (v) { return v > 0; });
    var maxAbs = Math.max.apply(null, vals.map(Math.abs));
    if (!maxAbs) maxAbs = 1;

    var colW = 48;
    var W = Math.max(months.length * colW, 300);
    var H = 150;
    var top = 22, bottom = 30;
    var plotTop = top, plotBottom = H - bottom;
    var base = plotBottom;
    if (hasNeg && hasPos) base = plotTop + (plotBottom - plotTop) * 0.62;
    else if (hasNeg) base = plotTop + 4;
    var upH = base - plotTop;
    var downH = plotBottom - base;

    var offset = Math.max(0, (W - months.length * colW) / 2);
    var out = '<div class="bars-scroll"><svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="월별 순입금 막대 그래프" style="width:' + W + 'px">';
    out += '<line class="zero" x1="6" y1="' + base.toFixed(1) + '" x2="' + (W - 6) + '" y2="' + base.toFixed(1) + '"/>';

    months.forEach(function (m, i) {
      var v = monthly[m].net;
      var h = (Math.abs(v) / maxAbs) * (v >= 0 ? upH : downH);
      var x = offset + i * colW + (colW - 26) / 2;
      var y = v >= 0 ? base - h : base;
      var cls = v >= 0 ? 'bar-up' : 'bar-down';
      var label = v === 0 ? '0' : C.fmtSigned(v, C.fmtCompact);
      var ly = v >= 0 ? Math.max(12, y - 5) : Math.min(H - 20, y + h + 11);
      out += '<rect class="' + cls + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="26" height="' + Math.max(2, h).toFixed(1) + '" rx="5">'
        + '<title>' + C.monthLabelKo(m) + ' ' + C.fmtSigned(v, C.fmtCompactWon) + '</title></rect>';
      out += '<text class="bar-value" x="' + (offset + i * colW + colW / 2).toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle">' + label + '</text>';
      out += '<text class="bar-label" x="' + (offset + i * colW + colW / 2).toFixed(1) + '" y="' + (H - 9) + '" text-anchor="middle">' + m.slice(5, 7) + '월</text>';
    });
    out += '</svg></div>';
    el.cashBars.innerHTML = out;
  }

  /* ---------------- 환전 ---------------- */

  function renderExchange() {
    var s = C.exchangeSummary(state.data, state.account);
    var list = C.exchangesOf(state.data, state.account);
    var who = state.account === C.ALL ? '전체' : state.account;

    if (!s.count) {
      el.xNetUsd.textContent = '—';
      el.xNetUsd.className = 'hero-value empty';
      el.xAsOf.textContent = who + ' · 기록 없음';
      el.xNetKrw.textContent = '—';
      el.xNetKrw.className = '';
      el.xAvgRate.textContent = '—';
      el.xAvgRate.className = '';
      el.xNote.textContent = '원→달러, 달러→원 환전을 남기면 순 환전 달러와 평균 환전 환율이 계산돼요.';
    } else {
      el.xNetUsd.textContent = C.fmtUsd(s.netUsd);
      el.xNetUsd.className = 'hero-value ' + tone(s.netUsd);
      el.xAsOf.textContent = who + ' · ' + s.count + '건';
      el.xNetKrw.textContent = C.fmtCompactWon(s.netKrw);
      el.xNetKrw.className = tone(s.netKrw);
      el.xAvgRate.textContent = s.avgRate ? C.fmtRate(s.avgRate) + '원' : '—';
      el.xAvgRate.className = '';
      var notes = [];
      if (s.buys) notes.push('원→달러 ' + s.buys + '건 ' + C.fmtUsd(s.buyUsd) + ' (' + C.fmtCompactWon(s.buyKrw) + ')');
      if (s.sells) notes.push('달러→원 ' + s.sells + '건 ' + C.fmtUsd(s.sellUsd) + ' (' + C.fmtCompactWon(s.sellKrw) + ')');
      if (!s.avgRate) notes.push('원→달러 기록이 없어 평균 환전 환율은 아직 없어요.');
      el.xNote.textContent = notes.join(' · ');
    }

    el.xSub.textContent = list.length ? list.length + '건 · 최신순' : '';
    if (!list.length) {
      el.xList.innerHTML = '<p class="empty-mini"><b>아직 환전 기록이 없어요</b>‘+ 환전’으로 원화↔달러 환전을 남겨 보세요.</p>';
      return;
    }

    el.xList.innerHTML = list.map(function (x) {
      var toUsd = x.direction !== C.FX_DIR.TO_KRW;
      var badge = toUsd
        ? '<span class="badge krw_to_usd">원→달러</span>'
        : '<span class="badge usd_to_krw">달러→원</span>';
      return '<div class="xrow">'
        + '<button type="button" class="xrow-main" data-exchange="' + esc(x.id) + '">'
        + '<div class="record-title">' + badge + '<b class="x-usd">' + esc(C.fmtUsd(x.usdAmount)) + '</b></div>'
        + '<div class="record-sub"><span>' + C.dayLabel(x.date) + '</span><span>·</span><span>' + esc(x.account) + '</span>'
        + '<span>·</span><span>' + C.fmtRate(x.rate) + '원/$</span></div>'
        + (x.memo ? '<div class="record-memo">' + esc(x.memo) + '</div>' : '')
        + '</button>'
        + '<div class="xrow-side">'
        + '<b class="x-krw">' + esc(C.fmtWon(x.krwAmount)) + '</b>'
        + '<div class="xrow-actions">'
        + '<button type="button" data-xedit="' + esc(x.id) + '" aria-label="환전 수정">수정</button>'
        + '<button type="button" data-xdel="' + esc(x.id) + '" aria-label="환전 삭제">삭제</button>'
        + '</div></div></div>';
    }).join('');
  }

  /* ---------------- 배당 ---------------- */

  function renderDividend() {
    var s = C.dividendStats(state.data, state.account);
    var list = C.dividendsOf(state.data, state.account);
    var who = state.account === C.ALL ? '전체' : state.account;

    if (!s.count) {
      el.dvTotal.textContent = '기록 없음';
      el.dvTotal.className = 'hero-value empty';
      el.dvAsOf.textContent = who + ' · 기록 없음';
      el.dvUsd.textContent = '';
      el.dvYearLabel.textContent = '올해 배당금';
      el.dvYear.textContent = '—';
      el.dvYear.className = '';
      el.dvYearSub.textContent = '';
      el.dvMonth.textContent = '—';
      el.dvMonth.className = '';
      el.dvMonthSub.textContent = '';
      el.dvNote.textContent = '배당·분배금을 남기면 세후 금액이 예수금에 더해지고, 누적·올해·이번 달 배당금이 여기에 모여요.';
    } else {
      el.dvTotal.textContent = C.fmtWon(s.netKrw);
      el.dvTotal.className = 'hero-value';
      el.dvAsOf.textContent = who + ' · ' + s.count + '건';
      el.dvUsd.textContent = s.usdCount
        ? '달러 배당 ' + s.usdCount + '건 · 세후 ' + C.fmtUsd(s.netUsd)
        : '';
      el.dvYearLabel.textContent = s.year + '년 배당금';
      el.dvYear.textContent = wonShort(s.yearKrw);
      el.dvYearSub.textContent = s.yearUsd ? C.fmtUsd(s.yearUsd) : '';
      el.dvMonth.textContent = wonShort(s.monthKrw);
      el.dvMonthSub.textContent = s.monthUsd ? C.fmtUsd(s.monthUsd) : '';
      var notes = ['배당은 인출하지 않고 예수금에 더해요.'];
      if (s.cashKrw) notes.push('아직 스냅샷에 없는 ' + C.fmtWon(s.cashKrw) + '은 예수금·총자본에 더해 반영했어요.');
      notes.push('새 스냅샷을 남기면 그 안에 포함돼요.');
      el.dvNote.textContent = notes.join(' ');
    }

    renderDividendBars(s);

    el.dvSub.textContent = list.length ? list.length + '건 · 최신순' : '';
    if (!list.length) {
      el.dvList.innerHTML = '<p class="empty-mini"><b>아직 배당 기록이 없어요</b>‘+ 배당’으로 받은 배당·분배금을 남겨 보세요.</p>';
      return;
    }

    var groups = {};
    var order = [];
    list.forEach(function (d) {
      var m = d.date.slice(0, 7);
      if (!groups[m]) { groups[m] = []; order.push(m); }
      groups[m].push(d);
    });

    var html = '';
    order.forEach(function (m) {
      var items = groups[m];
      var sum = 0;
      items.forEach(function (d) { sum += d.netKrw; });
      html += '<div class="record-month"><span>' + C.monthLabelKo(m) + ' · ' + items.length + '건</span>'
        + '<span class="sum">+' + C.fmtInt(sum) + '원</span></div>';
      items.forEach(function (d) {
        var usd = d.currency === 'USD';
        var title = d.symbol || d.name || '배당';
        var nm = d.symbol && d.name && d.name !== d.symbol && d.name.length <= 14
          ? '<span class="nm">' + esc(d.name) + '</span>' : '';
        var calc = '';
        if (d.tax > 0) {
          calc = usd ? '세전 ' + C.fmtUsd(d.gross) + ' · 세금 ' + C.fmtUsd(d.tax) : '세금 ' + C.fmtWon(d.tax);
        }
        html += '<button type="button" class="record" data-dv="' + esc(d.id) + '">'
          + '<div class="record-title"><span class="badge dividend">배당</span>'
          + '<span class="sym">' + esc(title) + '</span>' + nm + '</div>'
          + '<div class="record-sub"><span>' + C.dayLabel(d.date) + '</span><span>·</span><span>' + esc(d.account) + '</span>'
          + (calc ? '<span>·</span><span>' + calc + '</span>' : '')
          + '</div>'
          + '<div class="record-amount dividend">+' + C.fmtInt(d.netKrw) + '원'
          + (usd ? '<span class="sub">' + C.fmtUsd(d.net) + ' · ' + C.fmtRate(d.fx) + '원</span>' : '')
          + '</div>'
          + (d.memo ? '<div class="record-memo">' + esc(d.memo) + '</div>' : '')
          + '</button>';
      });
    });
    el.dvList.innerHTML = html;
  }

  /* 작은 금액은 반올림하면 뚜렷이 달라져서 100만원 아래는 그대로 보여 줍니다. */
  function wonShort(v) {
    var n = Math.round(Number(v) || 0);
    return Math.abs(n) >= 1000000 ? C.fmtCompactWon(n) : C.fmtWon(n);
  }

  function renderDividendBars(s) {
    var months = s.months;
    if (!months.length) {
      el.dvBars.innerHTML = '<p class="empty-mini">배당을 남기면 달마다 막대로 보여요.</p>';
      return;
    }
    var vals = months.map(function (m) { return s.byMonth[m].netKrw; });
    var maxV = Math.max.apply(null, vals) || 1;
    var colW = 48;
    var W = Math.max(months.length * colW, 300);
    var H = 150;
    var top = 22, bottom = 30;
    var plotH = H - top - bottom;
    var base = H - bottom;
    var offset = Math.max(0, (W - months.length * colW) / 2);
    var out = '<div class="bars-scroll"><svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="월별 배당금 막대 그래프" style="width:' + W + 'px">';
    out += '<line class="zero" x1="6" y1="' + base + '" x2="' + (W - 6) + '" y2="' + base + '"/>';
    months.forEach(function (m, i) {
      var v = s.byMonth[m].netKrw;
      var h = (v / maxV) * plotH;
      var x = offset + i * colW + (colW - 26) / 2;
      var y = base - h;
      out += '<rect class="bar-up" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="26" height="' + Math.max(2, h).toFixed(1) + '" rx="5">'
        + '<title>' + C.monthLabelKo(m) + ' ' + C.fmtWon(v) + '</title></rect>';
      out += '<text class="bar-value" x="' + (offset + i * colW + colW / 2).toFixed(1) + '" y="' + Math.max(12, y - 5).toFixed(1) + '" text-anchor="middle">' + (v ? C.fmtCompact(v) : '0') + '</text>';
      out += '<text class="bar-label" x="' + (offset + i * colW + colW / 2).toFixed(1) + '" y="' + (H - 9) + '" text-anchor="middle">' + m.slice(5, 7) + '월</text>';
    });
    out += '</svg></div>';
    el.dvBars.innerHTML = out;
    var sc = el.dvBars.querySelector('.bars-scroll');
    if (sc && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = sc.scrollWidth;
  }

  /* ---------------- 실현손익 ---------------- */

  function wonText(v) {
    var n = Math.round(Number(v) || 0);
    return (n < 0 ? '-' : '') + '₩' + Math.abs(n).toLocaleString('ko-KR');
  }

  function signedWon(v) {
    var n = Math.round(Number(v) || 0);
    if (n > 0) return '+₩' + n.toLocaleString('ko-KR');
    if (n < 0) return '-₩' + Math.abs(n).toLocaleString('ko-KR');
    return '₩0';
  }

  function tone(v) { return v > 0 ? 'up' : (v < 0 ? 'down' : ''); }

  function renderPnl() {
    var scope = state.account;
    var scopeOk = !scope || scope === C.ALL || scope === '일반계좌';
    if (!scopeOk) {
      el.pnlTotal.textContent = '—';
      el.pnlTotal.className = 'hero-value empty';
      el.pnlAsOf.textContent = scope;
      el.pnlYearLabel.textContent = '실수입';
      el.pnlYearNet.textContent = '—';
      el.pnlYearNet.className = '';
      el.pnlTaxSum.textContent = '—';
      el.pnlNote.textContent = '실현손익은 일반계좌(메리츠·키움·삼성)에서 낸 손익이에요. 위에서 ‘일반계좌’를 누르면 모아 볼 수 있어요.';
      el.pnlCards.innerHTML = '<p class="empty-mini">일반계좌에서 보여 줘요.</p>';
      el.pnlBars.innerHTML = '<p class="empty-mini">일반계좌에서 보여 줘요.</p>';
      el.pnlTable.innerHTML = '<p class="empty-mini">일반계좌에서 보여 줘요.</p>';
      el.pnlSub.textContent = '';
      return;
    }

    var meta = state.data.realizedMeta || {};
    var rows = C.pnlRows(state.data);
    var years = C.pnlSummary(state.data);
    var total = C.pnlTotal(state.data);

    el.pnlTotal.textContent = C.fmtWon(total);
    el.pnlTotal.className = 'hero-value ' + tone(total);
    if (rows.length) {
      var first = rows[rows.length - 1].month;
      var last = rows[0].month;
      el.pnlAsOf.textContent = C.monthLabel(first) + ' ~ ' + C.monthLabel(last);
    } else {
      el.pnlAsOf.textContent = '기록 없음';
    }

    var thisYear = C.thisMonth().slice(0, 4);
    var pick = null;
    years.forEach(function (y) { if (y.year === thisYear) pick = y; });
    if (!pick && years.length) pick = years[0];
    el.pnlYearLabel.textContent = pick ? pick.year + '년 실수입' : '실수입';
    el.pnlYearNet.textContent = pick ? C.fmtCompactWon(pick.netKrw) : '—';
    el.pnlYearNet.className = pick ? tone(pick.netKrw) : '';

    var taxSum = years.reduce(function (s, y) { return s + (y.taxKrw || 0); }, 0);
    el.pnlTaxSum.textContent = taxSum ? C.fmtCompactWon(taxSum) : '—';

    var note = [];
    if (meta.fx) note.push('기준환율 ' + C.fmtRate(meta.fx) + '원');
    if (meta.note) note.push(meta.note);
    note.push('비고의 입금·출금 메모는 입출금 탭과 같은 내역이라 참고로만 보여 줘요.');
    el.pnlNote.textContent = note.join(' · ');

    if (!years.length) {
      el.pnlCards.innerHTML = '<p class="empty-mini">연도 기록이 없어요.</p>';
      el.pnlTable.innerHTML = '<p class="empty-mini"><b>아직 실현손익 기록이 없어요</b>‘+ 추가’로 달마다 실현한 손익을 남겨 보세요.</p>';
      el.pnlSub.textContent = '';
      el.pnlBars.innerHTML = '<p class="empty-mini">달마다 실현손익을 남기면 막대로 보여요.</p>';
      return;
    }

    var cards = '';
    years.forEach(function (y) {
      cards += '<button type="button" class="pnl-card" data-year="' + y.year + '" aria-label="' + y.year + '년 세금 고치기">'
        + '<span class="pnl-card-year">' + y.year + '<i>' + (y.count ? y.count + '개월' : '') + '</i></span>'
        + '<b class="pnl-card-sum ' + tone(y.sumKrw) + '">' + signedWon(y.sumKrw) + '</b>'
        + '<span class="pnl-card-line"><span>세금</span><i>' + (y.hasTax ? wonText(y.taxKrw) : '—') + '</i></span>'
        + '<span class="pnl-card-line"><span>실수입</span><i class="' + tone(y.netKrw) + '">' + (y.count || y.taxKrw ? signedWon(y.netKrw) : '—') + '</i></span>'
        + '</button>';
    });
    el.pnlCards.innerHTML = cards;

    el.pnlSub.textContent = rows.length + '개월 · 달을 누르면 고칠 수 있어요';
    var html = '';
    years.forEach(function (y, idx) {
      var open = state.pnlOpen.hasOwnProperty(y.year) ? state.pnlOpen[y.year] : idx < 2;
      html += '<details class="pnl-year" data-y="' + y.year + '"' + (open ? ' open' : '') + '>'
        + '<summary>'
        + '<span class="pnl-y">' + y.year + '</span>'
        + '<span class="pnl-y-sum ' + tone(y.sumKrw) + '">' + signedWon(y.sumKrw) + '</span>'
        + '<span class="pnl-y-sub">세금 ' + (y.hasTax ? wonText(y.taxKrw) : '—') + ' · 실수입 ' + signedWon(y.netKrw) + '</span>'
        + '</summary>'
        + '<div class="pnl-rows">';
      y.months.forEach(function (r) {
        html += '<button type="button" class="pnl-row" data-pnl="' + esc(r.id) + '">'
          + '<span class="pnl-m">' + Number(r.month.slice(5, 7)) + '월</span>'
          + '<span class="pnl-usd">' + C.fmtUsd(r.usd) + '</span>'
          + '<span class="pnl-krw ' + tone(r.krw) + '">' + wonText(r.krw) + '</span>';
        if (r.taxKrw) html += '<span class="pnl-tag">양도세 ' + wonText(r.taxKrw) + '</span>';
        if (r.memo) html += '<span class="pnl-memo">' + esc(r.memo) + '</span>';
        html += '</button>';
      });
      html += '</div>'
        + '<div class="pnl-foot">'
        + '<div><span>세전</span><b class="' + tone(y.sumKrw) + '">' + signedWon(y.sumKrw) + '</b></div>'
        + '<div><span>세금</span><b>' + (y.hasTax ? wonText(y.taxKrw) : '—') + '</b></div>'
        + '<div><span>실수입</span><b class="' + tone(y.netKrw) + '">' + signedWon(y.netKrw) + '</b></div>'
        + '</div>';
      if (y.refTaxKrw || y.refGrossKrw || y.refNetKrw) {
        html += '<p class="pnl-ref">시트 참고 — 실 양도소득세 ' + wonText(y.refTaxKrw)
          + ' · 양도소득총합계 ' + wonText(y.refGrossKrw) + ' · 계 ' + wonText(y.refNetKrw) + '</p>';
      }
      html += '</details>';
    });
    el.pnlTable.innerHTML = html;

    renderPnlBars(rows);
  }

  function renderPnlBars(rows) {
    if (!rows.length) {
      el.pnlBars.innerHTML = '<p class="empty-mini">달마다 실현손익을 남기면 막대로 보여요.</p>';
      return;
    }
    var chrono = rows.slice().reverse();
    var vals = chrono.map(function (r) { return r.krw; });
    var maxAbs = 0;
    vals.forEach(function (v) { maxAbs = Math.max(maxAbs, Math.abs(v)); });
    if (!maxAbs) maxAbs = 1;
    var hasNeg = vals.some(function (v) { return v < 0; });
    var hasPos = vals.some(function (v) { return v > 0; });
    var colW = 30;
    var W = chrono.length * colW;
    var H = 172;
    var plotTop = 26;
    var plotBottom = H - 26;
    var base = plotBottom;
    if (hasNeg && hasPos) base = plotTop + (plotBottom - plotTop) * 0.58;
    else if (hasNeg) base = plotTop + 4;
    var upH = base - plotTop;
    var downH = plotBottom - base;

    var out = '<div class="bars-scroll"><svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H
      + '" role="img" aria-label="월별 실현손익 막대 그래프" style="width:' + W + 'px">';
    out += '<line class="zero" x1="0" y1="' + base.toFixed(1) + '" x2="' + W + '" y2="' + base.toFixed(1) + '"/>';

    chrono.forEach(function (r, i) {
      var v = r.krw;
      var h = (Math.abs(v) / maxAbs) * (v >= 0 ? upH : downH);
      var y = v >= 0 ? base - h : base;
      var cls = v >= 0 ? 'bar-up' : 'bar-down';
      var x = i * colW + (colW - 18) / 2;
      out += '<g class="pnl-bar" data-month="' + r.month + '">'
        + '<rect class="' + cls + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="18" height="' + Math.max(2, h).toFixed(1) + '" rx="4">'
        + '<title>' + C.monthLabelKo(r.month) + ' ' + signedWon(v) + '</title></rect>'
        + '<rect class="bar-hit" x="' + (i * colW).toFixed(1) + '" y="' + plotTop + '" width="' + colW + '" height="' + (plotBottom - plotTop + 18) + '"/></g>';
      out += '<text class="bar-label" x="' + (i * colW + colW / 2).toFixed(1) + '" y="' + (H - 8)
        + '" text-anchor="middle">' + Number(r.month.slice(5, 7)) + '월</text>';
      if (r.month.slice(5, 7) === '01' || i === 0) {
        out += '<text class="bar-year" x="' + (i * colW + 2).toFixed(1) + '" y="13" text-anchor="start">' + r.month.slice(0, 4) + '</text>';
        if (i > 0) {
          out += '<line class="year-line" x1="' + (i * colW).toFixed(1) + '" y1="17" x2="' + (i * colW).toFixed(1) + '" y2="' + plotBottom + '"/>';
        }
      }
    });
    out += '</svg></div>';
    el.pnlBars.innerHTML = out;
    scrollPnlToEnd();
  }

  /* ---------------- 매매 모달 ---------------- */

  function chipHTML(accounts, selected, prefix) {
    var html = '';
    accounts.forEach(function (name, i) {
      html += '<button type="button" class="chip' + (selected === name ? ' is-on' : '') + '" data-' + prefix + '="' + i + '">'
        + tintDot(name) + esc(name) + '</button>';
    });
    return html;
  }

  function setSeg(container, attr, value) {
    Array.prototype.forEach.call(container.querySelectorAll('button'), function (b) {
      b.classList.toggle('is-on', b.getAttribute(attr) === value);
    });
  }

  function openTrade(id) {
    var t = id ? state.data.trades.filter(function (x) { return x.id === id; })[0] : null;
    state.tradeEditId = t ? t.id : null;
    form.trade.account = t ? t.account : (state.account !== C.ALL ? state.account : state.data.accounts[0]);
    form.trade.side = t ? t.side : 'buy';
    form.trade.currency = t ? t.currency : 'KRW';

    el.tradeTitle.textContent = t ? '매매 수정' : '매매 추가';
    el.tfAccounts.innerHTML = chipHTML(state.data.accounts, form.trade.account, 'acc');
    setSeg(el.tfSide, 'data-side', form.trade.side);
    setSeg(el.tfCurrency, 'data-cur', form.trade.currency);
    el.tfDate.value = t ? t.date : C.todayISO();
    el.tfName.value = t ? t.name : '';
    el.tfSymbol.value = t ? t.symbol : '';
    el.tfPrice.value = t ? t.price : '';
    el.tfQty.value = t ? t.qty : '';
    el.tfFx.value = t ? (t.fx || state.data.settings.usdRate) : state.data.settings.usdRate;
    el.tfMemo.value = t ? t.memo : '';
    el.tfFxField.hidden = form.trade.currency !== 'USD';
    el.tfDelete.hidden = !t;
    el.tfError.hidden = true;
    updateTradePreview();
    openModal(el.tradeModal, t ? null : '#tf-name');
  }

  function updateTradePreview() {
    var price = C.toNumber(el.tfPrice.value);
    var qty = C.toNumber(el.tfQty.value);
    var cur = form.trade.currency;
    var fx = cur === 'USD' ? C.toNumber(el.tfFx.value) : 1;
    var native = price * qty;
    if (!price && !qty) {
      el.tfPreview.textContent = '단가와 수량을 넣으면 금액이 계산돼요.';
      return;
    }
    var html = (form.trade.side === 'sell' ? '매도 금액 ' : '매수 금액 ') + '<b>' + C.fmtPrice(native, cur) + '</b>';
    if (cur === 'USD' && fx > 0) html += ' · 약 ' + C.fmtWon(native * fx);
    el.tfPreview.innerHTML = html;
  }

  function tradeError(message) {
    el.tfError.textContent = message;
    el.tfError.hidden = false;
  }

  async function saveTrade() {
    el.tfError.hidden = true;
    var item = {
      id: state.tradeEditId || C.newId('t'),
      date: el.tfDate.value,
      account: form.trade.account,
      side: form.trade.side,
      currency: form.trade.currency,
      symbol: el.tfSymbol.value.trim().toUpperCase(),
      name: el.tfName.value.trim(),
      price: C.toNumber(el.tfPrice.value),
      qty: C.toNumber(el.tfQty.value),
      fx: form.trade.currency === 'USD' ? C.toNumber(el.tfFx.value) : 1,
      memo: el.tfMemo.value.trim()
    };
    if (!item.account) return tradeError('계좌를 골라 주세요.');
    if (!item.date) return tradeError('날짜를 넣어 주세요.');
    if (!item.symbol && !item.name) return tradeError('종목명이나 티커를 넣어 주세요.');
    if (!(item.price > 0)) return tradeError('단가를 0보다 크게 넣어 주세요.');
    if (!(item.qty > 0)) return tradeError('수량을 0보다 크게 넣어 주세요.');
    if (item.currency === 'USD' && !(item.fx > 0)) return tradeError('환율을 넣어 주세요.');

    var existing = state.tradeEditId ? state.data.trades.filter(function (x) { return x.id === state.tradeEditId; })[0] : null;
    if (existing) item.createdAt = existing.createdAt;
    var norm = C.normalizeTrade(item, state.data.settings);
    if (!norm) return tradeError('내용을 확인해 주세요.');

    if (norm.side === 'sell') {
      var probe = { trades: state.data.trades.filter(function (x) { return x.id !== norm.id; }) };
      var list = C.holdings(probe, norm.account);
      var key = norm.account + '|' + norm.currency + '|' + (norm.symbol || norm.name);
      var held = 0;
      list.forEach(function (h) { if (h.key === key) held = h.qty; });
      if (norm.qty > held + 0.0000001) {
        var ok = await askConfirm({
          title: '보유 수량보다 많아요',
          message: '지금 보유 ' + C.fmtQty(held) + '주인데 ' + C.fmtQty(norm.qty) + '주를 매도하려 해요. 그래도 저장할까요?',
          okText: '저장',
          danger: false
        });
        if (!ok) return;
      }
    }

    if (existing) {
      state.data.trades = state.data.trades.map(function (x) { return x.id === norm.id ? norm : x; });
    } else {
      state.data.trades.push(norm);
    }
    if (norm.currency === 'USD') state.data.settings.usdRate = norm.fx;
    commit();
    closeModal(el.tradeModal);
    toast(existing ? '매매를 고쳤어요.' : '매매를 저장했어요.');
  }

  async function deleteTrade() {
    if (!state.tradeEditId) return;
    var ok = await askConfirm({ title: '매매를 삭제할까요?', message: '삭제하면 보유 현황과 그래프의 원가 계산에서 빠져요.', okText: '삭제' });
    if (!ok) return;
    var id = state.tradeEditId;
    state.data.trades = state.data.trades.filter(function (x) { return x.id !== id; });
    state.data.deleted.trades[id] = new Date().toISOString();
    state.tradeEditId = null;
    commit();
    closeModal(el.tradeModal);
    toast('매매를 삭제했어요.');
  }

  /* ---------------- 입출금 모달 ---------------- */

  function openCash(id) {
    var c = id ? state.data.cashflows.filter(function (x) { return x.id === id; })[0] : null;
    state.cashEditId = c ? c.id : null;
    form.cash.account = c ? c.account : (state.account !== C.ALL ? state.account : state.data.accounts[0]);
    form.cash.type = c ? c.type : 'deposit';
    el.cashTitle.textContent = c ? '입출금 수정' : '입출금 추가';
    el.cfAccounts.innerHTML = chipHTML(state.data.accounts, form.cash.account, 'acc');
    setSeg(el.cfType, 'data-type', form.cash.type);
    el.cfDate.value = c ? c.date : C.todayISO();
    el.cfAmount.value = c ? C.fmtInt(c.amount) : '';
    el.cfMemo.value = c ? c.memo : '';
    el.cfDelete.hidden = !c;
    el.cfError.hidden = true;
    openModal(el.cashModal, c ? null : '#cf-amount');
  }

  function cashError(m) { el.cfError.textContent = m; el.cfError.hidden = false; }

  function saveCash() {
    el.cfError.hidden = true;
    var amount = Math.abs(C.toNumber(el.cfAmount.value));
    if (!form.cash.account) return cashError('계좌를 골라 주세요.');
    if (!el.cfDate.value) return cashError('날짜를 넣어 주세요.');
    if (!(amount > 0)) return cashError('금액을 넣어 주세요.');
    var existing = state.cashEditId ? state.data.cashflows.filter(function (x) { return x.id === state.cashEditId; })[0] : null;
    var item = C.normalizeCashflow({
      id: state.cashEditId || C.newId('c'),
      date: el.cfDate.value,
      account: form.cash.account,
      type: form.cash.type,
      amount: amount,
      memo: el.cfMemo.value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString()
    });
    if (!item) return cashError('내용을 확인해 주세요.');
    if (existing) {
      state.data.cashflows = state.data.cashflows.map(function (x) { return x.id === item.id ? item : x; });
    } else {
      state.data.cashflows.push(item);
    }
    commit();
    closeModal(el.cashModal);
    toast(existing ? '입출금을 고쳤어요.' : (item.type === 'deposit' ? '입금을 기록했어요.' : '출금을 기록했어요.'));
  }

  async function deleteCash() {
    if (!state.cashEditId) return;
    var ok = await askConfirm({ title: '입출금을 삭제할까요?', message: '삭제하면 누적 순입금과 그래프에서 빠져요.', okText: '삭제' });
    if (!ok) return;
    var id = state.cashEditId;
    state.data.cashflows = state.data.cashflows.filter(function (x) { return x.id !== id; });
    state.data.deleted.cashflows[id] = new Date().toISOString();
    state.cashEditId = null;
    commit();
    closeModal(el.cashModal);
    toast('입출금을 삭제했어요.');
  }

  /* ---------------- 환전 모달 ---------------- */

  /* 환전 입력에서 사용자가 직접 고친 칸의 순서. 남은 한 칸은 가장 최근에 고친
     두 칸으로 계산합니다. (예: 원화만 치면 환율로 달러를, 원화·달러를 치면 환율을) */
  var xTouch = {};
  var xSeq = 0;

  function exchangeValues() {
    return {
      krw: Math.round(C.toNumber(el.xfKrw.value)),
      usd: C.round(C.toNumber(el.xfUsd.value), 2),
      rate: C.round(C.toNumber(el.xfRate.value), 2)
    };
  }

  function openExchange(id) {
    var x = id ? state.data.exchanges.filter(function (v) { return v.id === id; })[0] : null;
    state.exchangeEditId = x ? x.id : null;
    xTouch = {};
    xSeq = 0;
    var acc = state.account;
    if (!acc || acc === C.ALL || state.data.accounts.indexOf(acc) < 0) acc = state.data.accounts[0];
    form.exchange.account = x ? x.account : acc;
    form.exchange.direction = x ? x.direction : C.FX_DIR.TO_USD;

    el.xTitle.textContent = x ? '환전 수정' : '환전 추가';
    el.xfAccounts.innerHTML = chipHTML(state.data.accounts, form.exchange.account, 'acc');
    setSeg(el.xfDirection, 'data-dir', form.exchange.direction);
    el.xfDate.value = x ? x.date : C.todayISO();
    el.xfKrw.value = x ? C.fmtInt(x.krwAmount) : '';
    el.xfUsd.value = x ? x.usdAmount.toFixed(2) : '';
    el.xfRate.value = x ? C.fmtRate(x.rate) : C.fmtRate(state.data.settings.usdRate);
    el.xfMemo.value = x ? x.memo : '';
    el.xfDelete.hidden = !x;
    el.xfError.hidden = true;
    updateExchangePreview();
    openModal(el.exchangeModal, x ? null : '#xf-krw');
  }

  /* 마지막으로 고친 칸은 그대로 두고, 나머지 두 칸 중 덜 최근에 고친 칸을 다시 계산합니다. */
  function recalcExchange(edited) {
    xSeq += 1;
    xTouch[edited] = xSeq;

    var v = exchangeValues();
    if (!(v[edited] > 0)) { updateExchangePreview(); return; }

    var others = ['krw', 'usd', 'rate'].filter(function (f) { return f !== edited; });
    var a = others[0];
    var b = others[1];
    var derived;
    if (v[a] > 0 && v[b] > 0) {
      derived = (xTouch[a] || 0) <= (xTouch[b] || 0) ? a : b;
    } else if (v[a] > 0) {
      derived = b;
    } else if (v[b] > 0) {
      derived = a;
    } else {
      updateExchangePreview();
      return;
    }

    var src = derived === a ? b : a;
    var pair = {};
    pair[edited] = v[edited];
    pair[src] = v[src];
    var value = 0;
    if (derived === 'rate' && pair.krw > 0 && pair.usd > 0) value = C.round(pair.krw / pair.usd, 2);
    else if (derived === 'usd' && pair.krw > 0 && pair.rate > 0) value = C.round(pair.krw / pair.rate, 2);
    else if (derived === 'krw' && pair.usd > 0 && pair.rate > 0) value = Math.round(pair.usd * pair.rate);

    if (derived === 'usd') el.xfUsd.value = value > 0 ? value.toFixed(2) : '';
    else if (derived === 'krw') el.xfKrw.value = value > 0 ? String(value) : '';
    else if (derived === 'rate') el.xfRate.value = value > 0 ? value.toFixed(2) : '';
    updateExchangePreview();
  }

  function updateExchangePreview() {
    var v = exchangeValues();
    if (!v.krw && !v.usd && !v.rate) {
      el.xLive.textContent = '—';
      el.xfPreview.textContent = '원화·달러·환율 중 두 칸만 넣으면 나머지가 자동으로 계산돼요.';
      return;
    }
    var toUsd = form.exchange.direction !== C.FX_DIR.TO_KRW;
    var dirText = toUsd ? '원→달러' : '달러→원';
    var krwText = v.krw > 0 ? C.fmtWon(v.krw) : '—';
    var usdText = v.usd > 0 ? C.fmtUsd(v.usd) : '—';
    var body = '<b>' + esc(krwText) + '</b> ' + (toUsd ? '→' : '←') + ' <b>' + esc(usdText) + '</b>';
    if (v.rate > 0) body += ' · 적용 환율 <b>' + esc(C.fmtRate(v.rate)) + '원/$</b>';
    el.xfPreview.innerHTML = dirText + ' · ' + body;
    el.xLive.textContent = dirText + ' ' + usdText + ' · ' + krwText;
  }

  function exchangeError(m) { el.xfError.textContent = m; el.xfError.hidden = false; }

  function saveExchange() {
    el.xfError.hidden = true;
    var v = exchangeValues();
    var filled = (v.krw > 0 ? 1 : 0) + (v.usd > 0 ? 1 : 0) + (v.rate > 0 ? 1 : 0);
    if (!form.exchange.account) return exchangeError('계좌를 골라 주세요.');
    if (!el.xfDate.value) return exchangeError('날짜를 넣어 주세요.');
    if (filled < 2) return exchangeError('원화·달러·환율 중 두 개를 넣어 주세요.');

    var existing = state.exchangeEditId
      ? state.data.exchanges.filter(function (x) { return x.id === state.exchangeEditId; })[0]
      : null;
    var item = C.normalizeExchange({
      id: state.exchangeEditId || C.newId('x'),
      date: el.xfDate.value,
      account: form.exchange.account,
      direction: form.exchange.direction,
      krwAmount: v.krw,
      usdAmount: v.usd,
      rate: v.rate,
      memo: el.xfMemo.value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString()
    });
    if (!item) return exchangeError('내용을 확인해 주세요.');

    if (!state.data.exchanges) state.data.exchanges = [];
    if (existing) {
      state.data.exchanges = state.data.exchanges.map(function (x) { return x.id === item.id ? item : x; });
    } else {
      state.data.exchanges.push(item);
    }
    commit();
    closeModal(el.exchangeModal);
    toast(existing ? '환전 기록을 고쳤어요.' : '환전을 저장했어요.');
  }

  async function removeExchange(id) {
    var x = (state.data.exchanges || []).filter(function (v) { return v.id === id; })[0];
    if (!x) return;
    var ok = await askConfirm({
      title: '환전 기록을 삭제할까요?',
      message: C.monthLabelKo(x.date.slice(0, 7)) + ' ' + C.dayLabel(x.date) + ' ' + x.account + ' '
        + (x.direction === C.FX_DIR.TO_KRW ? '달러→원' : '원→달러') + ' ' + C.fmtUsd(x.usdAmount)
        + ' 기록을 지워요. 순 환전 달러와 평균 환율에서도 빠져요.',
      okText: '삭제'
    });
    if (!ok) return;
    state.data.exchanges = (state.data.exchanges || []).filter(function (v) { return v.id !== id; });
    if (!state.data.deleted) state.data.deleted = {};
    if (!state.data.deleted.exchanges) state.data.deleted.exchanges = {};
    state.data.deleted.exchanges[id] = new Date().toISOString();
    if (state.exchangeEditId === id) state.exchangeEditId = null;
    commit();
    closeModal(el.exchangeModal);
    toast('환전 기록을 삭제했어요.');
  }

  /* ---------------- 배당 모달 ---------------- */

  var dvTouch = {};
  var dvSeq = 0;

  function dvDecimals() { return form.dividend.currency === 'USD' ? 2 : 0; }

  function numText(v, dec) {
    return dec ? Number(v).toFixed(dec) : String(Math.round(Number(v) || 0));
  }

  function dividendValues() {
    var dec = dvDecimals();
    function pick(node) { return dec ? C.round(C.toNumber(node.value), 2) : Math.round(C.toNumber(node.value)); }
    return {
      gross: pick(el.dvfGross),
      tax: pick(el.dvfTax),
      net: pick(el.dvfNet),
      fx: C.round(C.toNumber(el.dvfFx.value), 2)
    };
  }

  function openDividend(id) {
    var d = id ? (state.data.dividends || []).filter(function (v) { return v.id === id; })[0] : null;
    state.dividendEditId = d ? d.id : null;
    dvTouch = {};
    dvSeq = 0;
    var acc = state.account;
    if (!acc || acc === C.ALL || state.data.accounts.indexOf(acc) < 0) acc = state.data.accounts[0];
    form.dividend.account = d ? d.account : acc;
    form.dividend.currency = d ? d.currency : 'USD';
    var dec = dvDecimals();

    el.dvTitle.textContent = d ? '배당 수정' : '배당 추가';
    el.dvfAccounts.innerHTML = chipHTML(state.data.accounts, form.dividend.account, 'acc');
    setSeg(el.dvfCurrency, 'data-cur', form.dividend.currency);
    el.dvfDate.value = d ? d.date : C.todayISO();
    el.dvfName.value = d ? d.name : '';
    el.dvfSymbol.value = d ? d.symbol : '';
    el.dvfGross.value = d ? numText(d.gross, dec) : '';
    el.dvfTax.value = d && d.tax ? numText(d.tax, dec) : '';
    el.dvfNet.value = d ? numText(d.net, dec) : '';
    el.dvfFx.value = d && d.currency === 'USD' && d.fx ? C.fmtRate(d.fx) : C.fmtRate(state.data.settings.usdRate);
    el.dvfMemo.value = d ? d.memo : '';
    el.dvfFxField.hidden = form.dividend.currency !== 'USD';
    el.dvfDelete.hidden = !d;
    el.dvfError.hidden = true;
    updateDividendPreview();
    openModal(el.dividendModal, d ? null : '#dvf-gross');
  }

  /* 세전·세금·세후 중 하나를 고치면 나머지 한 칸을 맞춰 줍니다. */
  function recalcDividend(edited) {
    dvSeq += 1;
    dvTouch[edited] = dvSeq;
    var dec = dvDecimals();
    var v = dividendValues();
    if (edited === 'net') {
      if (v.gross > 0) {
        var tax = C.round(v.gross - v.net, dec);
        el.dvfTax.value = tax > 0 ? numText(tax, dec) : '';
      }
    } else {
      if (v.gross > 0) {
        var net = C.round(v.gross - v.tax, dec);
        el.dvfNet.value = net >= 0 ? numText(net, dec) : '';
      }
    }
    updateDividendPreview();
  }

  function updateDividendPreview() {
    var usd = form.dividend.currency === 'USD';
    var v = dividendValues();
    var defaultText = '세전·세금·세후 중 둘만 넣으면 나머지가 자동으로 계산돼요.';
    if (!v.net && !v.gross && !v.tax) {
      el.dvLive.textContent = '';
      el.dvfPreview.textContent = defaultText;
      return;
    }
    var krw = usd ? (v.fx > 0 ? Math.round(v.net * v.fx) : 0) : v.net;
    var grossT = usd ? C.fmtUsd(v.gross) : C.fmtWon(v.gross);
    var taxT = usd ? C.fmtUsd(v.tax) : C.fmtWon(v.tax);
    var netT = usd ? C.fmtUsd(v.net) : C.fmtWon(v.net);
    el.dvfPreview.innerHTML = '세전 <b>' + esc(grossT) + '</b> · 세금 <b>' + esc(taxT) + '</b> · 세후 <b>' + esc(netT) + '</b>'
      + (usd ? (krw ? ' → <b>' + esc(C.fmtWon(krw)) + '</b>' : ' · 환율을 넣으면 원화가 계산돼요') : '');
    el.dvLive.textContent = '세후 ' + netT + (usd && krw ? ' · ' + C.fmtWon(krw) : '');
  }

  function dvError(m) { el.dvfError.textContent = m; el.dvfError.hidden = false; }

  function saveDividend() {
    el.dvfError.hidden = true;
    var usd = form.dividend.currency === 'USD';
    var v = dividendValues();
    if (!form.dividend.account) return dvError('계좌를 골라 주세요.');
    if (!el.dvfDate.value) return dvError('지급일을 넣어 주세요.');
    if (!(v.net > 0)) return dvError('세후 금액을 넣어 주세요.');
    if (!(v.gross >= v.net)) return dvError('세전 금액이 세후보다 작아요. 금액을 확인해 주세요.');
    if (usd && !(v.fx > 0)) return dvError('적용 환율을 넣어 주세요.');

    var existing = state.dividendEditId
      ? (state.data.dividends || []).filter(function (x) { return x.id === state.dividendEditId; })[0]
      : null;
    var item = C.normalizeDividend({
      id: state.dividendEditId || C.newId('d'),
      date: el.dvfDate.value,
      account: form.dividend.account,
      currency: form.dividend.currency,
      symbol: el.dvfSymbol.value.trim(),
      name: el.dvfName.value.trim(),
      gross: v.gross,
      tax: v.tax,
      net: v.net,
      fx: usd ? v.fx : 0,
      cashIncluded: existing ? existing.cashIncluded : false,
      memo: el.dvfMemo.value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString()
    }, state.data.settings);
    if (!item) return dvError('내용을 확인해 주세요.');

    if (!state.data.dividends) state.data.dividends = [];
    if (existing) {
      state.data.dividends = state.data.dividends.map(function (x) { return x.id === item.id ? item : x; });
    } else {
      state.data.dividends.push(item);
    }
    commit();
    closeModal(el.dividendModal);
    toast(existing ? '배당 기록을 고쳤어요.' : '배당을 기록했어요. 예수금에 더했어요.');
  }

  async function removeDividend(id) {
    var d = (state.data.dividends || []).filter(function (v) { return v.id === id; })[0];
    if (!d) return;
    var ok = await askConfirm({
      title: '배당 기록을 삭제할까요?',
      message: C.dayLabel(d.date) + ' ' + d.account + ' ' + (d.symbol || d.name || '배당') + ' '
        + C.fmtWon(d.netKrw) + ' 기록을 지워요. 예수금·총자본과 누적 배당금에서도 빠져요.',
      okText: '삭제'
    });
    if (!ok) return;
    state.data.dividends = (state.data.dividends || []).filter(function (v) { return v.id !== id; });
    if (!state.data.deleted) state.data.deleted = {};
    if (!state.data.deleted.dividends) state.data.deleted.dividends = {};
    state.data.deleted.dividends[id] = new Date().toISOString();
    if (state.dividendEditId === id) state.dividendEditId = null;
    commit();
    closeModal(el.dividendModal);
    toast('배당 기록을 삭제했어요.');
  }

  /* ---------------- 실현손익 모달 ---------------- */

  function pnlNextMonth() {
    var rows = C.pnlRows(state.data);
    if (rows.length) return C.addMonths(rows[0].month, 1);
    return C.thisMonth();
  }

  function openPnl(id, month) {
    var row = id ? state.data.realizedPnl.filter(function (x) { return x.id === id; })[0] : null;
    if (!row && month) row = state.data.realizedPnl.filter(function (x) { return x.month === month; })[0] || null;
    state.pnlEditId = row ? row.id : null;
    el.pnlTitle.textContent = row ? '실현손익 수정' : '실현손익 추가';
    el.pfMonth.value = row ? row.month : pnlNextMonth();
    el.pfUsd.value = row && row.usd ? String(row.usd) : '';
    el.pfKrw.value = row && row.krw ? C.fmtInt(row.krw) : '';
    el.pfTax.value = row && row.taxKrw ? C.fmtInt(row.taxKrw) : '';
    el.pfMemo.value = row ? row.memo : '';
    el.pfDelete.hidden = !row;
    el.pfError.hidden = true;
    updatePnlPreview();
    openModal(el.pnlModal, row ? null : '#pf-usd');
  }

  function updatePnlPreview() {
    var usd = C.toNumber(el.pfUsd.value);
    var krw = C.toNumber(el.pfKrw.value);
    var fx = (state.data.realizedMeta && state.data.realizedMeta.fx) || 0;
    if (!usd && !krw) {
      el.pnlLive.textContent = '—';
      el.pfPreview.textContent = fx
        ? '달러만 넣으면 기준환율 ' + C.fmtRate(fx) + '원으로 원화를 계산해요.'
        : '달러와 원화를 함께 적으면 그대로 저장해요.';
      return;
    }
    var showed = krw;
    if (!showed && usd && fx) showed = Math.round(usd * fx);
    el.pnlLive.textContent = C.fmtUsd(usd) + ' · ' + wonText(showed);
    el.pfPreview.innerHTML = '<b>' + C.fmtUsd(usd) + '</b> · <b>' + wonText(showed) + '</b>'
      + (krw ? '' : ' <span class="preview-note">(기준환율로 계산)</span>');
  }

  function pnlError(m) { el.pfError.textContent = m; el.pfError.hidden = false; }

  function savePnl() {
    el.pfError.hidden = true;
    var meta = state.data.realizedMeta || {};
    var month = C.monthOf(el.pfMonth.value);
    if (!month) return pnlError('기준 월을 골라 주세요.');
    var usd = C.toNumber(el.pfUsd.value);
    var krw = C.toNumber(el.pfKrw.value);
    var tax = C.toNumber(el.pfTax.value);
    if (!krw && usd && meta.fx) krw = Math.round(usd * meta.fx);
    if (!usd && !krw && !tax) return pnlError('실현손익이나 양도세를 넣어 주세요.');

    var existing = state.pnlEditId
      ? state.data.realizedPnl.filter(function (x) { return x.id === state.pnlEditId; })[0]
      : null;
    var other = state.data.realizedPnl.filter(function (x) {
      return x.month === month && (!existing || x.id !== existing.id);
    })[0];
    if (other) return pnlError(C.monthLabelKo(month) + ' 기록이 이미 있어요. 그 달을 눌러 고쳐 주세요.');

    var item = C.normalizePnl({
      id: existing ? existing.id : C.newId('p'),
      month: month,
      usd: usd,
      krw: krw,
      taxKrw: tax,
      memo: el.pfMemo.value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString()
    });
    if (!item) return pnlError('내용을 확인해 주세요.');
    if (existing) {
      state.data.realizedPnl = state.data.realizedPnl.map(function (x) { return x.id === item.id ? item : x; });
    } else {
      state.data.realizedPnl.push(item);
    }
    commit();
    closeModal(el.pnlModal);
    toast(existing ? '실현손익을 고쳤어요.' : C.monthLabelKo(month) + ' 실현손익을 저장했어요.');
  }

  async function deletePnl() {
    if (!state.pnlEditId) return;
    var row = state.data.realizedPnl.filter(function (x) { return x.id === state.pnlEditId; })[0];
    var ok = await askConfirm({
      title: '이 달 기록을 삭제할까요?',
      message: (row ? C.monthLabelKo(row.month) + ' 실현손익을 삭제해요. 연도 합계와 그래프에서도 빠져요.' : '삭제하면 그래프와 합계에서 빠져요.'),
      okText: '삭제'
    });
    if (!ok) return;
    var id = state.pnlEditId;
    state.data.realizedPnl = state.data.realizedPnl.filter(function (x) { return x.id !== id; });
    state.data.deleted.realizedPnl[id] = new Date().toISOString();
    state.pnlEditId = null;
    commit();
    closeModal(el.pnlModal);
    toast('실현손익을 삭제했어요.');
  }

  function openPnlYear(year) {
    state.pnlTaxYear = String(year || '');
    var rec = C.pnlYearRecord(state.data, state.pnlTaxYear);
    el.pytTitle.textContent = state.pnlTaxYear + '년 세금';
    el.pytUsd.value = rec && rec.taxUsd ? String(rec.taxUsd) : '';
    el.pytKrw.value = rec && rec.taxKrw ? C.fmtInt(rec.taxKrw) : '';
    el.pytError.hidden = true;
    openModal(el.pnlYearModal, '#pyt-krw');
  }

  function pnlYearError(m) { el.pytError.textContent = m; el.pytError.hidden = false; }

  function savePnlYear() {
    el.pytError.hidden = true;
    var year = state.pnlTaxYear;
    if (!year) return;
    var meta = state.data.realizedMeta || {};
    var usd = C.toNumber(el.pytUsd.value);
    var krw = C.toNumber(el.pytKrw.value);
    if (!krw && usd && meta.fx) krw = Math.round(usd * meta.fx);

    var live = null;
    C.pnlSummary(state.data).forEach(function (y) { if (y.year === year) live = y; });
    var rec = C.pnlYearRecord(state.data, year);
    var sumUsd = live ? live.sumUsd : (rec ? rec.sumUsd : 0);
    var sumKrw = live ? live.sumKrw : (rec ? rec.sumKrw : 0);
    var netUsd = C.round(sumUsd - usd, 2);
    var item = C.normalizePnlYear({
      year: year,
      sumUsd: sumUsd,
      sumKrw: sumKrw,
      taxUsd: usd,
      taxKrw: krw,
      netUsd: netUsd,
      netKrw: meta.fx ? Math.round(netUsd * meta.fx) : Math.round(sumKrw - krw),
      refTaxKrw: rec ? rec.refTaxKrw : 0,
      refGrossKrw: rec ? rec.refGrossKrw : 0,
      refNetKrw: rec ? rec.refNetKrw : 0,
      updatedAt: new Date().toISOString()
    });
    if (!item) return pnlYearError('연도를 확인해 주세요.');
    var found = false;
    state.data.realizedYears = state.data.realizedYears.map(function (x) {
      if (String(x.year) === item.year) { found = true; return item; }
      return x;
    });
    if (!found) state.data.realizedYears.push(item);
    commit();
    closeModal(el.pnlYearModal);
    toast(year + '년 세금을 저장했어요.');
  }

  /* ---------------- 스냅샷 모달 ---------------- */

  function openSnapshot(month) {
    var m = month || C.thisMonth();
    var existing = C.snapshotOf(state.data, m);
    state.snapMonth = existing ? existing.month : null;
    form.snap.mode = existing ? existing.mode : 'accounts';
    el.snapTitle.textContent = existing ? '스냅샷 수정' : '월별 자본 스냅샷';
    el.sfMonth.value = m;
    setSeg(el.sfMode, 'data-mode', form.snap.mode);
    el.sfAccounts.hidden = form.snap.mode !== 'accounts';
    el.sfTotal.hidden = form.snap.mode !== 'total';
    el.sfTotalValue.value = existing && existing.mode === 'total' ? C.fmtInt(existing.total) : '';
    el.sfTotalCash.value = existing && existing.mode === 'total' && existing.cash ? C.fmtInt(existing.cash) : '';
    el.sfMemo.value = existing ? existing.memo : '';
    el.sfDelete.hidden = !existing;
    el.sfError.hidden = true;
    el.sfHint.textContent = existing
      ? '이 달 기록을 고치면 아래 그래프와 표도 함께 바뀌어요.'
      : '그 달 말일 기준으로 적어 주세요. 계좌별로 나눠 적으면 계좌별 보기에서도 볼 수 있어요.';
    renderSnapAccounts(existing);
    updateSnapSum();
    openModal(el.snapshotModal, null);
  }

  function renderSnapAccounts(existing) {
    var html = '';
    state.data.accounts.forEach(function (name, i) {
      var a = existing && existing.mode === 'accounts' && existing.accounts[name] ? existing.accounts[name] : null;
      html += '<div class="snap-acc">'
        + '<div class="snap-acc-head">' + tintDot(name) + esc(name) + '</div>'
        + '<div class="snap-acc-inputs">'
        + '<div><label>평가금</label><input class="input num" data-snap-i="' + i + '" data-kind="value" inputmode="numeric" data-int="1" placeholder="0" value="' + (a && a.value ? C.fmtInt(a.value) : '') + '"></div>'
        + '<div><label>현금</label><input class="input num" data-snap-i="' + i + '" data-kind="cash" inputmode="numeric" data-int="1" placeholder="0" value="' + (a && a.cash ? C.fmtInt(a.cash) : '') + '"></div>'
        + '</div></div>';
    });
    el.sfAccounts.innerHTML = html;
  }

  function readSnapAccounts() {
    var map = {};
    Array.prototype.forEach.call(el.sfAccounts.querySelectorAll('[data-snap-i]'), function (input) {
      var i = Number(input.getAttribute('data-snap-i'));
      var name = state.data.accounts[i];
      var kind = input.getAttribute('data-kind');
      var v = C.toNumber(input.value);
      if (!name) return;
      if (!map[name]) map[name] = { value: 0, cash: 0 };
      map[name][kind] = v;
    });
    return map;
  }

  function updateSnapSum() {
    var value = 0, cash = 0;
    if (form.snap.mode === 'accounts') {
      var map = readSnapAccounts();
      Object.keys(map).forEach(function (k) { value += map[k].value; cash += map[k].cash; });
    } else {
      value = C.toNumber(el.sfTotalValue.value) - C.toNumber(el.sfTotalCash.value);
      cash = C.toNumber(el.sfTotalCash.value);
      if (value < 0) value = 0;
    }
    el.sfSumValue.textContent = C.fmtWon(value);
    el.sfSumCash.textContent = C.fmtWon(cash);
    el.sfSumTotal.textContent = C.fmtWon(value + cash);
    if (el.sfLive) el.sfLive.textContent = '총자본 ' + C.fmtWon(value + cash);
  }

  function switchSnapMode(mode) {
    if (mode === form.snap.mode) return;
    if (mode === 'total') {
      var map = readSnapAccounts();
      var total = 0;
      Object.keys(map).forEach(function (k) { total += map[k].value + map[k].cash; });
      if (total && !C.toNumber(el.sfTotalValue.value)) el.sfTotalValue.value = C.fmtInt(total);
    }
    form.snap.mode = mode;
    setSeg(el.sfMode, 'data-mode', mode);
    el.sfAccounts.hidden = mode !== 'accounts';
    el.sfTotal.hidden = mode !== 'total';
    updateSnapSum();
  }

  function snapError(m) { el.sfError.textContent = m; el.sfError.hidden = false; }

  async function saveSnapshot() {
    el.sfError.hidden = true;
    var month = C.monthOf(el.sfMonth.value);
    if (!month) return snapError('기준 월을 골라 주세요.');
    var existing = C.snapshotOf(state.data, month);
    var mode = form.snap.mode;
    var map = mode === 'accounts' ? readSnapAccounts() : {};
    var total = 0, cash = 0, value = 0;

    if (mode === 'accounts') {
      Object.keys(map).forEach(function (k) {
        value += map[k].value;
        cash += map[k].cash;
      });
      total = value + cash;
      if (total <= 0) return snapError('계좌별 평가금이나 현금을 하나 이상 적어 주세요.');
    } else {
      total = C.toNumber(el.sfTotalValue.value);
      cash = C.toNumber(el.sfTotalCash.value);
      if (total <= 0) return snapError('총 평가자본을 넣어 주세요.');
      if (cash > total) return snapError('현금이 총 평가자본보다 클 수 없어요.');
    }

    var snap = C.normalizeSnapshot({
      month: month,
      mode: mode,
      accounts: map,
      total: total,
      cash: cash,
      memo: el.sfMemo.value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    if (!snap) return snapError('내용을 확인해 주세요.');

    if (existing && existing.month !== snap.month) {
      state.data.snapshots = state.data.snapshots.filter(function (s) { return s.month !== existing.month; });
      state.data.deleted.snapshots[existing.month] = new Date().toISOString();
    }
    var replaced = false;
    state.data.snapshots = state.data.snapshots.map(function (s) {
      if (s.month === snap.month) { replaced = true; return snap; }
      return s;
    });
    if (!replaced) state.data.snapshots.push(snap);
    state.data.snapshots.sort(function (a, b) { return a.month < b.month ? -1 : 1; });
    delete state.data.deleted.snapshots[snap.month];

    commit();
    closeModal(el.snapshotModal);
    toast(existing ? '스냅샷을 고쳤어요.' : C.monthLabelKo(snap.month) + ' 스냅샷을 남겼어요.');
  }

  async function deleteSnapshot() {
    var month = C.monthOf(el.sfMonth.value);
    if (!month) return;
    var existing = C.snapshotOf(state.data, month);
    if (!existing) return;
    var ok = await askConfirm({
      title: '스냅샷을 삭제할까요?',
      message: C.monthLabelKo(month) + ' 기록을 지우면 그래프와 표에서도 빠져요.',
      okText: '삭제'
    });
    if (!ok) return;
    state.data.snapshots = state.data.snapshots.filter(function (s) { return s.month !== month; });
    state.data.deleted.snapshots[month] = new Date().toISOString();
    state.snapMonth = null;
    commit();
    closeModal(el.snapshotModal);
    toast('스냅샷을 삭제했어요.');
  }

  /* ---------------- 설정 ---------------- */

  function openSettings() {
    el.setFx.value = C.fmtInt(state.data.settings.usdRate);
    el.setAccounts.textContent = state.data.accounts.join(' · ');
    el.setAccountName.value = '';
    el.setVersion.textContent = '나만의 기록 · 주식 탭 v1 · PBKDF2-SHA256 / AES-GCM 256 (금고 열쇠)';
    openModal(el.settingsModal);
  }

  function saveFx() {
    var v = C.toNumber(el.setFx.value);
    if (!(v > 0)) { toast('환율을 1보다 크게 넣어 주세요.'); return; }
    state.data.settings.usdRate = v;
    el.setFx.value = C.fmtInt(v);
    commit();
    toast('기본 환율을 ' + C.fmtInt(v) + '원으로 저장했어요.');
  }

  function addAccount(name) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!name) return '계좌 이름을 넣어 주세요.';
    if (name.length > 20) return '계좌 이름은 20자까지 쓸 수 있어요.';
    if (state.data.accounts.indexOf(name) >= 0) return '이미 있는 계좌예요.';
    state.data.accounts.push(name);
    commit();
    return '';
  }

  function exportData() {
    try {
      var payload = {
        app: '나만의 주식 기록',
        exportedAt: new Date().toISOString(),
        data: state.data
      };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '나만의 주식 기록 ' + C.todayISO() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('JSON 파일을 내려받았어요.');
    } catch (e) {
      toast('내려받지 못했어요.');
    }
  }

  /* ---------------- 이벤트 ---------------- */
  /* ---------------- 이벤트 ---------------- */

  function bindForms() {
    el.btnQuote.addEventListener('click', function () { refreshQuotes(true); });

    el.accountChips.addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      if (b.getAttribute('data-add')) { openAccountModal(); return; }
      var i = Number(b.getAttribute('data-f'));
      var filters = C.accountFilters(state.data.accounts);
      state.account = filters[i] || C.ALL;
      saveUI();
      render();
    });

    el.tabs.addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (!b) return;
      state.view = b.getAttribute('data-view');
      saveUI();
      renderTabs();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    el.legend.addEventListener('click', function (e) {
      var b = e.target.closest('.legend-item');
      if (!b) return;
      var key = b.getAttribute('data-series');
      state.series[key] = !state.series[key];
      saveUI();
      renderChart();
    });

    el.snapTable.addEventListener('click', function (e) {
      var b = e.target.closest('[data-month]');
      if (!b) return;
      openSnapshot(b.getAttribute('data-month'));
    });

    el.tradeList.addEventListener('click', function (e) {
      var b = e.target.closest('[data-trade]');
      if (!b) return;
      openTrade(b.getAttribute('data-trade'));
    });

    el.cashList.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cash]');
      if (!b) return;
      openCash(b.getAttribute('data-cash'));
    });

    el.btnSnapshot.addEventListener('click', function () { openSnapshot(); });

    el.holdings.addEventListener('click', function (e) {
      var b = e.target.closest('[data-sector-sym]');
      if (b) { openSector(b.getAttribute('data-sector-sym')); return; }
      if (e.target.closest('[data-hist-close]')) {
        if (state.histKey) { state.histKey = ''; renderHoldings(); }
        return;
      }
      /* ↗ 네이버 차트 링크는 예전처럼 새 탭으로 열도록 그대로 둡니다. */
      if (e.target.closest('a.holding-chart')) return;
      /* ≡ 내역 버튼이나 종목명·상단 영역을 누르면 그 종목 매매 기록을 펼치거나 접습니다. */
      var hit = e.target.closest('[data-hist-key]');
      if (!hit) return;
      toggleHist(hit.getAttribute('data-hist-key'));
    });
    el.sectorCancel.addEventListener('click', function () { closeModal(el.sectorModal); });
    el.sectorModal.addEventListener('click', function (e) { if (e.target === el.sectorModal) closeModal(el.sectorModal); });
    el.sectorSave.addEventListener('click', saveSector);
    el.btnTrade.addEventListener('click', function () { openTrade(); });
    el.btnCash.addEventListener('click', function () { openCash(); });

    /* 환전 */
    el.btnExchange.addEventListener('click', function () { openExchange(); });
    el.xList.addEventListener('click', function (e) {
      var del = e.target.closest('[data-xdel]');
      if (del) { removeExchange(del.getAttribute('data-xdel')); return; }
      var edit = e.target.closest('[data-xedit]');
      if (edit) { openExchange(edit.getAttribute('data-xedit')); return; }
      var row = e.target.closest('[data-exchange]');
      if (row) openExchange(row.getAttribute('data-exchange'));
    });
    el.xClose.addEventListener('click', function () { closeModal(el.exchangeModal); });
    el.exchangeModal.addEventListener('click', function (e) { if (e.target === el.exchangeModal) closeModal(el.exchangeModal); });
    el.xfAccounts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]');
      if (!b) return;
      form.exchange.account = state.data.accounts[Number(b.getAttribute('data-acc'))];
      el.xfAccounts.innerHTML = chipHTML(state.data.accounts, form.exchange.account, 'acc');
    });
    el.xfDirection.addEventListener('click', function (e) {
      var b = e.target.closest('[data-dir]');
      if (!b) return;
      form.exchange.direction = b.getAttribute('data-dir');
      setSeg(el.xfDirection, 'data-dir', form.exchange.direction);
      updateExchangePreview();
    });
    el.xfKrw.addEventListener('input', function () { recalcExchange('krw'); });
    el.xfUsd.addEventListener('input', function () { recalcExchange('usd'); });
    el.xfRate.addEventListener('input', function () { recalcExchange('rate'); });
    [el.xfUsd, el.xfRate].forEach(function (n) {
      n.addEventListener('focusout', function () {
        var v = C.toNumber(n.value);
        if (v > 0) n.value = C.round(v, 2).toFixed(2);
      });
    });
    el.xfSave.addEventListener('click', saveExchange);
    el.xfDelete.addEventListener('click', function () { if (state.exchangeEditId) removeExchange(state.exchangeEditId); });

    /* 배당 */
    el.btnDividend.addEventListener('click', function () { openDividend(); });
    el.dvList.addEventListener('click', function (e) {
      var row = e.target.closest('[data-dv]');
      if (row) openDividend(row.getAttribute('data-dv'));
    });
    el.dvClose.addEventListener('click', function () { closeModal(el.dividendModal); });
    el.dividendModal.addEventListener('click', function (e) { if (e.target === el.dividendModal) closeModal(el.dividendModal); });
    el.dvfAccounts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]');
      if (!b) return;
      form.dividend.account = state.data.accounts[Number(b.getAttribute('data-acc'))];
      el.dvfAccounts.innerHTML = chipHTML(state.data.accounts, form.dividend.account, 'acc');
    });
    el.dvfCurrency.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cur]');
      if (!b) return;
      var next = b.getAttribute('data-cur');
      if (next === form.dividend.currency) return;
      /* 통화를 바꾸면 금액의 단위가 달라지므로 칸을 비우고 다시 적게 합니다. */
      form.dividend.currency = next;
      setSeg(el.dvfCurrency, 'data-cur', form.dividend.currency);
      el.dvfGross.value = '';
      el.dvfTax.value = '';
      el.dvfNet.value = '';
      el.dvfFxField.hidden = form.dividend.currency !== 'USD';
      if (form.dividend.currency === 'USD' && !C.toNumber(el.dvfFx.value)) {
        el.dvfFx.value = C.fmtRate(state.data.settings.usdRate);
      }
      el.dvfError.hidden = true;
      updateDividendPreview();
    });
    el.dvfGross.addEventListener('input', function () { recalcDividend('gross'); });
    el.dvfTax.addEventListener('input', function () { recalcDividend('tax'); });
    el.dvfNet.addEventListener('input', function () { recalcDividend('net'); });
    el.dvfFx.addEventListener('input', updateDividendPreview);
    [el.dvfGross, el.dvfTax, el.dvfNet, el.dvfFx].forEach(function (n) {
      n.addEventListener('focusout', function () {
        var v = C.toNumber(n.value);
        if (v > 0) n.value = n === el.dvfFx ? C.round(v, 2).toFixed(2) : numText(C.round(v, dvDecimals()), dvDecimals());
      });
    });
    el.dvfSave.addEventListener('click', saveDividend);
    el.dvfDelete.addEventListener('click', function () { if (state.dividendEditId) removeDividend(state.dividendEditId); });

    /* 매매 모달 */
    el.tradeClose.addEventListener('click', function () { closeModal(el.tradeModal); });
    el.tradeModal.addEventListener('click', function (e) { if (e.target === el.tradeModal) closeModal(el.tradeModal); });
    el.tfAccounts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]');
      if (!b) return;
      form.trade.account = state.data.accounts[Number(b.getAttribute('data-acc'))];
      el.tfAccounts.innerHTML = chipHTML(state.data.accounts, form.trade.account, 'acc');
    });
    el.tfSide.addEventListener('click', function (e) {
      var b = e.target.closest('[data-side]');
      if (!b) return;
      form.trade.side = b.getAttribute('data-side');
      setSeg(el.tfSide, 'data-side', form.trade.side);
      updateTradePreview();
    });
    el.tfCurrency.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cur]');
      if (!b) return;
      form.trade.currency = b.getAttribute('data-cur');
      setSeg(el.tfCurrency, 'data-cur', form.trade.currency);
      el.tfFxField.hidden = form.trade.currency !== 'USD';
      if (form.trade.currency === 'USD' && !C.toNumber(el.tfFx.value)) {
        el.tfFx.value = state.data.settings.usdRate;
      }
      updateTradePreview();
    });
    [el.tfPrice, el.tfQty, el.tfFx].forEach(function (n) {
      n.addEventListener('input', updateTradePreview);
    });
    el.tfSave.addEventListener('click', saveTrade);
    el.tfDelete.addEventListener('click', deleteTrade);

    /* 입출금 모달 */
    el.cashClose.addEventListener('click', function () { closeModal(el.cashModal); });
    el.cashModal.addEventListener('click', function (e) { if (e.target === el.cashModal) closeModal(el.cashModal); });
    el.cfAccounts.addEventListener('click', function (e) {
      var b = e.target.closest('[data-acc]');
      if (!b) return;
      form.cash.account = state.data.accounts[Number(b.getAttribute('data-acc'))];
      el.cfAccounts.innerHTML = chipHTML(state.data.accounts, form.cash.account, 'acc');
    });
    el.cfType.addEventListener('click', function (e) {
      var b = e.target.closest('[data-type]');
      if (!b) return;
      form.cash.type = b.getAttribute('data-type');
      setSeg(el.cfType, 'data-type', form.cash.type);
    });
    el.cfSave.addEventListener('click', saveCash);
    el.cfDelete.addEventListener('click', deleteCash);

    /* 실현손익 */
    el.pnlTable.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pnl]');
      if (!b) return;
      openPnl(b.getAttribute('data-pnl'));
    });
    el.pnlTable.addEventListener('toggle', function (e) {
      var d = e.target;
      if (!d || d.tagName !== 'DETAILS' || !d.hasAttribute('data-y')) return;
      state.pnlOpen[d.getAttribute('data-y')] = d.open;
    }, true);
    el.pnlBars.addEventListener('click', function (e) {
      var g = e.target.closest('.pnl-bar');
      if (!g) return;
      openPnl(null, g.getAttribute('data-month'));
    });
    el.pnlCards.addEventListener('click', function (e) {
      var b = e.target.closest('[data-year]');
      if (!b) return;
      openPnlYear(b.getAttribute('data-year'));
    });
    el.btnPnl.addEventListener('click', function () { openPnl(); });
    el.pnlClose.addEventListener('click', function () { closeModal(el.pnlModal); });
    el.pnlModal.addEventListener('click', function (e) { if (e.target === el.pnlModal) closeModal(el.pnlModal); });
    el.pfUsd.addEventListener('input', updatePnlPreview);
    el.pfKrw.addEventListener('input', updatePnlPreview);
    el.pfSave.addEventListener('click', savePnl);
    el.pfDelete.addEventListener('click', deletePnl);
    el.pytCancel.addEventListener('click', function () { closeModal(el.pnlYearModal); });
    el.pnlYearModal.addEventListener('click', function (e) { if (e.target === el.pnlYearModal) closeModal(el.pnlYearModal); });
    el.pytSave.addEventListener('click', savePnlYear);

    /* 스냅샷 모달 */
    el.snapClose.addEventListener('click', function () { closeModal(el.snapshotModal); });
    el.snapshotModal.addEventListener('click', function (e) { if (e.target === el.snapshotModal) closeModal(el.snapshotModal); });
    el.sfMode.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]');
      if (!b) return;
      switchSnapMode(b.getAttribute('data-mode'));
    });
    el.sfAccounts.addEventListener('input', updateSnapSum);
    el.sfTotalValue.addEventListener('input', updateSnapSum);
    el.sfTotalCash.addEventListener('input', updateSnapSum);
    el.sfMonth.addEventListener('change', function () {
      var m = C.monthOf(el.sfMonth.value);
      if (!m) return;
      var existing = C.snapshotOf(state.data, m);
      state.snapMonth = existing ? existing.month : null;
      el.snapTitle.textContent = existing ? '스냅샷 수정' : '월별 자본 스냅샷';
      el.sfDelete.hidden = !existing;
      el.sfError.hidden = true;
      if (existing) {
        form.snap.mode = existing.mode;
        setSeg(el.sfMode, 'data-mode', form.snap.mode);
        el.sfAccounts.hidden = form.snap.mode !== 'accounts';
        el.sfTotal.hidden = form.snap.mode !== 'total';
        el.sfTotalValue.value = existing.mode === 'total' ? C.fmtInt(existing.total) : '';
        el.sfTotalCash.value = existing.mode === 'total' && existing.cash ? C.fmtInt(existing.cash) : '';
        el.sfMemo.value = existing.memo;
        renderSnapAccounts(existing);
        updateSnapSum();
        el.sfHint.textContent = '이 달 기록을 고치면 그래프와 표도 함께 바뀌어요.';
      } else {
        el.sfMemo.value = '';
        el.sfTotalValue.value = '';
        el.sfTotalCash.value = '';
        renderSnapAccounts(null);
        updateSnapSum();
        el.sfHint.textContent = '그 달 말일 기준으로 적어 주세요.';
      }
    });
    el.sfSave.addEventListener('click', saveSnapshot);
    el.sfDelete.addEventListener('click', deleteSnapshot);

    /* 설정 */
    el.btnSettings.addEventListener('click', openSettings);
    el.settingsClose.addEventListener('click', function () { closeModal(el.settingsModal); });
    el.settingsDone.addEventListener('click', function () { closeModal(el.settingsModal); });
    el.settingsModal.addEventListener('click', function (e) { if (e.target === el.settingsModal) closeModal(el.settingsModal); });
    el.setFxSave.addEventListener('click', saveFx);
    el.setAccountAdd.addEventListener('click', function () {
      var err = addAccount(el.setAccountName.value);
      if (err) { toast(err); return; }
      el.setAccountName.value = '';
      el.setAccounts.textContent = state.data.accounts.join(' · ');
      toast('계좌를 추가했어요.');
    });
    el.setExport.addEventListener('click', exportData);

    /* 계좌 추가 */
    el.accountCancel.addEventListener('click', function () { closeModal(el.accountModal); });
    el.accountModal.addEventListener('click', function (e) { if (e.target === el.accountModal) closeModal(el.accountModal); });
    el.accountSave.addEventListener('click', function () {
      var err = addAccount(el.accountName.value);
      if (err) { el.accountError.textContent = err; el.accountError.hidden = false; return; }
      closeModal(el.accountModal);
      toast('계좌를 추가했어요.');
    });
    el.accountName.addEventListener('input', function () { el.accountError.hidden = true; });

    /* 확인 */
    el.confirmCancel.addEventListener('click', function () { settleConfirm(false); });
    el.confirmOk.addEventListener('click', function () { settleConfirm(true); });
    el.confirmModal.addEventListener('click', function (e) { if (e.target === el.confirmModal) settleConfirm(false); });

    /* 숫자 입력: 포커스 때 쉼표를 떼고, 벗어날 때 정수는 쉼표를 붙입니다. */
    document.addEventListener('focusin', function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('num')) {
        var v = t.value.replace(/,/g, '');
        if (t.value !== v) t.value = v;
      }
    });
    document.addEventListener('focusout', function (e) {
      var t = e.target;
      if (t && t.classList && t.classList.contains('num') && t.getAttribute('data-int') === '1') {
        var n = C.toNumber(t.value);
        t.value = n ? C.fmtInt(n) : '';
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && openStack.length) {
        e.preventDefault();
        if (openStack[openStack.length - 1] === el.confirmModal) settleConfirm(false);
        else closeTop();
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (state.unlocked && state.dirty) saveNow();
        return;
      }
      if (state.unlocked && !state.dirty) syncPull('visible');
    });

    root.addEventListener('online', function () {
      if (state.unlocked) syncPull('online');
    });

  }

  function openAccountModal() {
    el.accountName.value = '';
    el.accountError.hidden = true;
    openModal(el.accountModal, '#account-name');
  }

  /* ---------------- 시작 ---------------- */

  function cacheEls() {
    var map = {
      app: 'app', summary: 'summary', status: 'status', btnSettings: 'btn-settings', accountChips: 'account-chips', tabs: 'tabs',
      viewAssets: 'view-assets', viewTrades: 'view-trades', viewCash: 'view-cash', viewExchange: 'view-exchange', viewPnl: 'view-pnl',
      viewDividend: 'view-dividend',
      heroCard: 'hero-card', heroAsOf: 'hero-asof', heroTotal: 'hero-total', heroDeposit: 'hero-deposit',
      heroPl: 'hero-pl', heroPct: 'hero-pct', heroNote: 'hero-note',
      legend: 'legend', chartWrap: 'chart-wrap', chart: 'chart', chartTip: 'chart-tip', chartEmpty: 'chart-empty',
      snapSub: 'snap-sub', btnSnapshot: 'btn-snapshot', snapTable: 'snap-table',
      holdCount: 'hold-count', holdCost: 'hold-cost', holdSub: 'hold-sub',
      holdEvalStat: 'hold-eval-stat', holdPlStat: 'hold-pl-stat', holdEval: 'hold-eval', holdPl: 'hold-pl',
      holdings: 'holdings',
      quoteBar: 'quote-bar', quoteState: 'quote-state', quoteDetail: 'quote-detail',
      btnQuote: 'btn-quote', quoteBtnText: 'quote-btn-text',
      sectorSub: 'sector-sub', sectorChart: 'sector-chart',
      ma5Card: 'ma5-card', ma5Sub: 'ma5-sub', ma5Sum: 'ma5-sum', ma5List: 'ma5-list',
      ma5Filter: 'ma5-filter', ma5Hint: 'ma5-fhint',
      sectorModal: 'sector-modal', sectorNote: 'sector-note', sectorSelect: 'sector-select',
      sectorError: 'sector-error', sectorCancel: 'sector-cancel', sectorSave: 'sector-save',
      tradeSub: 'trade-sub', btnTrade: 'btn-trade', tradeList: 'trade-list',
      cashMonth: 'cash-month', cashTotal: 'cash-total', btnCash: 'btn-cash',
      cashBars: 'cash-bars', cashSub: 'cash-sub', cashList: 'cash-list',
      xNetUsd: 'x-net-usd', xAsOf: 'x-asof', xNetKrw: 'x-net-krw', xAvgRate: 'x-avg-rate',
      xNote: 'x-note', xSub: 'x-sub', xList: 'x-list', btnExchange: 'btn-exchange',
      dvTotal: 'dv-total', dvUsd: 'dv-usd', dvAsOf: 'dv-asof', dvYear: 'dv-year', dvYearLabel: 'dv-year-label',
      dvYearSub: 'dv-year-sub', dvMonth: 'dv-month', dvMonthSub: 'dv-month-sub', dvNote: 'dv-note',
      dvSub: 'dv-sub', dvList: 'dv-list', dvBars: 'dv-bars', btnDividend: 'btn-dividend',
      dividendModal: 'dividend-modal', dvTitle: 'dv-title', dvLive: 'dv-live', dvClose: 'dv-close',
      dvForm: 'dv-form', dvfAccounts: 'dvf-accounts', dvfCurrency: 'dvf-currency', dvfDate: 'dvf-date',
      dvfName: 'dvf-name', dvfSymbol: 'dvf-symbol', dvfGross: 'dvf-gross', dvfTax: 'dvf-tax',
      dvfNet: 'dvf-net', dvfFx: 'dvf-fx', dvfFxField: 'dvf-fx-field', dvfPreview: 'dvf-preview',
      dvfMemo: 'dvf-memo', dvfError: 'dvf-error', dvfDelete: 'dvf-delete', dvfSave: 'dvf-save',
      exchangeModal: 'exchange-modal', xTitle: 'x-title', xLive: 'x-live', xClose: 'x-close',
      xfAccounts: 'xf-accounts', xfDirection: 'xf-direction', xfDate: 'xf-date',
      xfKrw: 'xf-krw', xfUsd: 'xf-usd', xfRate: 'xf-rate', xfPreview: 'xf-preview',
      xfMemo: 'xf-memo', xfError: 'xf-error', xfDelete: 'xf-delete', xfSave: 'xf-save',
      pnlTotal: 'pnl-total', pnlAsOf: 'pnl-asof', pnlYearLabel: 'pnl-year-label', pnlYearNet: 'pnl-year-net',
      pnlTaxSum: 'pnl-tax-sum', pnlNote: 'pnl-note', pnlCards: 'pnl-cards', pnlBars: 'pnl-bars',
      pnlSub: 'pnl-sub', pnlTable: 'pnl-table', btnPnl: 'btn-pnl',
      pnlModal: 'pnl-modal', pnlTitle: 'pnl-title', pnlLive: 'pnl-live', pnlClose: 'pnl-close', pnlForm: 'pnl-form',
      pfMonth: 'pf-month', pfUsd: 'pf-usd', pfKrw: 'pf-krw', pfTax: 'pf-tax', pfMemo: 'pf-memo',
      pfPreview: 'pf-preview', pfError: 'pf-error', pfDelete: 'pf-delete', pfSave: 'pf-save',
      pnlYearModal: 'pnl-year-modal', pytTitle: 'pyt-title', pytUsd: 'pyt-usd', pytKrw: 'pyt-krw',
      pytError: 'pyt-error', pytCancel: 'pyt-cancel', pytSave: 'pyt-save',
      tradeModal: 'trade-modal', tradeTitle: 'trade-title', tradeClose: 'trade-close', tradeForm: 'trade-form',
      tfAccounts: 'tf-accounts', tfSide: 'tf-side', tfCurrency: 'tf-currency', tfDate: 'tf-date',
      tfFxField: 'tf-fx-field', tfFx: 'tf-fx', tfName: 'tf-name', tfSymbol: 'tf-symbol',
      tfPrice: 'tf-price', tfQty: 'tf-qty', tfPreview: 'tf-preview', tfMemo: 'tf-memo',
      tfError: 'tf-error', tfDelete: 'tf-delete', tfSave: 'tf-save',
      cashModal: 'cash-modal', cashTitle: 'cash-title', cashClose: 'cash-close', cashForm: 'cash-form',
      cfAccounts: 'cf-accounts', cfType: 'cf-type', cfDate: 'cf-date', cfAmount: 'cf-amount',
      cfMemo: 'cf-memo', cfError: 'cf-error', cfDelete: 'cf-delete', cfSave: 'cf-save',
      snapshotModal: 'snapshot-modal', snapTitle: 'snap-title', snapClose: 'snap-close', snapForm: 'snap-form',
      sfMonth: 'sf-month', sfMode: 'sf-mode', sfAccounts: 'sf-accounts', sfTotal: 'sf-total', sfLive: 'sf-live', chartNote: 'chart-note',
      sfTotalValue: 'sf-total-value', sfTotalCash: 'sf-total-cash', sfSumValue: 'sf-sum-value',
      sfSumCash: 'sf-sum-cash', sfSumTotal: 'sf-sum-total', sfMemo: 'sf-memo',
      sfError: 'sf-error', sfHint: 'sf-hint', sfDelete: 'sf-delete', sfSave: 'sf-save',
      settingsModal: 'settings-modal', settingsClose: 'settings-close', setFx: 'set-fx', setFxSave: 'set-fx-save',
      setAccounts: 'set-accounts', setAccountName: 'set-account-name', setAccountAdd: 'set-account-add',
      setExport: 'set-export', setVersion: 'set-version', settingsDone: 'settings-done',
      accountModal: 'account-modal', accountTitle: 'account-title', accountName: 'account-name',
      accountError: 'account-error', accountCancel: 'account-cancel', accountSave: 'account-save',
      confirmModal: 'confirm-modal', confirmTitle: 'confirm-title', confirmMessage: 'confirm-message',
      confirmCancel: 'confirm-cancel', confirmOk: 'confirm-ok', toast: 'toast'
    };
    Object.keys(map).forEach(function (k) { el[k] = $(map[k]); });
    var missing = Object.keys(map).filter(function (k) { return !el[k]; });
    if (missing.length && root.console) console.warn('missing elements:', missing.join(', '));
  }

  /* ---------------- 시작 ---------------- */

  function cacheAndBind() {
    cacheEls();
    state.quotes = Q.read();
    state.maBuffer = readMa5Buf();
    bindForms();
    bindMa5Filter();
    bindMa5Toggle();
    registerSync();
  }

  /* app.js 가 금고를 연 뒤 부릅니다. */
  function init(hooks) {
    hooks = hooks || {};
    if (hooks.setSummary) state.hooks = hooks;
    if (state.started) { notifySummary(); return; }
    state.started = true;
    cacheAndBind();
    loadAll().catch(function () { /* noop */ });
  }

  function show() {
    if (!state.started) init();
    state.shown = true;
    if (!state.loaded) return;
    render();
  }

  function hide() {
    state.shown = false;
    openStack.slice().forEach(function (node) { closeModal(node); });
  }

  /* 금고를 다시 잠글 때: 화면에 남은 기록을 지웁니다. */
  function lock() {
    openStack.slice().forEach(function (node) { closeModal(node); });
    state.data = null;
    state.sha = null;
    state.loaded = false;
    state.started = false;
    state.unlocked = false;
    state.dirty = false;
    state.status = '';
    state.ma5Open = '';
    state.histKey = '';
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
    ['accountChips', 'holdings', 'tradeList', 'cashList', 'xList', 'dvList', 'pnlTable', 'snapTable',
      'sectorChart', 'legend', 'pnlCards', 'pnlBars', 'dvBars', 'cashBars', 'chart', 'ma5Sum', 'ma5List'].forEach(function (k) {
      if (el[k]) el[k].innerHTML = '';
    });
    if (el.summary) el.summary.textContent = '—';
    if (el.status) el.status.textContent = '';
  }

  root.ShelfStocks = {
    init: init,
    show: show,
    hide: hide,
    lock: lock,
    registerSync: registerSync,
    reload: function () { state.loaded = false; return loadAll(); },
    isReady: function () { return !!state.loaded; },
    getData: function () { return state.data; },
    naverChartUrl: naverChartUrl
  };

})(typeof globalThis !== 'undefined' ? globalThis : this);
