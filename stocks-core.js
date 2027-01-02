/* ============================================================
   나만의 기록 — 📈 주식 탭 · 데이터 로직 (DOM을 쓰지 않는 순수 함수 모음)

   · 계좌: 메리츠 · 키움 · 삼성 · ISA · IRP · 연금저축 (+ 추가 가능)
   · 매매(trades) / 입출금(cashflows) / 월별 자본 스냅샷(snapshots)
   · 화면에서는 항상 '전체' 합산과 계좌별 보기를 함께 씁니다.
   ============================================================ */
(function (root) {
  'use strict';

  var APP = '나만의 주식 기록';
  var ACCOUNTS = ['메리츠', '키움', '삼성', 'ISA', 'IRP', '연금저축'];
  var ALL = '전체';
  /* 화면 위 계좌 칩은 일반계좌(증권사 3곳)를 하나로 묶어 보여 줍니다. */
  var GROUPS = { '일반계좌': ['메리츠', '키움', '삼성'] };

  /* 분야(섹터) — 원그래프가 한눈에 들어오도록 7개로 묶습니다. */
  var SECTORS = ['지수(S&P·나스닥)', '반도체', '빅테크·개별주', '배당·방어', '코인 관련', '금·원자재', '현금·단기채'];
  var DEFAULT_SECTORS = {
    /* 지수 (S&P500 · 나스닥 · 미국 대형) */
    '360200': '지수(S&P·나스닥)', '133690': '지수(S&P·나스닥)', '367380': '지수(S&P·나스닥)',
    '426030': '지수(S&P·나스닥)', '418660': '지수(S&P·나스닥)', '315930': '지수(S&P·나스닥)',
    'TQQQ': '지수(S&P·나스닥)', 'QLD': '지수(S&P·나스닥)', 'UPRO': '지수(S&P·나스닥)', 'SCHG': '지수(S&P·나스닥)',
    /* 반도체 */
    'SOXL': '반도체', '0193T0': '반도체', '0195R0': '반도체', '0181B0': '반도체', '395160': '반도체',
    '488080': '반도체', 'AVGO': '반도체', '005930': '반도체', 'NVDA': '반도체', 'TSM': '반도체', 'ASML': '반도체',
    /* 빅테크 · 개별주 */
    'GOOGL': '빅테크·개별주', 'AMZN': '빅테크·개별주', 'MSFT': '빅테크·개별주', 'AAPL': '빅테크·개별주',
    'META': '빅테크·개별주', 'TSLA': '빅테크·개별주', 'TSLL': '빅테크·개별주', 'APP': '빅테크·개별주',
    'BRK.B': '빅테크·개별주', '472170': '빅테크·개별주', 'SPCX': '빅테크·개별주',
    /* 배당 · 방어 */
    'SCHD': '배당·방어', 'O': '배당·방어', 'JEPQ': '배당·방어', '458730': '배당·방어', '458750': '배당·방어',
    '489250': '배당·방어', '402970': '배당·방어', '0025N0': '배당·방어', 'USMV': '배당·방어',
    /* 코인 관련 */
    'MSTR': '코인 관련', 'BMNR': '코인 관련', 'BMNU': '코인 관련', 'CRCL': '코인 관련', 'CONL': '코인 관련',
    /* 금 · 원자재 */
    '411060': '금·원자재', '0072R0': '금·원자재',
    /* 현금 · 단기채 */
    'SGOV': '현금·단기채', 'TLT': '현금·단기채', '305080': '현금·단기채'
  };
  var ETC_SECTOR = '기타';
  var DEFAULT_FX = 1380;          /* 달러/원 기본 환율 (설정에서 바꿀 수 있어요) */
  var SIDES = { BUY: 'buy', SELL: 'sell' };
  var CASH = { IN: 'deposit', OUT: 'withdraw' };
  /* 환전 방향: 원화→달러(krw_to_usd) · 달러→원화(usd_to_krw) */
  var FX_DIR = { TO_USD: 'krw_to_usd', TO_KRW: 'usd_to_krw' };

  /* ---------------- 작은 도우미 ---------------- */

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function newId(prefix) {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') {
      try { return root.crypto.randomUUID(); } catch (e) { /* below */ }
    }
    return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function str(v) {
    if (v === null || v === undefined) return '';
    return String(v).trim();
  }

  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = str(v).replace(/[\s,]/g, '').replace(/[₩$원]/g, '');
    if (!s) return 0;
    var n = Number(s);
    return isFinite(n) ? n : 0;
  }

  function round(n, digits) {
    var p = Math.pow(10, digits || 0);
    return Math.round((Number(n) || 0) * p) / p;
  }

  function firstOf(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return '';
  }

  /* "2026.9.17", "2026년 9월 17일", "2026-09-17T…" → "2026-09-17" */
  function toDate(v) {
    var s = str(v);
    if (!s) return '';
    var m = s.match(/(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]?\s*(\d{1,2})?/);
    if (m) {
      var y = Number(m[1]);
      var mo = m[3] ? Number(m[2]) : 1;
      var d = m[3] ? Number(m[3]) : 1;
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return y + '-' + pad(mo) + '-' + pad(d);
    }
    var t = Date.parse(s);
    if (!isNaN(t)) {
      var dt = new Date(t);
      return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
    }
    return '';
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function thisMonth() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  /* 날짜 · 월 · "2026.11" 어느 것이든 "2026-11"로 */
  function monthOf(v) {
    var s = str(v);
    if (!s) return '';
    var m = s.match(/(\d{4})\s*[-./년]\s*(\d{1,2})/);
    if (m) {
      var mo = Number(m[2]);
      if (mo >= 1 && mo <= 12) return m[1] + '-' + pad(mo);
    }
    return '';
  }

  function lastDayOfMonth(month) {
    var p = month.split('-');
    var y = Number(p[0]);
    var m = Number(p[1]);
    if (!y || !m) return 31;
    return new Date(y, m, 0).getDate();
  }

  function monthEnd(month) {
    return month + '-' + pad(lastDayOfMonth(month));
  }

  function addMonths(month, n) {
    var p = month.split('-');
    var y = Number(p[0]);
    var m = Number(p[1]) - 1 + n;
    y += Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    return y + '-' + pad(m + 1);
  }

  function monthRange(from, to) {
    var out = [];
    if (!from || !to || from > to) return out;
    var cur = from;
    var guard = 0;
    while (cur <= to && guard++ < 600) {
      out.push(cur);
      cur = addMonths(cur, 1);
    }
    return out;
  }

  function monthLabel(month) {
    if (!month) return '';
    return month.slice(0, 4) + '.' + month.slice(5, 7);
  }

  function monthLabelKo(month) {
    if (!month) return '';
    return month.slice(0, 4) + '년 ' + Number(month.slice(5, 7)) + '월';
  }

  function dayLabel(date) {
    if (!date) return '';
    return Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10));
  }

  /* ---------------- 모양 맞추기 ---------------- */

  /* 고른 칩이 가리키는 계좌 이름들. '전체'는 null(모두). */
  function accountList(filter) {
    if (!filter || filter === ALL) return null;
    if (GROUPS[filter]) return GROUPS[filter].slice();
    return [filter];
  }

  function inFilter(name, filter) {
    var list = accountList(filter);
    return !list || list.indexOf(name) >= 0;
  }

  /* 칩 순서: 전체 · 일반계좌 · 묶이지 않은 계좌들 */
  function accountFilters(accounts) {
    var out = [ALL];
    var grouped = GROUPS['일반계좌'];
    var hasGroup = (accounts || []).some(function (n) { return grouped.indexOf(n) >= 0; });
    if (hasGroup) out.push('일반계좌');
    (accounts || []).forEach(function (n) {
      if (n && grouped.indexOf(n) < 0 && out.indexOf(n) < 0) out.push(n);
    });
    return out;
  }

  function normalizeSide(v) {
    var s = str(v).toLowerCase();
    if (/매도|sell|sold|팔|out/.test(s)) return SIDES.SELL;
    return SIDES.BUY;
  }

  function normalizeCashType(v) {
    var s = str(v).toLowerCase();
    if (/출금|withdraw|인출|빼|out|-/.test(s)) return CASH.OUT;
    return CASH.IN;
  }

  function normalizeDirection(v) {
    var s = str(v).toLowerCase();
    if (/usd_to_krw|달러\s*[-→>]*\s*원|sell|매도|팔|달러매도/.test(s)) return FX_DIR.TO_KRW;
    return FX_DIR.TO_USD;
  }

  function normalizeCurrency(v) {
    var s = str(v).toUpperCase();
    if (/USD|달러|\$/.test(s)) return 'USD';
    return 'KRW';
  }

  function normalizeTrade(raw, settings) {
    if (!raw || typeof raw !== 'object') return null;
    var symbol = str(firstOf(raw, ['symbol', 'ticker', 'code', '종목코드', '티커'])).toUpperCase();
    var name = str(firstOf(raw, ['name', 'title', '종목명', '종목']));
    var date = toDate(firstOf(raw, ['date', 'tradeDate', '날짜', '거래일']));
    var account = str(firstOf(raw, ['account', '계좌']));
    var price = toNumber(firstOf(raw, ['price', '단가', '매수단가', 'avgPrice']));
    var qty = toNumber(firstOf(raw, ['qty', 'quantity', '수량', 'shares']));
    var currency = normalizeCurrency(firstOf(raw, ['currency', '통화']));
    var fx = toNumber(firstOf(raw, ['fx', 'exchangeRate', '환율']));
    if (!date || !account || (!symbol && !name) || price <= 0 || qty <= 0) return null;
    if (currency !== 'USD') fx = 1;
    if (currency === 'USD' && fx <= 0) fx = (settings && settings.usdRate) || DEFAULT_FX;
    var item = {
      id: str(firstOf(raw, ['id', '_id', 'key'])) || newId('t'),
      date: date,
      account: account,
      side: normalizeSide(firstOf(raw, ['side', 'type', '구분', '매매'])),
      symbol: symbol,
      name: name,
      currency: currency,
      price: price,
      qty: qty,
      fx: fx,
      memo: str(firstOf(raw, ['memo', 'note', '메모', '비고'])),
      createdAt: str(firstOf(raw, ['createdAt', 'created'])) || new Date().toISOString(),
      updatedAt: str(firstOf(raw, ['updatedAt', 'modified'])) || new Date().toISOString()
    };
    if (item.side === SIDES.SELL && toNumber(raw.fee) > 0) item.fee = toNumber(raw.fee);
    if (raw.fee !== undefined && toNumber(raw.fee) > 0) item.fee = toNumber(raw.fee);
    return item;
  }

  function normalizeCashflow(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var date = toDate(firstOf(raw, ['date', '날짜', '입금일']));
    var account = str(firstOf(raw, ['account', '계좌']));
    var amount = Math.abs(toNumber(firstOf(raw, ['amount', '금액', 'value'])));
    if (!date || !account || amount <= 0) return null;
    return {
      id: str(firstOf(raw, ['id', '_id', 'key'])) || newId('c'),
      date: date,
      account: account,
      type: normalizeCashType(firstOf(raw, ['type', '구분', 'kind'])),
      amount: amount,
      memo: str(firstOf(raw, ['memo', 'note', '메모', '비고'])),
      createdAt: str(firstOf(raw, ['createdAt', 'created'])) || new Date().toISOString(),
      updatedAt: str(firstOf(raw, ['updatedAt', 'modified'])) || new Date().toISOString()
    };
  }

  /* 환전 한 건. 원화·달러·환율 중 둘만 있어도 나머지를 계산해 채웁니다. */
  function normalizeExchange(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var date = toDate(firstOf(raw, ['date', '날짜', '환전일']));
    var account = str(firstOf(raw, ['account', '계좌']));
    var krw = Math.round(toNumber(firstOf(raw, ['krwAmount', 'krw', '원화', 'amountKrw'])));
    var usd = round(toNumber(firstOf(raw, ['usdAmount', 'usd', '달러', 'amountUsd'])), 2);
    var rate = round(toNumber(firstOf(raw, ['rate', 'fx', '환율', 'exchangeRate'])), 2);
    if (!date || !account) return null;
    if (!rate && krw > 0 && usd > 0) rate = round(krw / usd, 2);
    if (!usd && krw > 0 && rate > 0) usd = round(krw / rate, 2);
    if (!krw && usd > 0 && rate > 0) krw = Math.round(usd * rate);
    if (!(krw > 0 && usd > 0)) return null;
    if (!(rate > 0)) rate = round(krw / usd, 2);
    return {
      id: str(firstOf(raw, ['id', '_id', 'key'])) || newId('x'),
      date: date,
      account: account,
      direction: normalizeDirection(firstOf(raw, ['direction', 'dir', '방향', '구분'])),
      krwAmount: krw,
      usdAmount: usd,
      rate: rate,
      memo: str(firstOf(raw, ['memo', 'note', '메모', '비고'])),
      createdAt: str(firstOf(raw, ['createdAt', 'created'])) || new Date().toISOString(),
      updatedAt: str(firstOf(raw, ['updatedAt', 'modified'])) || new Date().toISOString()
    };
  }

  /* ---------------- 배당(분배금) ---------------- */

  /* 배당 한 건. 세전·세금·세후 중 둘만 적어도 나머지를 계산합니다.
     원화 배당은 적은 값이 곧 원화, 달러 배당은 적용 환율(fx)로 원화(netKrw)를 계산합니다.
     cashIncluded는 그 배당이 이미 스냅샷 예수금에 들어 있다는 표시로,
     앱이 총자본에 다시 더하지 않게 합니다(2026-12-04 JEPQ처럼 손으로 넣은 경우). */
  function normalizeDividend(raw, settings) {
    if (!raw || typeof raw !== 'object') return null;
    var date = toDate(firstOf(raw, ['date', '날짜', '지급일', 'payDate']));
    var account = str(firstOf(raw, ['account', '계좌']));
    if (!date || !account) return null;
    var currency = normalizeCurrency(firstOf(raw, ['currency', '통화']));
    var gross = round(toNumber(firstOf(raw, ['gross', 'preTax', '세전', 'grossAmount'])), 2);
    var tax = round(toNumber(firstOf(raw, ['tax', '세금', 'taxAmount'])), 2);
    var net = round(toNumber(firstOf(raw, ['net', 'afterTax', '세후', 'netAmount'])), 2);
    if (tax < 0) tax = 0;
    if (!(net > 0) && gross > 0) net = round(gross - tax, 2);
    if (!(gross > 0) && net > 0) gross = round(net + tax, 2);
    if (!(net > 0)) return null;
    if (!(gross > 0)) gross = net;

    var fx = round(toNumber(firstOf(raw, ['fx', 'rate', '환율', 'exchangeRate'])), 2);
    var netKrw = Math.round(toNumber(firstOf(raw, ['netKrw', 'krwKrw', '원화세후'])));
    if (currency === 'USD') {
      if (!(fx > 0)) fx = (settings && settings.usdRate) || DEFAULT_FX;
      if (!netKrw) netKrw = Math.round(net * fx);
    } else {
      gross = Math.round(gross);
      tax = Math.round(tax);
      net = Math.round(net);
      fx = 0;
      netKrw = net;
    }

    return {
      id: str(firstOf(raw, ['id', '_id', 'key'])) || newId('d'),
      date: date,
      account: account,
      symbol: str(firstOf(raw, ['symbol', 'ticker', '티커', '종목코드'])).toUpperCase(),
      name: str(firstOf(raw, ['name', '종목명', '종목'])),
      currency: currency,
      gross: gross,
      tax: tax,
      net: net,
      fx: fx,
      netKrw: netKrw,
      cashIncluded: firstOf(raw, ['cashIncluded', 'inCash', 'applied']) === true,
      memo: str(firstOf(raw, ['memo', 'note', '메모', '비고'])),
      createdAt: str(firstOf(raw, ['createdAt', 'created'])) || new Date().toISOString(),
      updatedAt: str(firstOf(raw, ['updatedAt', 'modified'])) || new Date().toISOString()
    };
  }

  function normalizeSnapshot(raw, accounts) {
    if (!raw || typeof raw !== 'object') return null;
    var month = monthOf(firstOf(raw, ['month', '월', 'date']));
    if (!month) return null;
    var mode = str(raw.mode) === 'total' ? 'total' : 'accounts';
    var map = {};
    var src = raw.accounts && typeof raw.accounts === 'object' ? raw.accounts : {};
    Object.keys(src).forEach(function (name) {
      var v = src[name] || {};
      var value = toNumber(firstOf(v, ['value', '평가금', '평가금액', 'eval']));
      var cash = toNumber(firstOf(v, ['cash', '현금', '예수금']));
      if (value || cash) map[name] = { value: value, cash: cash };
    });
    var total = toNumber(raw.total);
    var cash = toNumber(raw.cash);
    if (mode === 'accounts') {
      total = 0; cash = 0;
      Object.keys(map).forEach(function (k) { total += map[k].value + map[k].cash; cash += map[k].cash; });
    } else {
      if (!total && !cash) {
        /* 총액도 비어 있으면 계좌별 합계로 되돌립니다. */
        var sum = 0, csum = 0;
        Object.keys(map).forEach(function (k) { sum += map[k].value + map[k].cash; csum += map[k].cash; });
        if (sum) { mode = 'accounts'; total = sum; cash = csum; }
      }
    }
    if (!total && !cash && !Object.keys(map).length) return null;
    return {
      month: month,
      mode: mode,
      accounts: map,
      total: total,
      cash: cash,
      memo: str(raw.memo),
      createdAt: str(raw.createdAt) || new Date().toISOString(),
      updatedAt: str(raw.updatedAt) || new Date().toISOString()
    };
  }

  /* ---------------- 월별 실현손익 (일반계좌) ---------------- */

  /* 한 달치 실현손익. usd·krw는 그 달에 실현한 손익, taxKrw는 그 달에 낸 양도세(선택). */
  function normalizePnl(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var month = monthOf(firstOf(raw, ['month', '월', 'date', '날짜', '기준월']));
    if (!month) return null;
    var item = {
      id: str(firstOf(raw, ['id', '_id', 'key'])) || ('pnl-' + month),
      month: month,
      usd: round(toNumber(firstOf(raw, ['usd', '달러', '달러손익', 'usdPnl'])), 2),
      krw: Math.round(toNumber(firstOf(raw, ['krw', '원화', '원화손익', 'krwPnl']))),
      taxKrw: Math.round(toNumber(firstOf(raw, ['taxKrw', '양도세', 'tax']))),
      memo: str(firstOf(raw, ['memo', 'note', '메모', '비고'])),
      createdAt: str(firstOf(raw, ['createdAt', 'created'])) || new Date().toISOString(),
      updatedAt: str(firstOf(raw, ['updatedAt', 'modified'])) || new Date().toISOString()
    };
    return item;
  }

  /* 연도별 세금·합계(시트에 적힌 값). 없으면 달별 합으로 계산합니다. */
  function normalizePnlYear(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var year = Number(firstOf(raw, ['year', '연도', 'y']));
    if (!(year >= 1990 && year <= 2200)) return null;
    return {
      year: String(year),
      sumUsd: round(toNumber(raw.sumUsd), 2),
      sumKrw: Math.round(toNumber(raw.sumKrw)),
      taxUsd: round(toNumber(raw.taxUsd), 2),
      taxKrw: Math.round(toNumber(raw.taxKrw)),
      netUsd: round(toNumber(raw.netUsd), 2),
      netKrw: Math.round(toNumber(raw.netKrw)),
      refTaxKrw: Math.round(toNumber(raw.refTaxKrw)),
      refGrossKrw: Math.round(toNumber(raw.refGrossKrw)),
      refNetKrw: Math.round(toNumber(raw.refNetKrw)),
      updatedAt: str(raw.updatedAt) || new Date().toISOString()
    };
  }

  function normalizePnlMeta(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    return {
      fx: toNumber(raw.fx) > 0 ? toNumber(raw.fx) : 0,
      actualKrw: Math.round(toNumber(raw.actualKrw)),
      asOf: monthOf(raw.asOf) || '',
      note: str(raw.note),
      updatedAt: str(raw.updatedAt) || new Date().toISOString()
    };
  }

  /* ---------------- 분야(섹터) ---------------- */

  function sectorsOf(data) {
    return (data && data.sectors) || {};
  }

  function sectorOf(data, symbol) {
    var key = str(symbol).toUpperCase();
    if (!key) return ETC_SECTOR;
    var own = sectorsOf(data);
    if (own[key]) return own[key];
    if (DEFAULT_SECTORS[key]) return DEFAULT_SECTORS[key];
    return ETC_SECTOR;
  }

  function normalizeSectors(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (k) {
      var sym = str(k).toUpperCase();
      var val = str(raw[k]);
      if (sym && val) out[sym] = val;
    });
    return out;
  }

  /* 분야별 금액 + 예수금 비중
     opts.amountOf(h)를 주면 그 금액(예: 현재가 평가금액)으로 셉니다. */
  function sectorBreakdown(data, account, opts) {
    opts = opts || {};
    var map = {};
    function bucket(name) {
      if (!map[name]) map[name] = { sector: name, amount: 0, symbols: [] };
      return map[name];
    }
    holdings(data, account).forEach(function (h) {
      var sym = h.symbol || h.name;
      var b = bucket(sectorOf(data, sym));
      b.amount += typeof opts.amountOf === 'function' ? (Number(opts.amountOf(h)) || 0) : h.costKRW;
      if (b.symbols.indexOf(sym) < 0) b.symbols.push(sym);
    });
    var snaps = (data && data.snapshots) || [];
    var cash = 0;
    if (snaps.length) {
      var totals = snapshotTotals(snaps[snaps.length - 1], account, data);
      if (totals) cash = totals.cash || 0;
    }
    if (cash > 0) bucket('현금·단기채').amount += cash;

    var list = Object.keys(map).map(function (k) { return map[k]; });
    var total = list.reduce(function (s, x) { return s + x.amount; }, 0);
    list.forEach(function (x) {
      x.pct = total ? (x.amount / total) * 100 : 0;
      x.count = x.symbols.length;
    });
    list.sort(function (a, b) { return b.amount - a.amount; });
    return { list: list, total: total, cash: cash, cost: total - cash };
  }

  function emptyData() {
    return {
      app: APP,
      version: 1,
      updatedAt: new Date().toISOString(),
      accounts: ACCOUNTS.slice(),
      settings: { usdRate: DEFAULT_FX },
      trades: [],
      cashflows: [],
      exchanges: [],
      dividends: [],
      snapshots: [],
      realizedPnl: [],
      realizedYears: [],
      realizedMeta: normalizePnlMeta(null),
      sectors: {},
      deleted: { trades: {}, cashflows: {}, exchanges: {}, dividends: {}, snapshots: {}, realizedPnl: {}, realizedYears: {} }
    };
  }

  function uniqueAccounts(list, extra) {
    var out = [];
    var seen = {};
    function add(name) {
      name = str(name);
      if (!name || seen[name]) return;
      seen[name] = true;
      out.push(name);
    }
    ACCOUNTS.forEach(add);
    (list || []).forEach(add);
    (extra || []).forEach(add);
    return out;
  }

  function normalizeDeleted(raw) {
    var out = { trades: {}, cashflows: {}, exchanges: {}, dividends: {}, snapshots: {}, realizedPnl: {}, realizedYears: {} };
    raw = raw && typeof raw === 'object' ? raw : {};
    ['trades', 'cashflows', 'exchanges', 'dividends', 'snapshots', 'realizedPnl', 'realizedYears'].forEach(function (k) {
      var src = raw[k];
      if (Array.isArray(src)) {
        src.forEach(function (id) { if (id) out[k][str(id)] = new Date().toISOString(); });
      } else if (src && typeof src === 'object') {
        Object.keys(src).forEach(function (id) { out[k][id] = str(src[id]) || new Date().toISOString(); });
      }
    });
    return out;
  }

  function normalizeData(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var settings = {
      usdRate: toNumber(raw.settings && raw.settings.usdRate) > 0 ? toNumber(raw.settings.usdRate) : DEFAULT_FX
    };
    var trades = [];
    var seenT = {};
    (Array.isArray(raw.trades) ? raw.trades : []).forEach(function (t) {
      var item = normalizeTrade(t, settings);
      if (!item || seenT[item.id]) return;
      seenT[item.id] = true;
      trades.push(item);
    });
    var cashflows = [];
    var seenC = {};
    (Array.isArray(raw.cashflows) ? raw.cashflows : []).forEach(function (c) {
      var item = normalizeCashflow(c);
      if (!item || seenC[item.id]) return;
      seenC[item.id] = true;
      cashflows.push(item);
    });
    var exchanges = [];
    var seenX = {};
    (Array.isArray(raw.exchanges) ? raw.exchanges : []).forEach(function (x) {
      var item = normalizeExchange(x);
      if (!item || seenX[item.id]) return;
      seenX[item.id] = true;
      exchanges.push(item);
    });
    var accountNames = [];
    trades.forEach(function (t) { accountNames.push(t.account); });
    cashflows.forEach(function (c) { accountNames.push(c.account); });
    exchanges.forEach(function (x) { accountNames.push(x.account); });
    var dividends = [];
    var seenD = {};
    (Array.isArray(raw.dividends) ? raw.dividends : []).forEach(function (d) {
      var item = normalizeDividend(d, settings);
      if (!item || seenD[item.id]) return;
      seenD[item.id] = true;
      dividends.push(item);
    });
    dividends.forEach(function (d) { accountNames.push(d.account); });
    var snapshots = [];
    var seenS = {};
    (Array.isArray(raw.snapshots) ? raw.snapshots : []).forEach(function (s) {
      var item = normalizeSnapshot(s, accountNames);
      if (!item || seenS[item.month]) return;
      seenS[item.month] = true;
      snapshots.push(item);
    });
    snapshots.sort(function (a, b) { return a.month < b.month ? -1 : 1; });
    if (snapshots.length) snapshots.forEach(function (s) { Object.keys(s.accounts).forEach(function (n) { accountNames.push(n); }); });

    var realizedPnl = [];
    var seenPnlId = {};
    var seenPnlMonth = {};
    (Array.isArray(raw.realizedPnl) ? raw.realizedPnl : []).forEach(function (p) {
      var item = normalizePnl(p);
      if (!item || seenPnlId[item.id] || seenPnlMonth[item.month]) return;
      seenPnlId[item.id] = true;
      seenPnlMonth[item.month] = true;
      realizedPnl.push(item);
    });
    realizedPnl.sort(function (a, b) { return a.month < b.month ? -1 : 1; });

    var realizedYears = [];
    var seenYear = {};
    (Array.isArray(raw.realizedYears) ? raw.realizedYears : []).forEach(function (y) {
      var item = normalizePnlYear(y);
      if (!item || seenYear[item.year]) return;
      seenYear[item.year] = true;
      realizedYears.push(item);
    });
    realizedYears.sort(function (a, b) { return a.year < b.year ? -1 : 1; });

    return {
      app: APP,
      version: 1,
      updatedAt: str(raw.updatedAt) || new Date().toISOString(),
      accounts: uniqueAccounts(Array.isArray(raw.accounts) ? raw.accounts : [], accountNames),
      settings: settings,
      trades: trades,
      cashflows: cashflows,
      exchanges: exchanges,
      dividends: dividends,
      snapshots: snapshots,
      realizedPnl: realizedPnl,
      realizedYears: realizedYears,
      realizedMeta: normalizePnlMeta(raw.realizedMeta),
      sectors: normalizeSectors(raw.sectors),
      deleted: normalizeDeleted(raw.deleted)
    };
  }

  function stamp(item) {
    var copy = {};
    Object.keys(item).forEach(function (k) { copy[k] = item[k]; });
    copy.updatedAt = new Date().toISOString();
    if (!copy.createdAt) copy.createdAt = copy.updatedAt;
    return copy;
  }

  function timeOf(item) {
    if (!item) return 0;
    var t = Date.parse(str(item.updatedAt || item.createdAt));
    return isNaN(t) ? 0 : t;
  }

  /* ---------------- 보유 · 거래 계산 ---------------- */

  function tradesOf(data, account) {
    var list = (data && data.trades) || [];
    if (account && account !== ALL) list = list.filter(function (t) { return inFilter(t.account, account); });
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      var ta = timeOf(a), tb = timeOf(b);
      if (ta !== tb) return tb - ta;
      return String(a.id) < String(b.id) ? 1 : -1;
    });
  }

  function tradesChronological(data, account) {
    return tradesOf(data, account).slice().reverse();
  }

  /* 매수·매도를 날짜 순서로 따라가며 계좌·종목별 보유 현황을 만듭니다.
     · 평균 매수단가는 통화 그대로(USD는 달러) 계산하고,
     · 매수금액(원)은 거래 때 적은 환율(fx)로 계산한 원화 원가입니다. */
  function holdings(data, account) {
    var map = {};
    var order = [];
    tradesChronological(data, account).forEach(function (t) {
      var key = t.account + '|' + t.currency + '|' + (t.symbol || t.name);
      if (!map[key]) {
        map[key] = {
          key: key,
          account: t.account,
          currency: t.currency,
          symbol: t.symbol,
          name: t.name,
          qty: 0,
          nativeCost: 0,
          krwCost: 0,
          firstDate: t.date,
          lastDate: t.date
        };
        order.push(key);
      }
      var h = map[key];
      h.lastDate = t.date;
      if (t.symbol && !h.symbol) h.symbol = t.symbol;
      if (t.name && !h.name) h.name = t.name;
      var qty = t.qty;
      if (t.side === SIDES.SELL) qty = -qty;
      if (qty > 0) {
        h.qty += qty;
        h.nativeCost += t.price * qty;
        h.krwCost += t.price * qty * (t.currency === 'USD' ? (t.fx || 1) : 1);
      } else if (h.qty > 0) {
        var sell = Math.min(h.qty, -qty);
        var avgNative = h.nativeCost / h.qty;
        var avgKrw = h.krwCost / h.qty;
        h.qty -= sell;
        h.nativeCost -= avgNative * sell;
        h.krwCost -= avgKrw * sell;
      }
      if (h.qty <= 0) {
        h.qty = 0;
        h.nativeCost = 0;
        h.krwCost = 0;
      }
    });
    return order.map(function (k) { return map[k]; })
      .filter(function (h) { return h.qty > 0; })
      .map(function (h) {
        h.avgNative = h.qty ? h.nativeCost / h.qty : 0;
        h.avgKrw = h.qty ? h.krwCost / h.qty : 0;
        h.costKRW = h.krwCost;
        return h;
      })
      .sort(function (a, b) { return b.costKRW - a.costKRW; });
  }

  function holdingsCost(data, account) {
    return holdings(data, account).reduce(function (sum, h) { return sum + h.costKRW; }, 0);
  }

  /* ---------------- 현재가 시세 반영 ---------------- */

  /* quotes: { fx, prices: { SYM: { p, cur, prev, pct } }, fetchedAt } */
  function quoteKey(sym) { return str(sym).trim().toUpperCase(); }

  function quotePrice(quotes, symbol) {
    if (!quotes || !quotes.prices) return null;
    var q = quotes.prices[quoteKey(symbol)];
    if (!q) return null;
    var p = Number(q.p);
    return p > 0 ? q : null;
  }

  /* 달러/원: 실시간 환율 → 설정값 → 기본값 */
  function quoteFx(data, quotes) {
    if (quotes && Number(quotes.fx) > 0) return Number(quotes.fx);
    var set = data && data.settings ? Number(data.settings.usdRate) : 0;
    return set > 0 ? set : DEFAULT_FX;
  }

  /* 보유 한 줄의 현재가 평가금액(원). 시세가 없으면 매수금액. */
  function holdingValue(h, quotes, data) {
    var q = quotePrice(quotes, h.symbol || h.name);
    if (!q) return h.costKRW;
    var fx = h.currency === 'USD' ? quoteFx(data, quotes) : 1;
    return h.qty * Number(q.p) * fx;
  }

  /* 현재가 기준 평가: 보유 종목 평가금액 + 최근 스냅샷 예수금 */
  function valuate(data, account, quotes) {
    var list = holdings(data, account);
    var cost = 0;
    var value = 0;
    var priced = 0;
    var missing = [];
    var symCount = 0;
    var symSeen = {};
    var symPriced = {};
    list.forEach(function (h) {
      var sym = h.symbol || h.name;
      cost += h.costKRW;
      if (!symSeen[sym]) { symSeen[sym] = true; symCount += 1; }
      if (quotePrice(quotes, sym)) {
        value += holdingValue(h, quotes, data);
        priced += 1;
        symPriced[sym] = true;
      } else {
        value += h.costKRW;
        if (missing.indexOf(sym) < 0) missing.push(sym);
      }
    });
    var cash = 0;
    var month = '';
    var snaps = (data && data.snapshots) || [];
    if (snaps.length) {
      var last = snaps[snaps.length - 1];
      month = last.month;
      var totals = snapshotTotals(last, account, data);
      if (totals) cash = totals.cash || 0;
    }
    var stockPl = value - cost;
    return {
      list: list,
      cost: cost,
      value: value,
      cash: cash,
      total: value + cash,
      priced: priced,
      count: list.length,
      symbols: symCount,
      pricedSymbols: Object.keys(symPriced).length,
      missing: missing,
      stockPl: stockPl,
      stockPct: cost ? (stockPl / cost) * 100 : null,
      fx: quoteFx(data, quotes),
      month: month,
      asOf: quotes ? quotes.fetchedAt : ''
    };
  }

  /* 매도 가능 수량(같은 계좌·통화·종목) */
  function heldQty(data, trade) {
    if (!trade) return 0;
    var list = holdings(data, trade.account);
    var key = trade.account + '|' + trade.currency + '|' + (trade.symbol || trade.name);
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === key) return list[i].qty + (trade.id && trade._editing ? trade.qty : 0);
    }
    return trade.id && trade._editing ? trade.qty : 0;
  }

  /* ---------------- 현금 입출금 ---------------- */

  /* ---------------- 환전 ---------------- */

  function exchangesOf(data, account) {
    var list = (data && data.exchanges) || [];
    if (account && account !== ALL) list = list.filter(function (x) { return inFilter(x.account, account); });
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      var ta = timeOf(a), tb = timeOf(b);
      if (ta !== tb) return tb - ta;
      return String(a.id) < String(b.id) ? 1 : -1;
    });
  }

  /* 원→달러로 산 달러·원화, 달러→원으로 판 달러·원화, 순 환전 달러·순 투입 원화,
     평균 환전 환율(원→달러 매수 총 원화 ÷ 총 달러). */
  function exchangeSummary(data, account) {
    var out = {
      count: 0, buys: 0, sells: 0,
      buyUsd: 0, buyKrw: 0, sellUsd: 0, sellKrw: 0,
      netUsd: 0, netKrw: 0, avgRate: 0
    };
    exchangesOf(data, account).forEach(function (x) {
      out.count += 1;
      if (x.direction === FX_DIR.TO_KRW) {
        out.sells += 1;
        out.sellUsd += x.usdAmount;
        out.sellKrw += x.krwAmount;
      } else {
        out.buys += 1;
        out.buyUsd += x.usdAmount;
        out.buyKrw += x.krwAmount;
      }
    });
    out.buyUsd = round(out.buyUsd, 2);
    out.sellUsd = round(out.sellUsd, 2);
    out.buyKrw = Math.round(out.buyKrw);
    out.sellKrw = Math.round(out.sellKrw);
    out.netUsd = round(out.buyUsd - out.sellUsd, 2);
    out.netKrw = out.buyKrw - out.sellKrw;
    out.avgRate = out.buyUsd > 0 ? round(out.buyKrw / out.buyUsd, 2) : 0;
    return out;
  }

  /* ---------------- 배당(분배금) ---------------- */

  function dividendsOf(data, account) {
    var list = (data && data.dividends) || [];
    if (account && account !== ALL) list = list.filter(function (d) { return inFilter(d.account, account); });
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      var ta = timeOf(a), tb = timeOf(b);
      if (ta !== tb) return tb - ta;
      return String(a.id) < String(b.id) ? 1 : -1;
    });
  }

  /* 아직 스냅샷 예수금에 들어가지 않은 배당 — 가장 최근 스냅샷 달 말일 뒤에
     지급된, cashIncluded가 아닌 배당의 세후 원화 합계. 이 금액은 예수금과
     총자본에 더해서 보여 줍니다(배당은 인출하지 않고 예수금으로 들어오니까). */
  function dividendCashKrw(data, account, snap) {
    if (!data) return 0;
    var cut = snap ? monthEnd(snap.month) : '';
    var sum = 0;
    ((data && data.dividends) || []).forEach(function (d) {
      if (!d || d.cashIncluded) return;
      if (cut && d.date <= cut) return;
      if (account && account !== ALL && !inFilter(d.account, account)) return;
      sum += toNumber(d.netKrw);
    });
    return Math.round(sum);
  }

  /* 누적·올해·이번 달 세후 배당금과 월별·연도별 합계 */
  function dividendStats(data, account) {
    var list = dividendsOf(data, account);
    var thisM = thisMonth();
    var thisY = thisM.slice(0, 4);
    var snaps = (data && data.snapshots) || [];
    var out = {
      count: list.length,
      netKrw: 0, grossKrw: 0, taxKrw: 0,
      netUsd: 0, grossUsd: 0, taxUsd: 0, usdCount: 0,
      year: thisY, yearKrw: 0, yearUsd: 0,
      month: thisM, monthKrw: 0, monthUsd: 0,
      cashKrw: dividendCashKrw(data, account, snaps.length ? snaps[snaps.length - 1] : null),
      byMonth: {}, months: [], years: [], lastDate: ''
    };
    var yearMap = {};
    list.forEach(function (d) {
      var krw = toNumber(d.netKrw);
      var usd = d.currency === 'USD' ? toNumber(d.net) : 0;
      out.netKrw += krw;
      if (toNumber(d.tax) > 0) {
        out.grossKrw += d.currency === 'USD' ? Math.round(toNumber(d.gross) * toNumber(d.fx)) : toNumber(d.gross);
        out.taxKrw += d.currency === 'USD' ? Math.round(toNumber(d.tax) * toNumber(d.fx)) : toNumber(d.tax);
      }
      if (d.currency === 'USD') {
        out.netUsd += toNumber(d.net);
        if (toNumber(d.tax) > 0) {
          out.grossUsd += toNumber(d.gross);
          out.taxUsd += toNumber(d.tax);
        }
        out.usdCount += 1;
      }
      var m = d.date.slice(0, 7);
      if (!out.byMonth[m]) {
        out.byMonth[m] = { month: m, netKrw: 0, netUsd: 0, count: 0 };
        out.months.push(m);
      }
      out.byMonth[m].netKrw += krw;
      out.byMonth[m].netUsd += usd;
      out.byMonth[m].count += 1;
      if (m.slice(0, 4) === thisY) { out.yearKrw += krw; out.yearUsd += usd; }
      if (m === thisM) { out.monthKrw += krw; out.monthUsd += usd; }
      if (!out.lastDate || d.date > out.lastDate) out.lastDate = d.date;

      var y = m.slice(0, 4);
      if (!yearMap[y]) { yearMap[y] = { year: y, count: 0, netKrw: 0, netUsd: 0 }; out.years.push(yearMap[y]); }
      yearMap[y].count += 1;
      yearMap[y].netKrw += krw;
      yearMap[y].netUsd += usd;
    });
    out.months.sort();
    out.years.sort(function (a, b) { return a.year < b.year ? 1 : -1; });
    out.years.forEach(function (y) { y.netUsd = round(y.netUsd, 2); y.netKrw = Math.round(y.netKrw); });
    ['netKrw', 'grossKrw', 'taxKrw', 'yearKrw', 'monthKrw'].forEach(function (k) { out[k] = Math.round(out[k]); });
    ['netUsd', 'grossUsd', 'taxUsd', 'yearUsd', 'monthUsd'].forEach(function (k) { out[k] = round(out[k], 2); });
    Object.keys(out.byMonth).forEach(function (m) {
      out.byMonth[m].netKrw = Math.round(out.byMonth[m].netKrw);
      out.byMonth[m].netUsd = round(out.byMonth[m].netUsd, 2);
    });
    return out;
  }

  function cashflowsOf(data, account) {
    var list = (data && data.cashflows) || [];
    if (account && account !== ALL) list = list.filter(function (c) { return inFilter(c.account, account); });
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      var ta = timeOf(a), tb = timeOf(b);
      if (ta !== tb) return tb - ta;
      return String(a.id) < String(b.id) ? 1 : -1;
    });
  }

  /* 누적 순입금: through가 월이면 그 달 말일까지, 날짜면 그날까지. */
  function netDeposits(data, opts) {
    opts = opts || {};
    var through = opts.through || '';
    if (/^\d{4}-\d{2}$/.test(through)) through = monthEnd(through);
    var list = (data && data.cashflows) || [];
    var sum = 0;
    list.forEach(function (c) {
      if (opts.account && opts.account !== ALL && !inFilter(c.account, opts.account)) return;
      if (through && c.date > through) return;
      sum += c.type === CASH.OUT ? -c.amount : c.amount;
    });
    return sum;
  }

  function monthlyCashflow(data, account) {
    var map = {};
    ((data && data.cashflows) || []).forEach(function (c) {
      if (account && account !== ALL && !inFilter(c.account, account)) return;
      var m = c.date.slice(0, 7);
      if (!map[m]) map[m] = { month: m, deposit: 0, withdraw: 0, net: 0 };
      if (c.type === CASH.OUT) { map[m].withdraw += c.amount; map[m].net -= c.amount; }
      else { map[m].deposit += c.amount; map[m].net += c.amount; }
    });
    return map;
  }

  /* ---------------- 스냅샷 · 자산 시계열 ---------------- */

  function snapshotOf(data, month) {
    var list = (data && data.snapshots) || [];
    for (var i = 0; i < list.length; i++) if (list[i].month === month) return list[i];
    return null;
  }

  /* 계좌별 보기에서 총액만 적어 둔 달은 null (그 달은 계좌별로 나눌 수 없어요).
     data를 넘기면 아직 스냅샷에 없는 배당금을 예수금에 더해 계산합니다. */
  function snapshotTotals(snap, account, data) {
    if (!snap) return null;
    var extra = data ? dividendCashKrw(data, account, snap) : 0;
    if (account && account !== ALL) {
      if (snap.mode !== 'accounts') return null;
      var list = accountList(account);
      var value = 0;
      var cash = 0;
      var found = false;
      list.forEach(function (name) {
        var a = snap.accounts[name];
        if (!a) return;
        found = true;
        value += a.value || 0;
        cash += a.cash || 0;
      });
      if (!found) return { value: 0, cash: extra, total: extra };
      return { value: value, cash: cash + extra, total: value + cash + extra };
    }
    return {
      value: (snap.total || 0) - (snap.cash || 0),
      cash: (snap.cash || 0) + extra,
      total: (snap.total || 0) + extra
    };
  }

  function series(data, account) {
    var snaps = (data && data.snapshots) || [];
    var rows = [];
    var lastIdx = snaps.length - 1;
    snaps.forEach(function (s, i) {
      /* 아직 스냅샷 예수금에 들어가지 않은 배당은 가장 최근 스냅샷에만 더해요.
         뒤에 새 스냅샷이 생기면 그 달까지의 배당은 새 스냅샷 값에 들어가 있으므로
         지난달 그래프에는 다시 더하지 않아 두 달에 겹쳐 오르지 않게 합니다. */
      var totals = snapshotTotals(s, account, i === lastIdx ? data : null);
      rows.push({ month: s.month, total: totals ? totals.total : null, cash: totals ? totals.cash : null });
    });
    var prev = null;
    return rows.map(function (r) {
      var monthNet = monthlyCashflow(data, account)[r.month];
      var net = monthNet ? monthNet.net : 0;
      var change = r.total !== null && prev !== null ? r.total - prev : null;
      var investing = change !== null ? change - net : null;
      var row = {
        month: r.month,
        total: r.total,
        cash: r.cash,
        netMonth: net,
        cumulative: netDeposits(data, { account: account, through: r.month }),
        change: change,
        investing: investing
      };
      if (r.total !== null) prev = r.total;
      return row;
    });
  }

  function summary(data, account) {
    var rows = series(data, account);
    var last = null;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].total !== null) { last = rows[i]; break; }
    }
    var after = 0;
    if (last) {
      ((data && data.cashflows) || []).forEach(function (c) {
        if (account && account !== ALL && !inFilter(c.account, account)) return;
        if (c.date.slice(0, 7) > last.month) after += c.type === CASH.OUT ? -c.amount : c.amount;
      });
    }
    var cumulative = last ? last.cumulative : netDeposits(data, { account: account });
    var total = last ? last.total : null;
    var pl = total === null ? null : total - cumulative;
    return {
      month: last ? last.month : '',
      total: total,
      cash: last ? last.cash : 0,
      cumulative: cumulative,
      pl: pl,
      returnPct: (pl !== null && cumulative) ? (pl / Math.abs(cumulative)) * 100 : null,
      pendingFlows: after,
      months: rows.length,
      hasSnapshot: !!last
    };
  }

  /* ---------------- 실현손익 계산 ---------------- */

  function pnlRows(data) {
    return ((data && data.realizedPnl) || []).slice().sort(function (a, b) {
      if (a.month !== b.month) return a.month < b.month ? 1 : -1;
      return String(a.id) < String(b.id) ? 1 : -1;
    });
  }

  function pnlYearRecord(data, year) {
    var list = (data && data.realizedYears) || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].year) === String(year)) return list[i];
    return null;
  }

  /* 연도별 묶음(최근 연도 먼저). 세전은 달별 합, 세금·실수입은 연도 기록이 있으면 그 값을 씁니다.
     달별 기록을 고쳐 합이 시트 값과 달라지면 계산값으로 돌아갑니다. */
  function pnlSummary(data) {
    var fx = toNumber(data && data.realizedMeta && data.realizedMeta.fx);
    var map = {};
    pnlRows(data).forEach(function (r) {
      var y = r.month.slice(0, 4);
      if (!map[y]) map[y] = { year: y, months: [], sumUsd: 0, sumKrw: 0, taxPaidKrw: 0 };
      var g = map[y];
      g.months.push(r);
      g.sumUsd += r.usd;
      g.sumKrw += r.krw;
      g.taxPaidKrw += (r.taxKrw || 0);
    });
    ((data && data.realizedYears) || []).forEach(function (rec) {
      if (!map[rec.year]) map[rec.year] = { year: rec.year, months: [], sumUsd: 0, sumKrw: 0, taxPaidKrw: 0 };
    });
    return Object.keys(map).sort().reverse().map(function (y) {
      var g = map[y];
      var rec = pnlYearRecord(data, y);
      var calcUsd = round(g.sumUsd, 2);
      var calcKrw = Math.round(g.sumKrw);
      var unchanged = !!rec && Math.abs(rec.sumKrw - calcKrw) <= 5;
      g.sumUsd = unchanged && rec.sumUsd ? rec.sumUsd : calcUsd;
      g.sumKrw = unchanged && rec.sumKrw ? rec.sumKrw : calcKrw;
      g.taxUsd = rec ? rec.taxUsd : 0;
      g.taxKrw = rec ? rec.taxKrw : 0;
      g.hasTax = !!rec;
      g.netUsd = round(g.sumUsd - g.taxUsd, 2);
      if (unchanged && typeof rec.netKrw === 'number') g.netKrw = rec.netKrw;
      else g.netKrw = fx ? Math.round(g.netUsd * fx) : Math.round(g.sumKrw - g.taxKrw);
      g.sumUsdSheet = rec ? rec.sumUsd : null;
      g.sumKrwSheet = rec ? rec.sumKrw : null;
      g.refTaxKrw = rec ? rec.refTaxKrw : 0;
      g.refGrossKrw = rec ? rec.refGrossKrw : 0;
      g.refNetKrw = rec ? rec.refNetKrw : 0;
      g.count = g.months.length;
      return g;
    });
  }

  /* 누적 실제실현손익 — 시트에 적힌 기준값 + 그 뒤에 추가된 달의 원화 손익. */
  function pnlTotal(data) {
    var meta = (data && data.realizedMeta) || {};
    var base = toNumber(meta.actualKrw);
    if (!base) {
      return ((data && data.realizedPnl) || []).reduce(function (s, r) { return s + r.krw; }, 0);
    }
    var asOf = meta.asOf || '';
    if (!asOf) return base;
    ((data && data.realizedPnl) || []).forEach(function (r) { if (r.month > asOf) base += r.krw; });
    return base;
  }

  /* ---------------- 두 기기 합치기 ---------------- */

  function tombstoneTime(map, id) {
    var t = Date.parse(str(map && map[id]));
    return isNaN(t) ? 0 : t;
  }

  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    return timeOf(a) >= timeOf(b) ? a : b;
  }

  function mergePnlMeta(x, y) {
    var mx = x || {};
    var my = y || {};
    function rich(m) {
      return !!(toNumber(m.actualKrw) || toNumber(m.fx) || str(m.note) || str(m.asOf));
    }
    var base = rich(mx) ? mx : (rich(my) ? my : mx);
    var other = base === mx ? my : mx;
    return normalizePnlMeta({
      fx: toNumber(base.fx) || toNumber(other.fx),
      actualKrw: toNumber(base.actualKrw) || toNumber(other.actualKrw),
      asOf: base.asOf || other.asOf,
      note: base.note || other.note,
      updatedAt: base.updatedAt || other.updatedAt
    });
  }

  function mergeData(a, b) {
    var x = normalizeData(a);
    var y = normalizeData(b);
    var out = emptyData();
    out.accounts = uniqueAccounts(x.accounts, y.accounts);

    /* 설정은 이 기기 값을 우선합니다. */
    out.settings = { usdRate: x.settings.usdRate || y.settings.usdRate };

    out.deleted = { trades: {}, cashflows: {}, exchanges: {}, dividends: {}, snapshots: {}, realizedPnl: {}, realizedYears: {} };
    ['trades', 'cashflows', 'exchanges', 'dividends', 'snapshots', 'realizedPnl', 'realizedYears'].forEach(function (k) {
      var all = {};
      [x.deleted[k], y.deleted[k]].forEach(function (m) {
        Object.keys(m || {}).forEach(function (id) {
          var t = tombstoneTime(m, id);
          if (!all[id] || t > Date.parse(all[id])) all[id] = new Date(t).toISOString();
        });
      });
      out.deleted[k] = all;
    });

    function mergeList(key, idOf) {
      var map = {};
      var order = [];
      [x[key], y[key]].forEach(function (list) {
        list.forEach(function (item) {
          var id = idOf(item);
          if (!map[id]) { map[id] = item; order.push(id); return; }
          map[id] = newer(map[id], item);
        });
      });
      return order.map(function (id) { return map[id]; })
        .filter(function (item) {
          var id = idOf(item);
          var dt = tombstoneTime(out.deleted[key], id);
          return !(dt && dt >= timeOf(item));
        });
    }

    out.trades = mergeList('trades', function (t) { return t.id; });
    out.cashflows = mergeList('cashflows', function (c) { return c.id; });
    out.exchanges = mergeList('exchanges', function (x) { return x.id; });
    out.dividends = mergeList('dividends', function (d) { return d.id; });
    out.snapshots = mergeList('snapshots', function (s) { return s.month; })
      .sort(function (a, b) { return a.month < b.month ? -1 : 1; });
    out.realizedPnl = mergeList('realizedPnl', function (p) { return p.id; })
      .sort(function (a, b) { return a.month < b.month ? -1 : 1; });
    out.realizedYears = mergeList('realizedYears', function (y) { return String(y.year); })
      .sort(function (a, b) { return a.year < b.year ? -1 : 1; });
    out.realizedMeta = mergePnlMeta(x.realizedMeta, y.realizedMeta);
    out.sectors = (function () {
      var map = {};
      Object.keys(y.sectors || {}).forEach(function (k) { map[k] = y.sectors[k]; });
      Object.keys(x.sectors || {}).forEach(function (k) { map[k] = x.sectors[k]; });
      return map;
    })();

    out.updatedAt = new Date().toISOString();
    return out;
  }

  function stableData(data) {
    var d = normalizeData(data);
    function sortById(list) {
      return list.slice().sort(function (a, b) { return String(a.id) < String(b.id) ? -1 : 1; });
    }
    return {
      accounts: d.accounts,
      settings: d.settings,
      trades: sortById(d.trades),
      cashflows: sortById(d.cashflows),
      exchanges: sortById(d.exchanges),
      dividends: sortById(d.dividends),
      snapshots: d.snapshots.slice().sort(function (a, b) { return a.month < b.month ? -1 : 1; }),
      realizedPnl: d.realizedPnl.slice().sort(function (a, b) { return a.month < b.month ? -1 : 1; }),
      realizedYears: d.realizedYears.slice().sort(function (a, b) { return a.year < b.year ? -1 : 1; }),
      realizedMeta: d.realizedMeta,
      sectors: d.sectors,
      deleted: d.deleted
    };
  }

  function fingerprint(data) {
    return JSON.stringify(stableData(data));
  }

  /* ---------------- 숫자 · 글자 표시 ---------------- */

  function fmtInt(n) {
    var v = Math.round(Number(n) || 0);
    return v.toLocaleString('ko-KR');
  }

  function fmtWon(n) {
    return fmtInt(n) + '원';
  }

  /* 달러: $1,234.56 / -$1,234.56 */
  function fmtUsd(n, digits) {
    var v = Number(n) || 0;
    var d = typeof digits === 'number' ? digits : 2;
    var body = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    return (v < 0 ? '-$' : '$') + body;
  }

  /* 1억 2,851만 · 5,188만 · 3,200 처럼 짧게 */
  function fmtCompact(n) {
    var v = Math.round(Number(n) || 0);
    var sign = v < 0 ? '-' : '';
    v = Math.abs(v);
    if (v >= 1e8) {
      var eok = Math.floor(v / 1e8);
      var man = Math.round((v - eok * 1e8) / 1e4);
      if (man >= 10000) { eok += 1; man = 0; }
      if (!man) return sign + eok + '억';
      return sign + eok + '억 ' + fmtInt(man) + '만';
    }
    if (v >= 1e4) {
      var m = Math.round(v / 1e4);
      if (m >= 10000) return sign + '1억';
      return sign + fmtInt(m) + '만';
    }
    return sign + fmtInt(v);
  }

  function fmtCompactWon(n) { return fmtCompact(n) + '원'; }

  function fmtSigned(n, formatter) {
    var v = Number(n) || 0;
    var body = formatter ? formatter(Math.abs(v)) : fmtCompact(Math.abs(v));
    if (v > 0) return '+' + body;
    if (v < 0) return '-' + body;
    return body;
  }

  function fmtPct(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var d = typeof digits === 'number' ? digits : 1;
    var v = Number(n);
    var body = Math.abs(v).toFixed(d).replace(/\.0$/, '');
    if (v > 0) return '+' + body + '%';
    if (v < 0) return '-' + body + '%';
    return body + '%';
  }

  function fmtPrice(n, currency) {
    var v = Number(n) || 0;
    if (currency === 'USD') {
      var digits = Math.abs(v - Math.round(v)) > 0.0001 ? 2 : 0;
      return '$' + v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: 2 });
    }
    return fmtInt(v) + '원';
  }

  /* 소수점(더모으기) 수량은 6자리까지 그대로 보여 줍니다. 0.210405 → "0.210405" */
  function fmtQty(n) {
    var v = Number(n) || 0;
    var fractional = Math.abs(v - Math.round(v)) > 0.0000001;
    return v.toLocaleString('ko-KR', { minimumFractionDigits: 0, maximumFractionDigits: fractional ? 6 : 0 });
  }

  function fmtRate(n) {
    var v = Number(n) || 0;
    return v.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }

  /* 계좌마다 늘 같은 파스텔 색을 붙입니다. */
  var TINTS = ['mint', 'sky', 'peach', 'lavender', 'butter', 'rose'];
  function accountTint(name) {
    var h = 0;
    var s = str(name);
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return TINTS[h % TINTS.length];
  }

  var api = {
    APP: APP,
    ACCOUNTS: ACCOUNTS,
    ALL: ALL,
    GROUPS: GROUPS,
    SECTORS: SECTORS,
    ETC_SECTOR: ETC_SECTOR,
    sectorOf: sectorOf,
    sectorBreakdown: sectorBreakdown,
    normalizeSectors: normalizeSectors,
    accountList: accountList,
    inFilter: inFilter,
    accountFilters: accountFilters,
    DEFAULT_FX: DEFAULT_FX,
    SIDES: SIDES,
    CASH: CASH,
    FX_DIR: FX_DIR,
    newId: newId,
    toDate: toDate,
    todayISO: todayISO,
    thisMonth: thisMonth,
    monthOf: monthOf,
    monthEnd: monthEnd,
    monthRange: monthRange,
    monthLabel: monthLabel,
    monthLabelKo: monthLabelKo,
    dayLabel: dayLabel,
    addMonths: addMonths,
    toNumber: toNumber,
    round: round,
    emptyData: emptyData,
    normalizeData: normalizeData,
    normalizeTrade: normalizeTrade,
    normalizeCashflow: normalizeCashflow,
    normalizeExchange: normalizeExchange,
    normalizeDividend: normalizeDividend,
    normalizeSnapshot: normalizeSnapshot,
    normalizePnl: normalizePnl,
    normalizePnlYear: normalizePnlYear,
    normalizePnlMeta: normalizePnlMeta,
    stamp: stamp,
    timeOf: timeOf,
    tradesOf: tradesOf,
    holdings: holdings,
    holdingsCost: holdingsCost,
    quotePrice: quotePrice,
    quoteFx: quoteFx,
    holdingValue: holdingValue,
    valuate: valuate,
    heldQty: heldQty,
    cashflowsOf: cashflowsOf,
    exchangesOf: exchangesOf,
    exchangeSummary: exchangeSummary,
    dividendsOf: dividendsOf,
    dividendStats: dividendStats,
    dividendCashKrw: dividendCashKrw,
    netDeposits: netDeposits,
    monthlyCashflow: monthlyCashflow,
    snapshotOf: snapshotOf,
    snapshotTotals: snapshotTotals,
    series: series,
    summary: summary,
    pnlRows: pnlRows,
    pnlSummary: pnlSummary,
    pnlTotal: pnlTotal,
    pnlYearRecord: pnlYearRecord,
    mergeData: mergeData,
    fingerprint: fingerprint,
    fmtInt: fmtInt,
    fmtWon: fmtWon,
    fmtUsd: fmtUsd,
    fmtCompact: fmtCompact,
    fmtCompactWon: fmtCompactWon,
    fmtSigned: fmtSigned,
    fmtPct: fmtPct,
    fmtPrice: fmtPrice,
    fmtQty: fmtQty,
    fmtRate: fmtRate,
    accountTint: accountTint
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  root.StocksCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
