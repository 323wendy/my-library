/* ============================================================
   나만의 기록 — 주식 탭 (현재가 · 환율 조회)
   ------------------------------------------------------------
   · 한국 종목/ETF : 네이버 금융 (한 번에 여러 종목)
   · 미국 종목/ETF : 야후 파이낸스 차트
   · 환율(USD/KRW) : open.er-api.com (막히면 다른 공개 API)
   네이버와 야후는 브라우저에서 바로 부르면 CORS에 막혀서
   키 없이 GET만 열어 주는 공개 프록시를 거쳐 부릅니다.
   받아 온 시세는 localStorage에만 남기고 암호문은 건드리지 않습니다.
   ============================================================ */
(function (root) {
  'use strict';

  var CACHE_KEY = 'my-stocks:quotes';
  var VERSION = 1;
  var FRESH_MS = 15 * 60 * 1000;   /* 이보다 오래되면 화면에 '오래됨'을 붙입니다 */
  var TIMEOUT = 15000;

  /* 키가 필요 없는 공개 CORS 프록시 — 앞에서부터 차례로 시도합니다. */
  var PROXIES = ['https://proxy.cors.dev/', 'https://cors.tools/'];

  function symKey(sym) {
    return String(sym === null || sym === undefined ? '' : sym).trim().toUpperCase();
  }

  function toNum(v) {
    if (v === null || v === undefined) return null;
    var n = Number(String(v).replace(/,/g, '').trim());
    return isFinite(n) ? n : null;
  }

  function nowISO() { return new Date().toISOString(); }

  /* ---------------- 캐시 ---------------- */

  function read() {
    try {
      var raw = root.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var q = JSON.parse(raw);
      if (!q || q.v !== VERSION || !q.prices || typeof q.prices !== 'object') return null;
      if (!q.fetchedAt) return null;
      return q;
    } catch (e) { return null; }
  }

  function save(q) {
    try { root.localStorage.setItem(CACHE_KEY, JSON.stringify(q)); } catch (e) { /* noop */ }
  }

  function clear() {
    try { root.localStorage.removeItem(CACHE_KEY); } catch (e) { /* noop */ }
  }

  function ageMs(q) {
    if (!q || !q.fetchedAt) return Infinity;
    var t = new Date(q.fetchedAt).getTime();
    if (!isFinite(t)) return Infinity;
    return Math.max(0, Date.now() - t);
  }

  function isFresh(q) { return !!q && ageMs(q) <= FRESH_MS; }

  function count(q) { return q && q.prices ? Object.keys(q.prices).length : 0; }

  /* ---------------- 네트워크 ---------------- */

  async function timedFetch(url) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    try {
      return await root.fetch(url, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'follow',
        signal: ctl.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }

  /* 프록시를 거쳐 본문 텍스트를 받습니다. 한 곳이 실패하면 다음 프록시로. */
  async function viaProxy(target) {
    var last = '';
    for (var i = 0; i < PROXIES.length; i++) {
      try {
        var res = await timedFetch(PROXIES[i] + target);
        if (!res.ok) { last = 'HTTP ' + res.status; continue; }
        return await res.text();
      } catch (e) {
        last = (e && e.name === 'AbortError') ? '시간 초과' : ((e && e.message) || 'network');
      }
    }
    throw new Error(last || 'network');
  }

  async function pool(items, limit, fn) {
    var i = 0;
    async function worker() {
      while (i < items.length) {
        var k = i++;
        await fn(items[k], k);
      }
    }
    var runners = [];
    for (var w = 0; w < Math.min(limit, items.length); w++) runners.push(worker());
    await Promise.all(runners);
  }

  /* ---------------- 환율 ---------------- */

  var FX_SOURCES = [
    { name: 'open.er-api.com', url: 'https://open.er-api.com/v6/latest/USD',
      pick: function (j) { return j && j.rates ? toNum(j.rates.KRW) : null; } },
    { name: 'frankfurter', url: 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW',
      pick: function (j) { return j && j.rates ? toNum(j.rates.KRW) : null; } },
    { name: 'currency-api', url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
      pick: function (j) { return j && j.usd ? toNum(j.usd.krw) : null; } }
  ];

  async function fetchFx() {
    for (var i = 0; i < FX_SOURCES.length; i++) {
      var src = FX_SOURCES[i];
      try {
        var res = await timedFetch(src.url);
        if (!res.ok) continue;
        var rate = src.pick(await res.json());
        if (rate && rate > 0) return { rate: rate, source: src.name };
      } catch (e) { /* 다음 후보로 */ }
    }
    return null;
  }

  /* ---------------- 네이버 (한국) ---------------- */

  /* SERVICE_ITEM 응답: result.areas[0].datas[] = { cd, nv(현재가), pcv(전일 종가), cr(등락률) } */
  function parseNaverBatch(text) {
    var out = {};
    var j;
    try { j = JSON.parse(text); } catch (e) { return out; }
    var areas = (j && j.result && j.result.areas) || [];
    areas.forEach(function (a) {
      (a.datas || []).forEach(function (d) {
        var key = symKey(d && d.cd);
        var p = toNum(d && d.nv);
        if (!key || !(p > 0)) return;
        out[key] = {
          p: p,
          cur: 'KRW',
          prev: toNum(d.pcv) || toNum(d.sv) || null,
          pct: toNum(d.cr)
        };
      });
    });
    return out;
  }

  /* m.stock.naver.com/.../basic — closePrice "179,500" 같은 문자열 */
  function parseNaverBasic(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    var p = toNum(j && j.closePrice);
    if (!(p > 0)) return null;
    var prev = toNum(j.previousClose);
    var pct = toNum(j.fluctuationsRatio);
    return {
      p: p,
      cur: 'KRW',
      prev: prev,
      pct: pct !== null ? pct : (prev > 0 ? ((p - prev) / prev) * 100 : null)
    };
  }

  async function fetchKR(codes, onOne) {
    var out = {};
    if (!codes.length) return out;

    /* 1) 한 번에 여러 종목 */
    try {
      var text = await viaProxy('https://polling.finance.naver.com/api/realtime?query=SERVICE_ITEM:' + codes.join(','));
      var batch = parseNaverBatch(text);
      Object.keys(batch).forEach(function (k) { out[k] = batch[k]; });
    } catch (e) { /* 아래에서 하나씩 */ }

    /* 2) 빠진 종목은 개별 조회 */
    var miss = codes.filter(function (c) { return !out[symKey(c)]; });
    for (var i = 0; i < miss.length; i++) {
      var code = miss[i];
      try {
        var t = await viaProxy('https://m.stock.naver.com/api/stock/' + encodeURIComponent(code) + '/basic');
        var one = parseNaverBasic(t);
        if (one) out[symKey(code)] = one;
      } catch (e) { /* 실패하면 매수단가로 */ }
    }
    if (onOne) {
      codes.forEach(function (c) { onOne(symKey(c), !!out[symKey(c)]); });
    }
    return out;
  }

  /* ---------------- 야후 (미국) ---------------- */

  /* BRK.B → BRK-B */
  function yahooSymbol(sym) {
    var k = symKey(sym);
    return k.indexOf('.') >= 0 ? k.replace(/\./g, '-') : k;
  }

  function parseYahoo(text, symbol) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    var r = j && j.chart && j.chart.result && j.chart.result[0];
    if (!r) return null;
    var m = r.meta || {};
    var p = toNum(m.regularMarketPrice);
    if (!(p > 0)) return null;
    var prev = toNum(m.chartPreviousClose) || toNum(m.previousClose);
    return {
      p: p,
      cur: m.currency || 'USD',
      prev: prev,
      pct: prev > 0 ? ((p - prev) / prev) * 100 : null,
      sym: m.symbol || symbol,
      name: m.longName || m.shortName || ''
    };
  }

  async function fetchUS(symbols, onOne) {
    var out = {};
    await pool(symbols, 5, async function (sym) {
      var code = yahooSymbol(sym);
      var url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(code)
        + '?range=1d&interval=1d';
      for (var tryNo = 0; tryNo < 2; tryNo++) {
        try {
          var q = parseYahoo(await viaProxy(url), code);
          if (q) { out[symKey(sym)] = q; break; }
        } catch (e) { /* 프록시 실패 → 한 번 더 */ }
      }
      if (onOne) onOne(symKey(sym), !!out[symKey(sym)]);
    });
    return out;
  }

  /* ---------------- 전체 새로고침 ---------------- */

  /* targets: [{ symbol, currency }] */
  async function refresh(targets, opts) {
    opts = opts || {};
    var seen = {};
    var kr = [];
    var us = [];
    (targets || []).forEach(function (t) {
      var key = symKey(t && (t.symbol || t.name));
      if (!key || seen[key]) return;
      seen[key] = true;
      if (String(t.currency || '').toUpperCase() === 'USD') us.push(key);
      else kr.push(key);
    });

    var total = kr.length + us.length;
    var done = 0;
    function tick() {
      done += 1;
      if (typeof opts.onProgress === 'function') opts.onProgress(done, total);
    }

    var fxP = fetchFx();
    var krP = fetchKR(kr, function () { tick(); }).catch(function () { return {}; });
    var usP = fetchUS(us, function () { tick(); }).catch(function () { return {}; });

    var parts = await Promise.all([fxP, krP, usP]);
    var fx = parts[0];
    var prices = {};
    Object.keys(parts[1] || {}).forEach(function (k) { prices[k] = parts[1][k]; });
    Object.keys(parts[2] || {}).forEach(function (k) { prices[k] = parts[2][k]; });

    var missing = Object.keys(seen).filter(function (k) { return !prices[k]; });

    var quote = {
      v: VERSION,
      fetchedAt: nowISO(),
      fx: fx ? fx.rate : null,
      fxSource: fx ? fx.source : '',
      prices: prices,
      requested: Object.keys(seen).length,
      missing: missing,
      krCount: kr.length,
      usCount: us.length
    };
    save(quote);
    return quote;
  }

  var api = {
    CACHE_KEY: CACHE_KEY,
    FRESH_MS: FRESH_MS,
    PROXIES: PROXIES,
    read: read,
    save: save,
    clear: clear,
    ageMs: ageMs,
    isFresh: isFresh,
    count: count,
    refresh: refresh,
    fetchFx: fetchFx,
    fetchKR: fetchKR,
    fetchUS: fetchUS,
    symKey: symKey,
    yahooSymbol: yahooSymbol,
    parseNaverBatch: parseNaverBatch,
    parseNaverBasic: parseNaverBasic,
    parseYahoo: parseYahoo
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  root.StocksQuotes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
