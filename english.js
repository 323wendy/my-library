/* ============================================================
   나만의 기록 — 🔤 영어 탭 (my-english 통합)

   · 달력에서 그날 학습을 열어 뼈대 확장 · 소리튜닝 문장을 직접 써 봅니다.
   · 강의·문항 데이터는 평문 english-days.json,
     내 답안·완료·스티커·복습 체크는 금고 비밀번호로 암호화한
     english-answers.enc.json 에 저장합니다(공개 저장소여도 내용은 안 보임).
   ============================================================ */
(function (root) {
  'use strict';

  var C = root.Shelf;
  var FILE = 'english-answers.enc.json';
  var DAYS_FILE = 'english-days.json';
  var UI_KEY = 'my-library:english:ui';
  var LS_DOC = 'english';
  var LS_DRAFTS = 'english-drafts';
  var PUSH_DELAY = 1200;

  var hooks = {};


  /* 완료한 날에 붙일 수 있는 스티커 */
  var STICKERS = ['\u2b50', '\ud83d\udc23', '\ud83c\udf38', '\ud83d\udd25', '\ud83c\udf40', '\ud83c\udf89', '\ud83d\udc9c', '\u2600\ufe0f'];
  var DEFAULT_STICKER = STICKERS[0];

  var state = {
    days: [],
    currentId: '',
    doc: { app: '나만의 기록', kind: 'english', version: 1, updatedAt: '', answers: {}, done: {}, stickers: {}, reviewMarks: {} },
    reveal: {},          /* 세션 동안만: 어떤 문항의 정답을 펼쳤는지 */
    hints: {},           /* 세션 동안만: 어떤 문항의 영어 힌트를 펼쳤는지 */
    testAnswers: {},     /* 세션 동안만: 체크 문장 테스트에 쓴 임시 답안 (저장 안 함) */
    testReveal: {},      /* 세션 동안만: 테스트 화면에서 정답을 펼쳤는지 */
    testHints: {},       /* 세션 동안만: 테스트 화면에서 힌트를 펼쳤는지 */
    testOrder: null,     /* 테스트 화면 문항 순서 (섞기 결과) */
    reviewDrafts: {},    /* 복습 칸에 쓴 초안 — 답안과 섞이지 않게 따로 암호화해 이 기기에 */
    reviewHints: {},     /* 세션 동안만: 복습 카드에서 힌트를 펼쳤는지 */
    reviewReveal: {},    /* 세션 동안만: 복습 카드에서 정답을 펼쳤는지 */
    patternOpen: false,  /* STEP 1 확장 설명(2~4단계)을 펼쳐 두었는지 */
    view: 'calendar',    /* 'calendar' | 'day' | 'test' */
    calYear: 0,
    calMonth: 0,
    lastSticker: DEFAULT_STICKER,
    stickerTarget: '',
    sha: null,           /* 저장소 english-answers.enc.json 의 sha */
    saveTimer: 0,
    pushTimer: 0,
    pushing: false,
    pushAgain: false,
    loaded: false,
    started: false,
    shown: false,
    bound: false,
    status: '이 기기에만 저장돼요',
    stamp: '',
    summaryText: ''
  };


  /* ---------- 작은 도우미 ---------- */
  function $(id) { return document.getElementById('en-' + id); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  /* `백틱`을 <code>로, 줄바꿈은 그대로 */
  function rich(text) {
    var frag = document.createDocumentFragment();
    var parts = String(text == null ? '' : text).split('`');
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      if (i % 2 === 1) {
        frag.appendChild(el('code', '', parts[i]));
      } else {
        frag.appendChild(document.createTextNode(parts[i]));
      }
    }
    return frag;
  }

  function nowISO() { return new Date().toISOString(); }

  function fmtDate(iso) {
    if (!iso) return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return '';
    return Number(m[2]) + '/' + Number(m[3]);
  }

  function normalizeSentence(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[’‘`´]/g, "'")
      .replace(/[.!?,;:"“”()\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function toast(msg) {
    if (typeof hooks.toast === 'function') { try { hooks.toast(msg); } catch (e) { /* noop */ } }
  }

  /* ---------- 저장 ---------- */
  function normalizeDoc(d) {
    var out = {
      app: '나만의 기록',
      kind: 'english',
      version: 1,
      updatedAt: (d && d.updatedAt) || '',
      answers: {},
      done: {},
      stickers: {},
      reviewMarks: {}
    };
    var srcA = (d && d.answers) || {};
    Object.keys(srcA).forEach(function (k) {
      var v = srcA[k];
      if (v && typeof v === 'object' && typeof v.text === 'string') {
        out.answers[k] = { text: v.text, updatedAt: v.updatedAt || '' };
      } else if (typeof v === 'string') {
        out.answers[k] = { text: v, updatedAt: '' };
      }
    });
    var srcD = (d && d.done) || {};
    Object.keys(srcD).forEach(function (k) {
      var v = srcD[k];
      if (v && typeof v === 'object') {
        out.done[k] = { done: !!v.done, updatedAt: v.updatedAt || '' };
      } else {
        out.done[k] = { done: !!v, updatedAt: '' };
      }
    });
    var srcS = (d && d.stickers) || {};
    Object.keys(srcS).forEach(function (k) {
      var v = srcS[k];
      if (v && typeof v === 'object' && typeof v.sticker === 'string') {
        out.stickers[k] = { sticker: v.sticker, updatedAt: v.updatedAt || '' };
      } else if (typeof v === 'string') {
        out.stickers[k] = { sticker: v, updatedAt: '' };
      }
    });
    var srcM = (d && (d.reviewMarks || d.bookmarks)) || {};
    Object.keys(srcM).forEach(function (k) {
      var v = srcM[k];
      if (v && typeof v === 'object') {
        out.reviewMarks[k] = { marked: !!v.marked, updatedAt: v.updatedAt || '' };
      } else if (typeof v === 'boolean') {
        out.reviewMarks[k] = { marked: v, updatedAt: '' };
      }
    });
    return out;
  }

  /* ---------- 저장 (이 기기: 금고 열쇠로 암호화) ---------- */
  function vault() { return root.ShelfVault; }

  function unlocked() {
    var v = vault();
    return !!(v && v.isUnlocked());
  }

  function loadLocal() {
    var v = vault();
    if (!v || !v.isUnlocked()) return Promise.resolve(normalizeDoc(null));
    return v.localGet(LS_DOC).then(function (d) {
      return normalizeDoc(d && (d.doc || d));
    }, function () { return normalizeDoc(null); });
  }

  function saveLocal() {
    state.doc.updatedAt = nowISO();
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () {
      state.saveTimer = 0;
      var v = vault();
      if (!v || !v.isUnlocked()) return;
      v.localSet(LS_DOC, { doc: state.doc, savedAt: nowISO() }).then(function (ok) {
        if (!ok) setStatus('이 브라우저에는 저장하지 못했어요');
      });
    }, 220);
  }

  function setStatus(text, stamp) {
    state.status = text;
    if (stamp !== undefined) state.stamp = stamp;
    renderStatus();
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

  function renderStatus() {
    var node = $('status');
    if (!node) return;
    var bits = [state.status];
    if (state.stamp) bits.push(state.stamp);
    node.textContent = bits.filter(Boolean).join(' · ');
  }

  function loadUI() {

    try {
      var d = JSON.parse(localStorage.getItem(UI_KEY) || 'null') || {};
      if (typeof d.day === 'string') state.currentId = d.day;
      if (typeof d.patternOpen === 'boolean') state.patternOpen = d.patternOpen;
      if (typeof d.lastSticker === 'string' && d.lastSticker) state.lastSticker = d.lastSticker;
    } catch (e) { /* noop */ }
  }

  function saveUI() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({
        day: state.currentId,
        patternOpen: !!state.patternOpen,
        lastSticker: state.lastSticker
      }));
    } catch (e) { /* noop */ }
  }

  /* ---------- 어제 복습 초안 (답안과 분리된 로컬 저장) ---------- */
  /* ---------- 복습 초안 (답안과 분리 · 암호화해 이 기기에만) ---------- */
  function loadReviewDrafts() {
    var v = vault();
    if (!v || !v.isUnlocked()) { state.reviewDrafts = {}; return Promise.resolve(); }
    return v.localGet(LS_DRAFTS).then(function (d) {
      state.reviewDrafts = (d && d.drafts && typeof d.drafts === 'object') ? d.drafts : {};
    }, function () { state.reviewDrafts = {}; });
  }

  var reviewDraftTimer = 0;
  function saveReviewDrafts(now) {
    clearTimeout(reviewDraftTimer);
    function write() {
      var v = vault();
      if (!v || !v.isUnlocked()) return;
      v.localSet(LS_DRAFTS, { drafts: state.reviewDrafts, savedAt: nowISO() });
    }
    if (now) write();
    else reviewDraftTimer = setTimeout(write, 400);
  }

  function draftKey(
dayId, qid) { return 'review_' + dayId + '_' + qid; }

  function getDraft(dayId, qid) {
    var v = state.reviewDrafts[draftKey(dayId, qid)];
    return typeof v === 'string' ? v : '';
  }

  function setDraft(dayId, qid, text) {
    var k = draftKey(dayId, qid);
    if (text && text.trim()) state.reviewDrafts[k] = text;
    else delete state.reviewDrafts[k];
  }

  function getAnswer(key) {
    var rec = state.doc.answers[key];
    return rec && typeof rec.text === 'string' ? rec.text : '';
  }

  function setAnswer(key, text) {
    var prev = state.doc.answers[key];
    if ((prev && prev.text) === text && prev) return false;
    if (!text) {
      delete state.doc.answers[key];
    } else {
      state.doc.answers[key] = { text: text, updatedAt: nowISO() };
    }
    return true;
  }

  function isDone(dayId) {
    var rec = state.doc.done[dayId];
    return !!(rec && rec.done);
  }

  function setDone(dayId, done) {
    state.doc.done[dayId] = { done: !!done, updatedAt: nowISO() };
  }

  function getSticker(dayId) {
    var rec = state.doc.stickers[dayId];
    return rec && rec.sticker ? rec.sticker : '';
  }

  function setSticker(dayId, sticker) {
    if (!sticker) {
      delete state.doc.stickers[dayId];
    } else {
      state.doc.stickers[dayId] = { sticker: sticker, updatedAt: nowISO() };
      state.lastSticker = sticker;
      saveUI();
    }
    saveLocal();
    scheduleSync();
  }

  /* ---------- 복습 체크 (체크 문장 테스트에 모을 문항) ---------- */
  function isMarked(qid) {
    var rec = state.doc.reviewMarks[qid];
    return !!(rec && rec.marked);
  }

  function setMark(qid, marked) {
    /* 해제도 기록으로 남겨요. 그래야 다른 기기와 합칠 때도 해제가 이겨요. */
    state.doc.reviewMarks[qid] = { marked: !!marked, updatedAt: nowISO() };
    saveLocal();
    scheduleSync();
  }

  /* 모든 Day의 체크한 문항을 { day, q } 목록으로 */
  function markedItems() {
    var out = [];
    state.days.forEach(function (day) {
      (day.exercises || []).forEach(function (q) {
        if (isMarked(q.id)) out.push({ day: day, q: q });
      });
      (day.writing || []).forEach(function (q) {
        if (isMarked(q.id)) out.push({ day: day, q: q });
      });
    });
    return out;
  }

  /* 한 Day에서 별표(★)한 문항만 [ { q, kind } ] 로 */
  function markedOf(day) {
    var out = [];
    if (!day) return out;
    (day.exercises || []).forEach(function (q) {
      if (isMarked(q.id)) out.push({ q: q, kind: 'exercise' });
    });
    (day.writing || []).forEach(function (q) {
      if (isMarked(q.id)) out.push({ q: q, kind: 'writing' });
    });
    return out;
  }

  function refreshMarkCounts() {
    var n = markedItems().length;
    var btn = $('cal-review-test');
    var label = $('cal-review-test-label');
    if (label) label.textContent = '★ 체크 문장 테스트 (' + n + '개)';
    if (btn) btn.setAttribute('data-empty', n ? 'false' : 'true');
  }

  /* ---------- 두 기록 합치기 (문항별로 나중에 고친 답) ---------- */
  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    var ta = Date.parse(a.updatedAt || '') || 0;
    var tb = Date.parse(b.updatedAt || '') || 0;
    if (ta === tb) return a;
    return ta > tb ? a : b;
  }

  function mergeDocs(localDoc, remoteDoc) {
    var merged = normalizeDoc(localDoc);
    var remote = normalizeDoc(remoteDoc);
    Object.keys(remote.answers).forEach(function (k) {
      merged.answers[k] = newer(merged.answers[k], remote.answers[k]);
    });
    Object.keys(remote.done).forEach(function (k) {
      merged.done[k] = newer(merged.done[k], remote.done[k]);
    });
    Object.keys(remote.stickers).forEach(function (k) {
      merged.stickers[k] = newer(merged.stickers[k], remote.stickers[k]);
    });
    Object.keys(remote.reviewMarks).forEach(function (k) {
      merged.reviewMarks[k] = newer(merged.reviewMarks[k], remote.reviewMarks[k]);
    });
    var tl = Date.parse(localDoc && localDoc.updatedAt || '') || 0;
    var tr = Date.parse(remote.updatedAt || '') || 0;
    merged.updatedAt = tr > tl ? remote.updatedAt : merged.updatedAt;
    return merged;
  }

  function sameDocs(a, b) {
    return JSON.stringify(normalizeDoc(a)) === JSON.stringify(normalizeDoc(b));
  }

  /* ---------- Day 데이터 ---------- */
  function currentDay() {
    for (var i = 0; i < state.days.length; i++) {
      if (state.days[i].id === state.currentId) return state.days[i];
    }
    return state.days[state.days.length - 1] || null;
  }

  function dayTotals(day) {
    if (!day) return { total: 0, filled: 0 };
    var total = (day.exercises || []).length + (day.writing || []).length;
    var filled = 0;
    (day.exercises || []).forEach(function (q) {
      if (getAnswer(q.id).trim()) filled++;
    });
    (day.writing || []).forEach(function (q) {
      if (getAnswer(q.id).trim()) filled++;
    });
    return { total: total, filled: filled };
  }

  /* ---------- Day 탭 ---------- */
  function renderDayStrip() {
    var strip = $('day-strip');
    strip.textContent = '';
    state.days.forEach(function (day) {
      var b = el('button', 'day-chip');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', day.id === state.currentId ? 'true' : 'false');
      b.dataset.day = day.id;

      var head = el('b');
      head.appendChild(document.createTextNode('Day ' + day.day));
      var check = el('span', 'chip-check', '✓');
      check.setAttribute('aria-hidden', 'true');
      head.appendChild(check);
      b.appendChild(head);
      b.appendChild(el('small', '', day.unit + ' · ' + fmtDate(day.date)));

      if (isDone(day.id)) b.classList.add('done');
      if (!dayTotals(day).filled) b.classList.add('empty');

      b.addEventListener('click', function () {
        if (state.currentId === day.id) return;
        state.currentId = day.id;
        saveUI();
        renderDayStrip();
        renderDay();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });

      strip.appendChild(b);
    });
  }

  /* ---------- 달력 ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }
  function parseYmd(s) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }
  function dayByDate(str) {
    var t = parseYmd(str);
    if (!t) return null;
    for (var i = 0; i < state.days.length; i++) {
      var d = parseYmd(state.days[i].date);
      if (d && d.getTime() === t.getTime()) return state.days[i];
    }
    return null;
  }

  function renderCalendar() {
    var y = state.calYear;
    var m = state.calMonth;
    var grid = $('cal-grid');
    var first = new Date(y, m, 1);
    var startCol = (first.getDay() + 6) % 7;   /* 월요일 = 0 */
    var lastDate = new Date(y, m + 1, 0).getDate();
    var todayStr = ymd(new Date());
    var total = 0;
    var doneCount = 0;

    $('cal-title').textContent = y + '년 ' + (m + 1) + '월';
    grid.textContent = '';

    function blankCell() {
      var b = el('div', 'cal-cell blank');
      b.setAttribute('aria-hidden', 'true');
      return b;
    }

    for (var i = 0; i < startCol; i++) grid.appendChild(blankCell());

    for (var d = 1; d <= lastDate; d++) {
      var date = new Date(y, m, d);
      var key = ymd(date);
      var wd = date.getDay();
      var day = dayByDate(key);
      var done = !!(day && isDone(day.id));

      var cell = el('div', 'cal-cell' + (wd === 0 || wd === 6 ? ' weekend' : ''));
      if (key === todayStr) cell.classList.add('today');
      if (day) cell.classList.add('has-day');
      if (done) cell.classList.add('done');
      if (day) total++;
      if (done) doneCount++;

      var btn = el('button', 'cal-day');
      btn.type = 'button';
      btn.setAttribute('aria-label', (m + 1) + '월 ' + d + '일' + (day ? ' · Day ' + day.day + ' 열기' : ' · 올라온 학습 없음'));
      btn.appendChild(el('span', 'cal-num', String(d)));
      if (day) {
        btn.appendChild(el('span', 'cal-tag', 'Day ' + day.day));
        var t = dayTotals(day);
        if (t.filled) btn.appendChild(el('span', 'cal-prog', t.filled + '/' + t.total));
      }
      btn.addEventListener('click', (function (dayRef) {
        return function () {
          if (dayRef) openDay(dayRef.id);
          else toast('이 날은 올라온 학습이 없어요.');
        };
      })(day));
      cell.appendChild(btn);

      if (done) {
        var sticker = getSticker(day.id);
        var sb = el('button', 'cal-sticker' + (sticker ? '' : ' empty'), sticker || '+');
        sb.type = 'button';
        sb.setAttribute('aria-label', sticker ? ('Day ' + day.day + ' 스티커 바꾸기') : ('Day ' + day.day + ' 스티커 붙이기'));
        sb.addEventListener('click', (function (dayRef) {
          return function (ev) { ev.stopPropagation(); openSticker(dayRef.id); };
        })(day));
        cell.appendChild(sb);
      }

      grid.appendChild(cell);
    }

    var tail = (7 - ((startCol + lastDate) % 7)) % 7;
    for (var j = 0; j < tail; j++) grid.appendChild(blankCell());

    $('cal-stats').textContent = total
      ? (m + 1) + '월 학습 ' + total + '일 · 완료 ' + doneCount + '일'
      : (m + 1) + '월에는 올라온 학습이 없어요';
    $('day-summary').textContent = '달력에서 날짜를 눌러 그날 학습을 열어요';

    /* 오늘 날짜에 학습이 있으면 바로 열기 버튼 */
    var todayDay = dayByDate(todayStr);
    var quick = $('cal-open-today');
    if (quick) {
      quick.hidden = !todayDay;
      if (todayDay) {
        $('cal-open-today-label').textContent = '오늘 학습 열기 · Day ' + todayDay.day;
      }
    }

    refreshMarkCounts();
  }

  function showCalendar() {
    state.view = 'calendar';
    $('day-view').hidden = true;
    $('test-view').hidden = true;
    $('cal-view').hidden = false;
    document.body.classList.remove('view-day');
    renderCalendar();
    window.scrollTo(0, 0);
  }

  function openDay(id) {
    var day = null;
    for (var i = 0; i < state.days.length; i++) {
      if (state.days[i].id === id) day = state.days[i];
    }
    if (!day) return;
    state.currentId = day.id;
    saveUI();
    state.view = 'day';
    $('cal-view').hidden = true;
    $('test-view').hidden = true;
    $('day-view').hidden = false;
    document.body.classList.add('view-day');
    renderDayStrip();
    renderDay();
    window.scrollTo(0, 0);
  }

  /* ---------- 스티커 ---------- */
  function currentSticker() {
    var day = currentDay();
    return day ? getSticker(day.id) : '';
  }

  function renderStickerUI() {
    var day = currentDay();
    var btn = $('sticker-open');
    if (!btn) return;
    if (!day || !isDone(day.id)) {
      btn.hidden = true;
      return;
    }
    var s = getSticker(day.id);
    $('sticker-preview').textContent = s || DEFAULT_STICKER;
    $('sticker-open-label').textContent = s ? '스티커 바꾸기' : '스티커 붙이기';
    btn.hidden = false;
  }

  function openSticker(dayId) {
    var target = dayId || (currentDay() ? currentDay().id : '');
    if (!target) return;
    state.stickerTarget = target;

    var grid = $('sticker-grid');
    grid.textContent = '';
    var cur = getSticker(target);
    STICKERS.forEach(function (s) {
      var b = el('button', 'sticker-choice' + (cur === s ? ' on' : ''), s);
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', cur === s ? 'true' : 'false');
      b.setAttribute('aria-label', '스티커 ' + s);
      b.addEventListener('click', function () {
        state.stickerTarget = target;
        applySticker(target, s);
        closeSticker();
      });
      grid.appendChild(b);
    });

    var d = null;
    for (var i = 0; i < state.days.length; i++) {
      if (state.days[i].id === target) d = state.days[i];
    }
    $('sticker-lead').textContent = d
      ? ('Day ' + d.day + ' (' + fmtDate(d.date) + ')에 붙일 스티커를 골라 주세요.')
      : '붙일 스티커를 골라 주세요.';
    $('sticker-remove').hidden = !cur;

    $('sticker-modal').hidden = false;
    document.body.classList.add('modal-open');
  }

  function closeSticker() {
    $('sticker-modal').hidden = true;
    document.body.classList.remove('modal-open');
  }

  function applySticker(dayId, sticker) {
    setSticker(dayId, sticker);
    renderStickerUI();
    if (state.view === 'calendar') renderCalendar();
    toast(sticker ? '스티커를 붙였어요.' : '스티커를 뺐어요.');
  }

  /* ---------- STEP 1 · 대표 패턴 ---------- */
  function stepItem(s) {
    var li = el('li');
    li.appendChild(el('span', 'step-n', String(s.n)));
    var body = el('div', 'step-body');
    body.appendChild(el('span', 's-label', s.label || ''));
    body.appendChild(el('span', 's-ko', s.ko || ''));
    if (s.hint) {
      var h = el('p', 'step-hint');
      h.appendChild(rich(s.hint));
      body.appendChild(h);
    }
    if (s.answer) body.appendChild(el('p', 'step-ans', s.answer));
    li.appendChild(body);
    return li;
  }

  /* 뼈대 패턴이 없는 Day(소리튜닝 등)는 패턴 카드를 감추고 문항부터 보여줘요. */
  function hasPattern(day) {
    var p = (day && day.pattern) || {};
    return !!(String(p.ko || '').trim() || String(p.answer || '').trim()
      || (p.steps && p.steps.length) || (p.parts && p.parts.length));
  }

  /* 오늘의 강의 영상 배너 — day.videoUrl이 있을 때만 학습 맨 위에 보여요. */
  function renderVideo(day) {
    var card = $('video-card');
    if (!card) return;
    var url = day.videoUrl ? String(day.videoUrl).trim() : '';
    if (!url) {
      card.hidden = true;
      card.setAttribute('href', '#');
      return;
    }
    card.setAttribute('href', url);
    $('video-title').textContent = day.videoTitle || ('Day ' + day.day + ' 강의');
    var meta = $('video-meta');
    var dur = day.videoDuration ? String(day.videoDuration).trim() : '';
    if (meta) {
      meta.hidden = !dur;
      meta.textContent = dur ? '⏱ ' + dur : '';
    }
    card.hidden = false;
  }

  function renderPattern(day) {
    var card = $('pattern-card');
    if (!card) return;
    card.textContent = '';

    if (!hasPattern(day)) {
      card.hidden = true;
      return;
    }
    card.hidden = false;

    var p = day.pattern || {};
    var steps = p.steps || [];

    card.appendChild(el('span', 'pattern-label', '오늘의 뼈대 패턴'));
    card.appendChild(el('p', 'pattern-ko', p.ko || ''));

    if (p.parts && p.parts.length) {
      var parts = el('div', 'parts-row');
      p.parts.forEach(function (part) { parts.appendChild(el('span', 'part', part)); });
      card.appendChild(parts);
    }

    if (p.answer) {
      var ans = el('p', 'pattern-answer');
      var tag = el('span', 'ans-tag', '완성 문장');
      ans.appendChild(tag);
      ans.appendChild(document.createTextNode(p.answer));
      card.appendChild(ans);
    }

    /* 1단계(핵심 뼈대)는 늘 보이고, 2~4단계 설명과 팁은 접어 둡니다.
       펼친 상태는 기기에 기억해 두어 다음에도 그대로 보여요. */
    if (steps.length) {
      var firstOl = el('ol', 'steps steps-first');
      firstOl.appendChild(stepItem(steps[0]));
      card.appendChild(firstOl);
    }

    var rest = steps.slice(1);
    if (rest.length || p.tip) {
      var more = document.createElement('details');
      more.className = 'pattern-more';

      var sum = document.createElement('summary');
      var sumLabel = rest.length > 1
        ? (rest[0].n + '~' + rest[rest.length - 1].n + '단계 · 덩어리 붙이기')
        : (rest.length ? (rest[0].n + '단계 · 덩어리 붙이기') : '한 걸음 더');
      sum.appendChild(el('span', '', sumLabel));
      var side = el('span', 'more-side', state.patternOpen ? '접기' : '펼치기');
      sum.appendChild(side);
      more.appendChild(sum);

      if (rest.length) {
        var ol = el('ol', 'steps');
        rest.forEach(function (s) { ol.appendChild(stepItem(s)); });
        more.appendChild(ol);
      }

      if (p.tip) {
        var tip = el('p', 'tip');
        tip.appendChild(rich(p.tip));
        more.appendChild(tip);
      }

      if (state.patternOpen) more.open = true;
      more.addEventListener('toggle', function () {
        state.patternOpen = more.open;
        side.textContent = more.open ? '접기' : '펼치기';
        saveUI();
      });

      card.appendChild(more);
    }
  }

  /* ---------- 문항 카드 ---------- */
  /* 영어 힌트·포인트를 hintBox에 채우고, 힌트가 있는지 돌려줘요. */
  function fillHintBox(q, hintBox) {
    var hasHint = false;

    if (q.hints && q.hints.length) {
      hasHint = true;
      var hints = el('div', 'q-hints');
      q.hints.forEach(function (h) {
        var line = el('p', 'q-hint');
        line.appendChild(el('b', '', h.label || '힌트'));
        line.appendChild(rich(h.text || ''));
        hints.appendChild(line);
      });
      hintBox.appendChild(hints);
    } else if (q.hint) {
      hasHint = true;
      var hints2 = el('div', 'q-hints');
      var line2 = el('p', 'q-hint');
      line2.appendChild(el('b', '', '힌트'));
      line2.appendChild(rich(q.hint));
      hints2.appendChild(line2);
      hintBox.appendChild(hints2);
    }

    if (q.point) {
      hasHint = true;
      var note = el('p', 'q-note');
      note.appendChild(el('b', '', '포인트 '));
      note.appendChild(rich(q.point));
      hintBox.appendChild(note);
    }
    return hasHint;
  }

  /* ---------- 정답 비교: 낱말 단위 ---------- */
  /* 비교할 때 같은 것으로 보는 축약형. `I'll` = `I will`, `he's` = `he is`처럼 펼쳐요. */
  var CONTRACTIONS = [
    [/\bwon't\b/g, 'will not'],
    [/\bcan't\b/g, 'can not'],
    [/\bcannot\b/g, 'can not'],
    [/\bshan't\b/g, 'shall not'],
    [/(\w)n't\b/g, '$1 not'],
    [/(\w+)'ll\b/g, '$1 will'],
    [/(\w+)'m\b/g, '$1 am'],
    [/(\w+)'re\b/g, '$1 are'],
    [/(\w+)'ve\b/g, '$1 have'],
    [/(\w+)'d\b/g, '$1 would'],
    [/(\w+)'s\b/g, '$1 is']
  ];

  /* 문장 → 비교용 낱말 배열 (소문자·구두점 제거·축약형 펼치기) */
  function compareTokens(s) {
    var t = String(s || '')
      .replace(/[’‘`´]/g, "'")
      .toLowerCase()
      .replace(/[.!?,;:"“”()\[\]]/g, ' ');
    CONTRACTIONS.forEach(function (pair) { t = t.replace(pair[0], pair[1]); });
    t = t.replace(/[^a-z0-9'\s]/g, ' ').replace(/'/g, ' ').replace(/\s+/g, ' ').trim();
    return t ? t.split(' ') : [];
  }

  /* 두 낱말 배열의 최장 공통 부분(LCS)을 찾아, 어느 낱말이 짝을 찾았는지 표시해요. */
  function tokenDiff(mine, model) {
    var a = compareTokens(mine);
    var b = compareTokens(model);
    var n = a.length, m = b.length;
    var dp = [];
    for (var i = 0; i <= n; i++) {
      dp.push(new Array(m + 1));
      for (var j = 0; j <= m; j++) dp[i][j] = 0;
    }
    for (i = n - 1; i >= 0; i--) {
      for (j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var keepA = [], keepB = [];
    for (i = 0; i < n; i++) keepA.push(false);
    for (j = 0; j < m; j++) keepB.push(false);
    i = 0; j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        keepA[i] = true;
        keepB[j] = true;
        i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        i++;
      } else {
        j++;
      }
    }
    return { mine: a, model: b, keepMine: keepA, keepModel: keepB };
  }

  /* 비교 줄에 보이는 꼴: 비교용으로 소문자로 바꿔 둔 낱말을 읽기 좋게 되돌려요. */
  function showToken(t, i) {
    if (t === 'i') return 'I';
    if (!i && t) return t.charAt(0).toUpperCase() + t.slice(1);
    return t;
  }

  /* 한 줄(내 답 / 모범 답안). 짝을 못 찾은 낱말만 표시해요. */
  function cmpRow(label, tokens, keep, markCls) {
    var row = el('div', 'cmp-row');
    row.appendChild(el('span', 'cmp-tag', label));
    var line = el('p', 'cmp-line');
    tokens.forEach(function (t, i) {
      if (i) line.appendChild(document.createTextNode(' '));
      var word = showToken(t, i);
      if (keep[i]) line.appendChild(document.createTextNode(word));
      else line.appendChild(el('span', markCls, word));
    });
    row.appendChild(line);
    return row;
  }

  /* 정답을 펼쳤을 때: 내 답과 모범 답안에서 서로 다른 낱말을 짚어 주고,
     그 문항의 포인트(q.point)와 문법 설명(q.grammar)을 아래에 붙여요. 판정·평가 문구는 넣지 않습니다. */
  function compareAnswer(text, cmp, answer, q) {
    var mine = String(text || '').trim();
    var box = cmp.parentNode;
    cmp.textContent = '';
    /* 비교 줄이 뜨면 위쪽 모범 답안 한 줄은 겹치므로 숨겨요(cmp-only). */
    if (box && box.classList) box.classList.remove('cmp-only');
    var point = (q && q.point) ? String(q.point) : '';
    var grammar = (q && q.grammar) ? String(q.grammar) : '';
    if (!answer) {
      if (grammar) {
        cmp.className = 'cmp';
        cmp.hidden = false;
        appendGrammar(cmp, grammar);
      } else {
        cmp.hidden = true;
      }
      return;
    }
    if (!mine) {
      /* 내 답이 비어 있으면 비교 없이 위 모범 답안 + 포인트 + 문법 설명만 보여 줘요. */
      cmp.className = 'cmp';
      if (point) appendPoint(cmp, point);
      if (grammar) appendGrammar(cmp, grammar);
      if (!point && !grammar) cmp.hidden = true;
      return;
    }
    var d = tokenDiff(mine, answer);
    var same = d.keepMine.every(Boolean) && d.keepModel.every(Boolean);

    if (same && !point && !grammar) {
      cmp.hidden = true;
      return;
    }

    cmp.hidden = false;
    cmp.className = 'cmp' + (same ? '' : ' diff');

    if (!same) {
      /* 취소선 = 내 답에만 있는 낱말(빼도 되는 말)
         밑줄   = 모범 답안에만 있는 낱말(빠뜨린 말) */
      cmp.appendChild(cmpRow('내 답', d.mine, d.keepMine, 'ct-extra'));
      cmp.appendChild(cmpRow('모범 답안', d.model, d.keepModel, 'ct-miss'));
      var legend = el('p', 'cmp-legend');
      legend.appendChild(el('span', 'ct-extra', '취소선'));
      legend.appendChild(document.createTextNode(' 내 답에만 · '));
      legend.appendChild(el('span', 'ct-miss', '밑줄'));
      legend.appendChild(document.createTextNode(' 모범 답안에만'));
      cmp.appendChild(legend);
      if (box && box.classList) box.classList.add('cmp-only');
    }

    appendPoint(cmp, point);
    appendGrammar(cmp, grammar);
  }

  /* 비교 영역 아래에 그 문항의 포인트를 붙여요. 포인트가 없으면 아무것도 넣지 않아요. */
  function appendPoint(cmp, point) {
    if (!point) return;
    cmp.hidden = false;
    var note = el('p', 'cmp-point');
    cmp.appendChild(note);
    note.appendChild(el('b', '', '포인트 '));
    note.appendChild(rich(point));
  }

  /* 모범 답안 아래에 그 문장의 문법 설명을 붙여요. 설명이 없으면 아무것도 넣지 않아요. */
  function appendGrammar(cmp, grammar) {
    if (!grammar) return;
    cmp.hidden = false;
    var box = el('div', 'cmp-grammar');
    box.appendChild(el('b', 'grammar-label', '📖 문법 설명'));
    var body = el('p', 'grammar-text');
    body.appendChild(rich(grammar));
    box.appendChild(body);
    cmp.appendChild(box);
  }

  function buildQuestion(day, q, kind) {
    var key = q.id;
    var saved = getAnswer(key);
    var isWriting = kind === 'writing';

    var card = el('article', 'q-card');
    card.dataset.key = key;

    var hintSeq = (buildQuestion._seq = (buildQuestion._seq || 0) + 1);
    var hintBoxId = 'q-hint-' + hintSeq;

    var head = el('div', 'q-head');
    var no = el('span', 'q-no', isWriting ? String(q.no) : (q.no || ''));
    if (!isWriting && String(q.no || '').length > 3) no.classList.add('wide');
    head.appendChild(no);
    head.appendChild(el('p', 'q-ko', q.ko || ''));

    /* 복습 체크: 라벨 줄 오른쪽에 작은 버튼으로 붙여 세로 길이를 늘리지 않아요. */
    var markBtn = el('button', 'q-mark');
    markBtn.type = 'button';
    function paintMark(marked) {
      markBtn.textContent = marked ? '★ 체크됨' : '☆ 복습';
      markBtn.classList.toggle('on', marked);
      markBtn.setAttribute('aria-pressed', marked ? 'true' : 'false');
      markBtn.setAttribute('aria-label', (marked ? '복습 체크 해제' : '복습 체크') + ': ' + (q.ko || ''));
      card.classList.toggle('marked', marked);
    }
    paintMark(isMarked(key));
    markBtn.addEventListener('click', function () {
      var next = !isMarked(key);
      setMark(key, next);
      paintMark(next);
      refreshMarkCounts();
      toast(next
        ? '체크했어요. 달력의 ★ 체크 문장 테스트에서 모아 볼 수 있어요.'
        : '체크를 풀었어요.');
    });
    head.appendChild(markBtn);
    card.appendChild(head);

    if (q.parts && q.parts.length) {
      var row = el('div', 'q-parts');
      q.parts.forEach(function (part, i) {
        if (i) row.appendChild(el('span', 'q-arrow', '→'));
        row.appendChild(el('span', 'q-part', part));
      });
      card.appendChild(row);
    }

    /* 영어 힌트와 포인트는 기본으로 접어 두고 `힌트 보기`로 펼쳐요.
       처음 화면에는 우리말 문장·어순 덩어리·입력칸만 보입니다. */
    var hintBox = el('div', 'q-hintbox');
    hintBox.id = hintBoxId;
    hintBox.hidden = true;
    var hasHint = fillHintBox(q, hintBox);

    var input = document.createElement('textarea');
    input.className = 'answer-input';
    input.rows = 1;
    input.spellcheck = false;
    input.autocapitalize = 'sentences';
    input.placeholder = '영어 문장을 써 보세요';
    input.value = saved;
    input.setAttribute('aria-label', (q.ko || '') + ' — 영어 답안');
    card.appendChild(input);

    var foot = el('div', 'q-foot');
    var btns = el('div', 'foot-btns');

    var hintBtn = null;
    if (hasHint) {
      hintBtn = el('button', 'answer-btn hint-btn', '힌트 보기');
      hintBtn.type = 'button';
      hintBtn.setAttribute('aria-expanded', 'false');
      hintBtn.setAttribute('aria-controls', hintBoxId);
      btns.appendChild(hintBtn);
    }

    var btn = el('button', 'answer-btn', '정답 확인');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    btns.appendChild(btn);
    foot.appendChild(btns);

    var flag = el('span', 'save-flag', saved ? '저장됨' : '');
    if (saved) flag.classList.add('saved');
    foot.appendChild(flag);
    card.appendChild(foot);

    card.appendChild(hintBox);

    var box = el('div', 'answer-box');
    box.hidden = true;
    var ansLabel = el('span', 'ans-label', '모범 답안');
    box.appendChild(ansLabel);
    box.appendChild(el('p', 'ans-en', q.answer || ''));
    var cmp = el('div', 'cmp');
    cmp.hidden = true;
    box.appendChild(cmp);
    card.appendChild(box);

    function syncCompare() {
      compareAnswer(input.value, cmp, q.answer, q);
    }

    function setHints(open) {
      if (!hintBtn) return;
      state.hints[key] = !!open;
      hintBox.hidden = !open;
      hintBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      hintBtn.textContent = open ? '힌트 숨기기' : '힌트 보기';
      card.classList.toggle('hint-open', !!open);
    }

    if (hintBtn) {
      hintBtn.addEventListener('click', function () {
        setHints(hintBox.hidden);
      });
      if (state.hints[key]) setHints(true);
    }

    function setReveal(open) {
      state.reveal[key] = !!open;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '정답 숨기기' : '정답 확인';
      card.classList.toggle('revealed', !!open);
      if (open) syncCompare();
    }

    btn.addEventListener('click', function () {
      setReveal(box.hidden);
    });

    if (state.reveal[key]) setReveal(true);

    function autoGrow() {
      input.style.height = 'auto';
      input.style.height = Math.max(42, input.scrollHeight) + 'px';
    }

    var pending = 0;
    input.addEventListener('input', function () {
      card.classList.toggle('filled', !!input.value.trim());
      autoGrow();
      if (box.hidden === false) syncCompare();
      clearTimeout(pending);
      pending = setTimeout(function () {
        var changed = setAnswer(key, input.value);
        if (changed) {
          removeEmptyDayKeys();
          saveLocal();
          scheduleSync();
        }
        flag.textContent = input.value.trim() ? '저장됨' : '';
        flag.classList.toggle('saved', !!input.value.trim());
        updateProgress();
        updateDayChipStates();
      }, 420);
    });

    input.addEventListener('blur', function () {
      clearTimeout(pending);
      var changed = setAnswer(key, input.value);
      if (changed) {
        removeEmptyDayKeys();
        saveLocal();
        scheduleSync();
        flag.textContent = input.value.trim() ? '저장됨' : '';
        flag.classList.toggle('saved', !!input.value.trim());
        updateProgress();
        updateDayChipStates();
      }
    });

    if (saved) card.classList.add('filled');
    setTimeout(autoGrow, 0);

    card._input = input;
    card._setReveal = setReveal;
    return card;
  }

  /* ---------- 체크 문장 테스트 ---------- */
  /* 체크한 문항을 state.testOrder 순서로 돌려줘요. 새로 체크한 문항은 뒤에 붙어요. */
  function testItems() {
    var all = markedItems();
    if (!state.testOrder) state.testOrder = all.map(function (it) { return it.q.id; });
    var map = {};
    all.forEach(function (it) { map[it.q.id] = it; });
    state.testOrder = state.testOrder.filter(function (id) { return !!map[id]; });
    all.forEach(function (it) {
      if (state.testOrder.indexOf(it.q.id) === -1) state.testOrder.push(it.q.id);
    });
    return state.testOrder.map(function (id) { return map[id]; });
  }

  function buildTestCard(item, idx) {
    var day = item.day;
    var q = item.q;
    var key = q.id;

    var card = el('article', 'q-card test-card');
    card.dataset.key = key;

    var seq = (buildTestCard._seq = (buildTestCard._seq || 0) + 1);
    var hintBoxId = 'test-hint-' + seq;

    var head = el('div', 'q-head');
    var no = el('span', 'q-no', 'D' + day.day + '·' + (idx + 1));
    no.setAttribute('aria-label', 'Day ' + day.day + ' ' + (idx + 1) + '번째');
    head.appendChild(no);
    head.appendChild(el('p', 'q-ko', q.ko || ''));
    card.appendChild(head);

    if (q.parts && q.parts.length) {
      var row = el('div', 'q-parts');
      q.parts.forEach(function (part, i) {
        if (i) row.appendChild(el('span', 'q-arrow', '→'));
        row.appendChild(el('span', 'q-part', part));
      });
      card.appendChild(row);
    }

    var hintBox = el('div', 'q-hintbox');
    hintBox.id = hintBoxId;
    hintBox.hidden = true;
    var hasHint = fillHintBox(q, hintBox);

    /* 테스트용 입력칸: 학습 답안과 별개라 백지에서 다시 써 볼 수 있고 저장되지 않아요. */
    var input = document.createElement('textarea');
    input.className = 'answer-input';
    input.rows = 1;
    input.spellcheck = false;
    input.autocapitalize = 'sentences';
    input.placeholder = '테스트 답안을 써 보세요 (저장되지 않아요)';
    input.value = state.testAnswers[key] || '';
    input.setAttribute('aria-label', (q.ko || '') + ' — 테스트 답안');
    card.appendChild(input);
    if (input.value.trim()) card.classList.add('filled');

    var foot = el('div', 'q-foot');
    var btns = el('div', 'foot-btns');

    var hintBtn = null;
    if (hasHint) {
      hintBtn = el('button', 'answer-btn hint-btn', '힌트 보기');
      hintBtn.type = 'button';
      hintBtn.setAttribute('aria-expanded', 'false');
      hintBtn.setAttribute('aria-controls', hintBoxId);
      btns.appendChild(hintBtn);
    }

    var btn = el('button', 'answer-btn', '정답 확인');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    btns.appendChild(btn);
    foot.appendChild(btns);

    var unmark = el('button', 'answer-btn unmark-btn', '체크 해제');
    unmark.type = 'button';
    unmark.addEventListener('click', function () {
      setMark(key, false);
      toast('체크를 풀었어요.');
      renderTest();
      refreshMarkCounts();
    });
    foot.appendChild(unmark);
    card.appendChild(foot);

    card.appendChild(hintBox);

    var box = el('div', 'answer-box');
    box.hidden = true;
    box.appendChild(el('span', 'ans-label', '모범 답안'));
    box.appendChild(el('p', 'ans-en', q.answer || ''));
    var cmp = el('div', 'cmp');
    cmp.hidden = true;
    box.appendChild(cmp);
    card.appendChild(box);

    function setHints(open) {
      if (!hintBtn) return;
      state.testHints[key] = !!open;
      hintBox.hidden = !open;
      hintBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      hintBtn.textContent = open ? '힌트 숨기기' : '힌트 보기';
    }

    if (hintBtn) {
      hintBtn.addEventListener('click', function () {
        setHints(hintBox.hidden);
      });
      if (state.testHints[key]) setHints(true);
    }

    function setReveal(open) {
      state.testReveal[key] = !!open;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '정답 숨기기' : '정답 확인';
      if (open) compareAnswer(input.value, cmp, q.answer, q);
    }

    btn.addEventListener('click', function () {
      setReveal(box.hidden);
    });

    if (state.testReveal[key]) setReveal(true);

    function autoGrow() {
      input.style.height = 'auto';
      input.style.height = Math.max(42, input.scrollHeight) + 'px';
    }

    input.addEventListener('input', function () {
      state.testAnswers[key] = input.value;
      card.classList.toggle('filled', !!input.value.trim());
      autoGrow();
      if (!box.hidden) compareAnswer(input.value, cmp, q.answer, q);
    });

    setTimeout(autoGrow, 0);
    return card;
  }

  function renderTest() {
    var list = $('test-list');
    list.textContent = '';
    var items = testItems();
    $('day-summary').textContent = '★ 체크 문장 테스트 · ' + items.length + '문장';
    $('test-count').textContent = items.length + '문장';
    $('test-shuffle').disabled = !items.length;
    $('test-empty').hidden = !!items.length;
    list.hidden = !items.length;
    items.forEach(function (it, i) {
      list.appendChild(buildTestCard(it, i));
    });
  }

  function openTest() {
    var items = markedItems();
    if (!items.length) {
      toast('아직 체크한 문장이 없어요. 학습 화면에서 문항 오른쪽 ☆ 복습을 눌러 체크해 두세요.');
      return;
    }
    if (!state.testOrder || !state.testOrder.length) {
      state.testOrder = items.map(function (it) { return it.q.id; });
    }
    state.view = 'test';
    $('cal-view').hidden = true;
    $('day-view').hidden = true;
    $('test-view').hidden = false;
    document.body.classList.remove('view-day');
    renderTest();
    window.scrollTo(0, 0);
  }

  function shuffleTest() {
    var order = state.testOrder || [];
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    renderTest();
  }

  /* 빈 답안 키를 남기지 않아 다른 기기와 합칠 때 지운 답이 되살아나지 않게 해요. */
  function removeEmptyDayKeys() {
    Object.keys(state.doc.answers).forEach(function (k) {
      if (!state.doc.answers[k] || !String(state.doc.answers[k].text || '').trim()) {
        delete state.doc.answers[k];
      }
    });
  }

  /* ---------- 화면 맨 위: 이전에 별표 친 복습 문제 ---------- */
  /* 이 Day보다 앞선 날짜의 모든 학습일에서 ★ 체크한 문항을 빈 입력칸으로 다시 써 보게 해요.
     별표를 유지하는 한 다음 날에도 계속 나오고, ☆로 풀면 다음 날부터 빠집니다.
     여기 쓴 답은 answers(오늘 답안)에 넣지 않고 별도 로컬 초안으로만 저장합니다. */
  function buildReviewCard(srcDay, q, idx, kind) {
    var key = q.id;
    var saved = getDraft(srcDay.id, key);

    var card = el('article', 'q-card review-card');
    card.dataset.key = key;

    var seq = (buildReviewCard._seq = (buildReviewCard._seq || 0) + 1);
    var hintBoxId = 'review-hint-' + seq;

    var head = el('div', 'q-head');
    var noText = (q.no != null && q.no !== '') ? String(q.no) : String(idx + 1);
    if (kind === 'writing') noText = '응용 ' + noText;
    var no = el('span', 'q-no', noText);
    if (noText.length > 3) no.classList.add('wide');
    head.appendChild(no);
    head.appendChild(el('p', 'q-ko', q.ko || ''));
    if (srcDay && srcDay.day != null) {
      head.appendChild(el('span', 'review-src', 'Day ' + srcDay.day));
    }

    /* 여기 뜬 문항은 이미 ★ 체크된 문항이에요.
       눌러서 ☆로 풀어도 이 화면에서는 카드를 지우지 않고 버튼 상태만 바꿔요.
       (잘못 눌렀을 때 그 자리에서 바로 다시 체크할 수 있게) */
    var markBtn = el('button', 'q-mark on', '★ 체크됨');
    markBtn.type = 'button';
    function paintMark(marked) {
      markBtn.textContent = marked ? '★ 체크됨' : '☆ 복습';
      markBtn.classList.toggle('on', marked);
      markBtn.setAttribute('aria-pressed', marked ? 'true' : 'false');
      markBtn.setAttribute('aria-label', (marked ? '복습 체크 해제' : '복습 체크') + ': ' + (q.ko || ''));
      card.classList.toggle('review-off', !marked);
    }
    paintMark(isMarked(key));
    markBtn.addEventListener('click', function () {
      var next = !isMarked(key);
      setMark(key, next);
      paintMark(next);
      refreshMarkCounts();
      updateReviewCount();
      toast(next
        ? '다시 체크했어요. 다음 날에도 복습 목록에 나와요.'
        : '체크를 풀었어요. 이 화면에서는 그대로 두고, 다음 날부터는 나오지 않아요.');
    });
    head.appendChild(markBtn);
    card.appendChild(head);

    if (q.parts && q.parts.length) {
      var row = el('div', 'q-parts');
      q.parts.forEach(function (part, i) {
        if (i) row.appendChild(el('span', 'q-arrow', '→'));
        row.appendChild(el('span', 'q-part', part));
      });
      card.appendChild(row);
    }

    var hintBox = el('div', 'q-hintbox');
    hintBox.id = hintBoxId;
    hintBox.hidden = true;
    var hasHint = fillHintBox(q, hintBox);

    var input = document.createElement('textarea');
    input.className = 'answer-input';
    input.rows = 1;
    input.spellcheck = false;
    input.autocapitalize = 'sentences';
    input.placeholder = '배운 문장을 다시 써 보세요';
    input.value = saved;
    input.setAttribute('aria-label', (q.ko || '') + ' — 복습 답안');
    card.appendChild(input);
    if (saved.trim()) card.classList.add('filled');

    var foot = el('div', 'q-foot');
    var btns = el('div', 'foot-btns');

    var hintBtn = null;
    if (hasHint) {
      hintBtn = el('button', 'answer-btn hint-btn', '힌트 보기');
      hintBtn.type = 'button';
      hintBtn.setAttribute('aria-expanded', 'false');
      hintBtn.setAttribute('aria-controls', hintBoxId);
      btns.appendChild(hintBtn);
    }

    var btn = el('button', 'answer-btn', '정답 확인');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    btns.appendChild(btn);
    foot.appendChild(btns);

    var flag = el('span', 'save-flag', saved.trim() ? '초안 저장됨' : '');
    if (saved.trim()) flag.classList.add('saved');
    foot.appendChild(flag);
    card.appendChild(foot);

    card.appendChild(hintBox);

    var box = el('div', 'answer-box');
    box.hidden = true;
    box.appendChild(el('span', 'ans-label', '모범 답안'));
    box.appendChild(el('p', 'ans-en', q.answer || ''));
    var cmp = el('div', 'cmp');
    cmp.hidden = true;
    box.appendChild(cmp);
    card.appendChild(box);

    function setHints(open) {
      if (!hintBtn) return;
      state.reviewHints[key] = !!open;
      hintBox.hidden = !open;
      hintBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      hintBtn.textContent = open ? '힌트 숨기기' : '힌트 보기';
    }

    if (hintBtn) {
      hintBtn.addEventListener('click', function () { setHints(hintBox.hidden); });
      if (state.reviewHints[key]) setHints(true);
    }

    function setReveal(open) {
      state.reviewReveal[key] = !!open;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '정답 숨기기' : '정답 확인';
      card.classList.toggle('revealed', !!open);
      if (open) compareAnswer(input.value, cmp, q.answer, q);
    }

    btn.addEventListener('click', function () { setReveal(box.hidden); });
    if (state.reviewReveal[key]) setReveal(true);

    function autoGrow() {
      input.style.height = 'auto';
      input.style.height = Math.max(42, input.scrollHeight) + 'px';
    }

    function keepDraft(now) {
      setDraft(srcDay.id, key, input.value);
      saveReviewDrafts(now);
      flag.textContent = input.value.trim() ? '초안 저장됨' : '';
      flag.classList.toggle('saved', !!input.value.trim());
    }

    input.addEventListener('input', function () {
      card.classList.toggle('filled', !!input.value.trim());
      autoGrow();
      if (!box.hidden) compareAnswer(input.value, cmp, q.answer, q);
      keepDraft(false);
    });

    input.addEventListener('blur', function () { keepDraft(true); });

    setTimeout(autoGrow, 0);
    card._input = input;
    return card;
  }

  /* 이 Day보다 앞선 날짜의 학습일 전부에서 별표(★)한 문항을 모아요.
     Day 2에서 체크한 문장은 Day 3에서도, 별표를 유지하면 Day 4에서도 계속 나옵니다. */
  function reviewItemsFor(day) {
    var out = [];
    if (!day) return out;
    var cur = parseYmd(day.date);
    if (!cur) return out;
    var curTime = cur.getTime();
    state.days.forEach(function (d) {
      var t = parseYmd(d.date);
      if (!t || t.getTime() >= curTime) return;
      markedOf(d).forEach(function (it) {
        out.push({ day: d, q: it.q, kind: it.kind });
      });
    });
    /* Day가 앞선 것부터 차례로 — 배운 순서대로 다시 써 봐요. */
    out.sort(function (a, b) {
      var ta = parseYmd(a.day.date), tb = parseYmd(b.day.date);
      return (ta ? ta.getTime() : 0) - (tb ? tb.getTime() : 0);
    });
    return out;
  }

  /* 헤더 개수: 모두 체크면 (N개), 일부를 풀었으면 (M/N개) */
  function updateReviewCount() {
    var list = $('review-list');
    var countEl = $('review-count');
    if (!list || !countEl) return;
    var total = list.children.length;
    var checked = 0;
    for (var i = 0; i < total; i++) {
      var k = list.children[i].dataset && list.children[i].dataset.key;
      if (k && isMarked(k)) checked++;
    }
    if (!total) countEl.textContent = '(0개)';
    else if (checked === total) countEl.textContent = '(' + total + '개)';
    else countEl.textContent = '(' + checked + '/' + total + '개)';
  }

  function renderReview(day) {
    var sec = $('review-step');
    var list = $('review-list');
    if (!sec || !list) return;

    var items = reviewItemsFor(day);

    list.textContent = '';

    if (!items.length) {
      $('review-count').textContent = '(0개)';
      sec.hidden = true;
      return;
    }

    var dayLabels = [];
    items.forEach(function (it) {
      var label = 'Day ' + it.day.day;
      if (dayLabels.indexOf(label) < 0) dayLabels.push(label);
    });
    $('review-sub').textContent = (dayLabels.length === 1
        ? dayLabels[0] + ' (' + fmtDate(items[0].day.date) + ')에서 별표(★)한 문장이에요.'
        : '이전 학습일(' + dayLabels.join(' · ') + ')에서 별표(★)한 문장이에요.')
      + ' 빈칸에 다시 써 보고, 여기 쓴 답은 오늘 답안과 따로 이 기기에 저장돼요.'
      + ' 체크를 풀면 다음 날부터 목록에서 빠져요.';

    sec.hidden = false;
    items.forEach(function (it, i) {
      list.appendChild(buildReviewCard(it.day, it.q, i, it.kind));
    });
    updateReviewCount();
  }

  /* ---------- Day 전체 그리기 ---------- */
  function renderDay() {
    var day = currentDay();
    if (!day) return;

    $('day-summary').textContent = 'Day ' + day.day + ' · ' + day.unit + ' — ' + day.title;

    var patterned = hasPattern(day);
    $('step1-title').textContent = patterned ? '뼈대 문장에서 확장 문장으로' : '오늘 배운 문장 연습';
    $('step1-sub').textContent = day.goal || (patterned
      ? '오늘의 뼈대 패턴을 한 덩어리씩 늘려 봐요.'
      : '강의에서 배운 문장을 직접 써 봐요.');
    var step1LinkSub = $('step1-link-sub');
    if (step1LinkSub) step1LinkSub.textContent = patterned ? '뼈대 확장' : '문장 연습';

    renderVideo(day);
    renderReview(day);
    renderPattern(day);

    var exList = $('exercise-list');
    exList.textContent = '';
    (day.exercises || []).forEach(function (q) {
      exList.appendChild(buildQuestion(day, q, 'exercise'));
    });

    var wrList = $('writing-list');
    wrList.textContent = '';
    var wCount = (day.writing || []).length;
    /* STEP 2(응용 5문장)가 없는 Day는 STEP 2 섹션과 바로가기를 아예 감춰요. */
    var step2Sec = $('step2');
    if (step2Sec) step2Sec.hidden = !wCount;
    var step2Link = $('step2-link');
    if (step2Link) step2Link.hidden = !wCount;
    $('step2-title').textContent = '응용하여 쓰기 · ' + wCount + '문장';
    $('step2-count').textContent = wCount + '문장';
    (day.writing || []).forEach(function (q) {
      wrList.appendChild(buildQuestion(day, q, 'writing'));
    });

    var allOpen = (day.writing || []).length > 0 && (day.writing || []).every(function (q) {
      return state.reveal[q.id];
    });
    var allBtn = $('toggle-all-answers');
    allBtn.textContent = allOpen ? '정답 모두 숨기기' : '정답 모두 보기';
    allBtn.setAttribute('aria-pressed', allOpen ? 'true' : 'false');

    var doneBtn = $('btn-done');
    var done = isDone(day.id);
    doneBtn.setAttribute('aria-pressed', done ? 'true' : 'false');
    $('btn-done-label').textContent = done ? '완료했어요' : '완료로 표시';
    $('finish-sub').textContent = done
      ? '완료로 표시했어요. 달력에 스티커를 붙일 수 있어요.'
      : '다 써 봤으면 체크해 두세요. 달력에 스티커가 붙어요.';

    updateProgress();
    updateDayChipStates();
    renderStickerUI();
  }

  function updateProgress() {
    var day = currentDay();
    if (!day) return;
    var t = dayTotals(day);
    var pct = t.total ? Math.round(t.filled / t.total * 100) : 0;
    $('progress-label').textContent = t.filled
      ? t.total + '문항 중 ' + t.filled + '개 작성' + (t.filled === t.total ? ' · 다 썼어요' : '')
      : '아직 쓴 답안이 없어요 (' + t.total + '문항)';
    $('progress-pct').textContent = pct + '%';
    var bar = $('progress-bar');
    bar.style.width = pct + '%';
    bar.classList.toggle('full', pct === 100);
    var track = bar.parentNode;
    if (track && track.setAttribute) track.setAttribute('aria-valuenow', String(pct));
  }

  function updateDayChipStates() {
    var chips = $('day-strip').querySelectorAll('.day-chip');
    Array.prototype.forEach.call(chips, function (chip) {
      var day = null;
      for (var i = 0; i < state.days.length; i++) {
        if (state.days[i].id === chip.dataset.day) day = state.days[i];
      }
      if (!day) return;
      var t = dayTotals(day);
      chip.classList.toggle('done', isDone(day.id));
      chip.classList.toggle('empty', !t.filled);
      var small = chip.querySelector('small');
      if (small) {
        small.textContent = day.unit + ' · ' + fmtDate(day.date)
          + (t.filled ? ' · ' + t.filled + '/' + t.total : '');
      }
    });
  }

  /* ---------- 저장소 동기화 (english-answers.enc.json · 암호문) ---------- */

  function payloadOf() {
    var doc = normalizeDoc(state.doc);
    return {
      app: '나만의 기록',
      kind: 'english',
      version: 1,
      updatedAt: doc.updatedAt || nowISO(),
      answers: doc.answers,
      done: doc.done,
      stickers: doc.stickers,
      reviewMarks: doc.reviewMarks
    };
  }

  /* 다른 기기 기록 받아 합치기 */
  function pull(silent) {
    var v = vault();
    if (!v || !v.isUnlocked()) return Promise.resolve({ ok: false });
    return v.readEnc(FILE).then(function (r) {
      if (r && r.sha) state.sha = r.sha;
      if (!r || r.missing || !r.data) {
        setStatus(silent ? '이 기기에만 저장돼요' : '저장소에 답안이 아직 없어요');
        return { ok: true, missing: true, changed: false };
      }
      var remoteDoc = normalizeDoc(r.data.doc || r.data);
      var merged = mergeDocs(state.doc, remoteDoc);
      var changed = !sameDocs(merged, state.doc);
      state.doc = merged;
      if (changed) saveLocal();
      setStatus('저장됨', hm(nowISO()));
      if (changed) refreshView();
      return { ok: true, changed: changed };
    }, function (err) {
      setStatus((err && err.message) || '답안을 확인하지 못했어요');
      return { ok: false, error: err };
    });
  }

  function push() {
    var v = vault();
    if (!v || !v.isUnlocked()) return Promise.resolve({ ok: false });
    if (state.pushing) { state.pushAgain = true; return Promise.resolve({ ok: false, busy: true }); }
    state.pushing = true;
    setStatus('저장 중…');
    return v.writeEnc(FILE, payloadOf(), state.sha, '영어 학습 답안 암호화 저장').then(function (r) {
      state.sha = r.sha || state.sha;
      setStatus('저장됨', hm(nowISO()));
      return { ok: true, pushed: true };
    }, function (err) {
      if (err && (err.status === 409 || err.status === 422)) {
        /* 다른 기기에서 먼저 저장했어요. 최신을 받아 합친 뒤 한 번 더. */
        return v.readEnc(FILE).then(function (r) {
          state.sha = (r && r.sha) || state.sha;
          if (r && !r.missing && r.data) {
            state.doc = mergeDocs(state.doc, normalizeDoc(r.data.doc || r.data));
            refreshView();
          }
          return v.writeEnc(FILE, payloadOf(), state.sha, '영어 학습 답안 암호화 저장 (합침)');
        }).then(function (r2) {
          state.sha = (r2 && r2.sha) || state.sha;
          setStatus('저장됨', hm(nowISO()));
          return { ok: true, pushed: true };
        }, function (err2) {
          setStatus((err2 && err2.message) || '저장하지 못했어요');
          return { ok: false, error: err2 };
        });
      }
      setStatus((err && err.message) || '저장하지 못했어요');
      return { ok: false, error: err };
    }).then(function (out) {
      state.pushing = false;
      if (state.pushAgain) {
        state.pushAgain = false;
        return push();
      }
      return out;
    });
  }

  function scheduleSync() {
    if (!state.started) return;
    var s = root.ShelfSync;
    var hasToken = !!(s && typeof s.hasToken === 'function' && s.hasToken());
    if (!hasToken) { setStatus('이 기기에만 저장돼요'); return; }
    clearTimeout(state.pushTimer);
    state.pushTimer = setTimeout(function () {
      state.pushTimer = 0;
      push();
    }, PUSH_DELAY);
  }

  /* 나만의 기록의 ☁️ 동기화에 영어 답안 파일도 함께 맞춥니다. */
  function registerSync() {
    var s = root.ShelfSync;
    if (!s || typeof s.registerExtra !== 'function') return;
    s.registerExtra('english', {
      label: '영어',
      count: function () {
        if (!state.started) return null;
        var n = 0;
        Object.keys(state.doc.done).forEach(function (k) {
          if (state.doc.done[k] && state.doc.done[k].done) n++;
        });
        return n;
      },
      sync: function () {
        var v = vault();
        if (!v || !v.isUnlocked()) return Promise.resolve({ ok: false, reason: 'locked' });
        if (!state.started) return Promise.resolve({ ok: true, skipped: true });
        return v.readEnc(FILE).then(function (r) {
          if (r && r.sha) state.sha = r.sha;
          var missing = !r || r.missing || !r.data;
          var remoteDoc = missing ? normalizeDoc(null) : normalizeDoc(r.data.doc || r.data);
          var merged = missing ? normalizeDoc(state.doc) : mergeDocs(state.doc, remoteDoc);
          var changedLocal = !sameDocs(merged, state.doc);
          state.doc = merged;
          if (changedLocal) { saveLocal(); refreshView(); }
          if (missing || !sameDocs(merged, remoteDoc)) return push();
          setStatus('저장됨', hm(nowISO()));
          return { ok: true, pushed: false };
        }, function (err) {
          setStatus((err && err.message) || '답안을 확인하지 못했어요');
          return { ok: false, error: err };
        });
      },
      push: push
    });
  }

  function refreshView() {
    if (!state.loaded) return;
    /* 화면을 다시 그리다 생긴 오류가 저장·동기화 흐름을 막지 않게 합니다. */
    try {
      if (state.view === 'day') { renderDayStrip(); renderDay(); }
      else if (state.view === 'test') { renderTest(); }
      else { renderCalendar(); }
      updateSummary();
    } catch (e) {
      if (root.console && root.console.warn) root.console.warn('영어 화면을 다시 그리지 못했어요', e);
    }
  }

  function updateSummary() {
    if (!state.loaded || typeof hooks.setSummary !== 'function') return;
    var n = state.days.length;
    var doneDays = 0;
    state.days.forEach(function (d) { if (isDone(d.id)) doneDays++; });
    var parts = [];
    if (n) parts.push('Day 1~' + state.days[n - 1].day);
    parts.push('완료 ' + doneDays + '일');
    parts.push('★ ' + markedItems().length + '개');
    state.summaryText = parts.join(' · ');
    try { hooks.setSummary(state.summaryText); } catch (e) { /* noop */ }
  }

  /* ---------- 탭에서 보이기 / 숨기기 / 잠금 ---------- */
  function show() {
    state.shown = true;
    if (!state.loaded) return;
    refreshView();
    window.scrollTo(0, 0);
  }

  function hide() {
    state.shown = false;
  }

  function lock() {
    state.started = false;
    state.loaded = false;
    state.shown = false;
    state.doc = normalizeDoc(null);
    state.days = [];
    state.sha = null;
    state.reveal = {}; state.hints = {};
    state.testAnswers = {}; state.testReveal = {}; state.testHints = {}; state.testOrder = null;
    state.reviewDrafts = {}; state.reviewHints = {}; state.reviewReveal = {};
    state.view = 'calendar';
    clearTimeout(state.saveTimer);
    clearTimeout(state.pushTimer);
    state.saveTimer = 0;
    state.pushTimer = 0;
    var grid = $('cal-grid'); if (grid) grid.textContent = '';
    var strip = $('day-strip'); if (strip) strip.textContent = '';
    var cal = $('cal-view'); if (cal) cal.hidden = false;
    var dayV = $('day-view'); if (dayV) dayV.hidden = true;
    var testV = $('test-view'); if (testV) testV.hidden = true;
    var sm = $('sticker-modal'); if (sm) sm.hidden = true;
    var summary = $('day-summary'); if (summary) summary.textContent = '';
    var status = $('status'); if (status) status.textContent = '';
    document.body.classList.remove('modal-open');
  }

  /* ---------- 시작 ---------- */
  function bindUI() {
    if (state.bound) return;
    state.bound = true;

    /* 달력 */
    $('btn-back').addEventListener('click', showCalendar);
    $('cal-open-today').addEventListener('click', function () {
      var day = dayByDate(ymd(new Date()));
      if (day) openDay(day.id);
    });

    /* 체크 문장 테스트 */
    $('cal-review-test').addEventListener('click', openTest);
    $('test-back').addEventListener('click', showCalendar);
    $('test-empty-back').addEventListener('click', showCalendar);
    $('test-shuffle').addEventListener('click', shuffleTest);
    $('cal-prev').addEventListener('click', function () {
      var m = state.calMonth - 1;
      var y = state.calYear;
      if (m < 0) { m = 11; y -= 1; }
      state.calMonth = m;
      state.calYear = y;
      renderCalendar();
    });
    $('cal-next').addEventListener('click', function () {
      var m = state.calMonth + 1;
      var y = state.calYear;
      if (m > 11) { m = 0; y += 1; }
      state.calMonth = m;
      state.calYear = y;
      renderCalendar();
    });
    $('cal-today').addEventListener('click', function () {
      var now = new Date();
      state.calYear = now.getFullYear();
      state.calMonth = now.getMonth();
      renderCalendar();
    });

    /* 스티커 */
    $('sticker-open').addEventListener('click', function () {
      var day = currentDay();
      if (day) openSticker(day.id);
    });
    $('sticker-close').addEventListener('click', closeSticker);
    $('sticker-modal').addEventListener('click', function (e) {
      if (e.target === $('sticker-modal')) closeSticker();
    });
    $('sticker-remove').addEventListener('click', function () {
      if (!state.stickerTarget) return closeSticker();
      applySticker(state.stickerTarget, '');
      closeSticker();
    });

    $('toggle-all-answers').addEventListener('click', function () {
      var day = currentDay();
      if (!day) return;
      var cards = $('writing-list').querySelectorAll('.q-card');
      var allOpen = (day.writing || []).every(function (q) {
        return state.reveal[q.id];
      });
      Array.prototype.forEach.call(cards, function (card) {
        if (card._setReveal) card._setReveal(!allOpen);
      });
      this.textContent = allOpen ? '정답 모두 보기' : '정답 모두 숨기기';
      this.setAttribute('aria-pressed', allOpen ? 'false' : 'true');
    });

    $('btn-done').addEventListener('click', function () {
      var day = currentDay();
      if (!day) return;
      var next = !isDone(day.id);
      setDone(day.id, next);
      saveLocal();
      scheduleSync();
      $('btn-done').setAttribute('aria-pressed', next ? 'true' : 'false');
      $('btn-done-label').textContent = next ? '완료했어요' : '완료로 표시';
      $('finish-sub').textContent = next
        ? '완료로 표시했어요. 달력에 스티커를 붙일 수 있어요.'
        : '다 써 봤으면 체크해 두세요. 달력에 스티커가 붙어요.';
      if (next && !getSticker(day.id)) setSticker(day.id, state.lastSticker || DEFAULT_STICKER);
      renderStickerUI();
      updateDayChipStates();
      updateSummary();
      if (next) toast('Day ' + day.day + ' 완료! 달력에 스티커를 붙였어요.');
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('sticker-modal') && !$('sticker-modal').hidden) closeSticker();
    });

    root.addEventListener('online', function () {
      var s = root.ShelfSync;
      if (state.started && s && s.hasToken && s.hasToken()) push();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (!state.started || !state.loaded) return;
      var s = root.ShelfSync;
      if (s && s.hasToken && s.hasToken()) pull(true);
    });
  }

  function showLoadError(err) {
    var main = $('main');
    if (!main) return;
    main.textContent = '';
    var box = el('div', 'finish-card');
    var t = el('div', 'finish-text');
    t.appendChild(el('strong', '', '학습 내용을 불러오지 못했어요'));
    t.appendChild(el('p', '', '인터넷 연결을 확인하고 새로 고쳐 주세요. (' + (err && err.message ? err.message : '알 수 없는 오류') + ')'));
    box.appendChild(t);
    var btn = el('button', 'btn-soft', '다시 불러오기');
    btn.type = 'button';
    btn.addEventListener('click', function () { root.location.reload(); });
    box.appendChild(btn);
    main.appendChild(box);
    var summary = $('day-summary');
    if (summary) summary.textContent = 'Day 데이터를 불러오지 못했어요';
  }

  function start() {
    if (state.started) return state.startPromise || Promise.resolve({ ok: false });
    state.started = true;
    bindUI();
    loadUI();
    registerSync();

    state.startPromise = Promise.all([loadLocal(), loadReviewDrafts()]).then(function (res) {
      state.doc = res[0];
      setStatus(unlocked() ? '불러오는 중…' : '이 기기에만 저장돼요');
      return fetch(DAYS_FILE + '?t=' + Date.now(), { cache: 'no-store' }).then(function (res2) {
        if (!res2.ok) throw new Error('HTTP ' + res2.status);
        return res2.json();
      }).then(function (data) {
        state.days = (data && data.days) || [];
        if (!state.days.length) throw new Error('Day 데이터가 비어 있어요');
        var exists = state.days.some(function (d) { return d.id === state.currentId; });
        if (!exists) state.currentId = state.days[state.days.length - 1].id;
        state.loaded = true;

        var now = new Date();
        if (!state.calYear) {
          state.calYear = now.getFullYear();
          state.calMonth = now.getMonth();
        }

        renderDayStrip();
        renderDay();
        renderCalendar();
        showCalendar();
        updateSummary();

        return pull(true);
      });
    }).then(function () {
      return { ok: true };
    }, function (err) {
      state.loaded = false;
      showLoadError(err);
      setStatus('학습 내용을 불러오지 못했어요');
      return { ok: false, error: err };
    });
    return state.startPromise;
  }

  root.ShelfEnglish = {
    init: function (h) { hooks = h || {}; },
    registerSync: registerSync,
    start: start,
    show: show,
    hide: hide,
    lock: lock,
    count: function () { return state.days.length; },
    summaryText: function () { return state.summaryText || ''; },
    isStarted: function () { return !!state.started; },
    status: function () { return { status: state.status, stamp: state.stamp, sha: state.sha }; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
