/* ============================================================
   나만의 기록 — 🗓️ 나의 하루 (달력 탭)

   · 날짜 칸에 자판 글 · 손글씨/그림 · 스티커를 남깁니다.
   · S펜/터치로 캔버스에 그리고 색칠하고, 지우개·실행 취소·전체 지우기를 씁니다.
   · 스티커는 `😊 스티커` 버튼을 눌러 연 패널에서 고릅니다 — 캐릭터 25종(stickers/char-*.webp),
     손그림 7종(헬스 · 필테 · 생리 · 감기 · 소화불량 · 모임 · 유튜브),
     COMPLETION 도장(stickers/completion.webp), 이모지 63종.
   · 패널 위 검색창에 한국어 낱말(엄지·눈물·고양이…·도장…)을 넣으면 emoji-ko.json의 전체 이모지
     1,923종을 찾아 바로 붙일 수 있습니다. 피부톤을 받는 이모지는 늘 제일 밝은 피부톤(🏻)
     으로 미리보기·캔버스에 붙입니다(피부톤 선택 UI 없음). 검색으로 붙인 이모지도 기존처럼
     'e:' + 이모지 로 저장되어 기록과 100% 호환됩니다.
   · 스티커를 누르면 오른쪽 아래 ↘ 손잡이를 끌거나 −/+ 로 크기를 바꿉니다.
     크기(scale 0.5~2.6)는 확대 보드와 달력 칸에 같은 비율로 저장됩니다.
   · 기록은 금고 열쇠로 암호화해 diary.enc.json 에 저장합니다(공개 저장소여도 내용은 안 보임).
   ============================================================ */
(function (root) {
  'use strict';

  var C = root.Shelf;
  var FILE = 'diary.enc.json';
  var LS_NAME = 'diary';
  var PUSH_DELAY = 900;
  var POLL_MS = 45000;
  var CANVAS_W = 800;
  var CANVAS_H = 560;
  var EXPORT_W = 640;
  var EXPORT_H = 448;
  /* 배경 사진은 보드 비율 그대로 잘라 담습니다(폰 사진 원본 그대로 넣으면
     저장 공간·동기화 용량을 금방 넘기므로 긴 변 700px · WebP 0.8 로 줄입니다). */
  var PHOTO_W = 700;
  var PHOTO_H = 490;
  var MAX_MONTHS = 420;
  var MAX_UNDO = 15;

  /* 스티커 크기 — 저장한 scale은 확대 보드와 달력 칸에 똑같은 비율로 적용됩니다.
     1이 처음 크기이고, 0.5(절반) ~ 2.6(2.6배)까지 바꿀 수 있습니다. */
  var STK_MIN = 0.5;
  var STK_MAX = 2.6;
  var STK_STEP = 0.15;
  /* 손잡이를 끌 때: 스티커 중심에서 손가락까지의 거리 비율로 크기를 바꿉니다.
     작은 스티커에서 너무 민감해지지 않도록 기준 거리에 바닥을 둡니다. */
  var STK_DRAG_FLOOR = 44;

  /* 자판 기록 — 한 날짜에 글상자를 **여러 개** 독립적으로 올립니다(스티커와 같은 방식).
     글상자 하나하나가 자기 글(text)·글자색(color)·자리(x·y)·글자 크기(scale)·너비(w)를 따로 가집니다.
     · x·y는 카드 너비·높이에 대한 0~1(상자 한가운데 좌표), scale은 0.3~4.0배,
       w는 카드 너비에 대한 0.04~1(없으면 글 길이에 맞춘 자동 너비)입니다.
     · 글자 크기는 카드 너비(cqw)에 비례하고 너비도 %라서 확대 보드와 달력 칸이 1:1로 같습니다.
     · 예전에는 날짜마다 글상자 하나(text·textColor·textPos)만 있었는데, 그 기록은 읽을 때
       글상자 배열(texts) 하나짜리로 바꿔 넣어 그대로 이어 갑니다. */
  var TEXT_ID = 'txt';         /* 예전 한 개짜리 글상자를 옮길 때 쓰는 id */
  var DRAFT_ID = 'draft';      /* 자판에 치는 중인 새 글상자(아직 '추가' 전 미리보기) */
  var TEXT_DEFAULT = { x: 0.5, y: 0.52, scale: 1 };
  var TXT_MIN = 0.3;           /* 글자 크기 0.3배 ~ 4.0배 (스티커 0.5~2.6과 따로) */
  var TXT_MAX = 4.0;
  var TXT_W_MIN = 0.04;        /* 글상자 너비 4% ~ 100% — 달력 카드 좌우 끝까지 닿습니다. */
  var TXT_W_MAX = 1;
  /* 새 글상자가 처음 놓이는 자리 — 날짜 숫자(좌상단)를 피해 보드 가운데부터 차례로. */
  var TXT_SPOTS = [
    [0.5, 0.34], [0.5, 0.68], [0.3, 0.5], [0.7, 0.5], [0.5, 0.2],
    [0.5, 0.84], [0.24, 0.32], [0.76, 0.68], [0.24, 0.72], [0.76, 0.32]
  ];

  /* 2026년은 12월부터, 그 뒤 해는 1월부터 시작합니다.
     2026년부터 2040년(그보다 미래면 올해+15년)까지 드롭다운에서 고를 수 있습니다. */
  var FIRST_YEAR = 2026;
  var LAST_YEAR = Math.max(2040, new Date().getFullYear() + 15);
  var FIRST_MONTH = { 2026: 12 };

  /* 스티커는 두 갈래입니다.
     · 손으로 그린 6종(헬스·생리·감기·소화불량·모임·유튜브)과 사진 스티커(필테·요가):
       id가 곧 kind라서 이미 저장된 기록과 그대로 이어집니다(호환 유지).
     · 기본 이모지 스티커: id는 'e:' + 이모지. 캔버스에는 같은 그림의 SVG로 붙습니다.
       하트 5종(❤️·💗·🖤·💙·💜)은 기기 이모지 글꼴의 검은 윤곽선이 보이지 않도록
       처음부터 순수 채움(fill-only) SVG 하트로 그립니다(저장된 kind는 그대로 'e:❤️'). */
  var BASE_STICKERS = [
    {
      id: '헬스', label: '헬스', tone: '#cfe3d2',
      svg: '<rect x="6.5" y="17" width="27" height="6" rx="3" fill="#cfe3d2" stroke="#77957e" stroke-width="1.5"/>'
        + '<rect x="9" y="10.5" width="5.4" height="19" rx="2.4" fill="#a9c9b0" stroke="#77957e" stroke-width="1.5"/>'
        + '<rect x="25.6" y="10.5" width="5.4" height="19" rx="2.4" fill="#a9c9b0" stroke="#77957e" stroke-width="1.5"/>'
    },
    {
      /* 필테 — 배럴 필라테스 캐릭터 사진(배경 투명 WebP 240px) */
      id: '필테', label: '필테', tone: '#e2dafa',
      img: 'stickers/pilates.webp'
    },
    {
      /* 요가 — 요가하는 캐릭터 사진(배경 투명 WebP 240px) */
      id: '요가', label: '요가', tone: '#e8e4dc',
      img: 'stickers/yoga.webp'
    },
    {
      /* 조퇴 — 이불 덮고 누운 고양이 '조퇴🤎집👍🏻' 말풍선(배경 투명 WebP 300px) */
      id: '조퇴', label: '조퇴', tone: '#dbe6f0',
      img: 'stickers/early-leave.webp'
    },
    {
      /* 영어 — 곰돌이 'English' 스티커(배경 투명 WebP 240px) */
      id: '영어', label: '영어', tone: '#d7e7f9',
      img: 'stickers/english.webp'
    },
    { id: '내가해냄', label: '내가해냄', tone: '#fde68a', img: 'stickers/naegahaenaem.webp' },
    { id: '갓생산다', label: '갓생산다', tone: '#d7e7f9', img: 'stickers/gatsaeng.webp' },
    { id: '바쁘다바빠', label: '바쁘다바빠', tone: '#fef3c7', img: 'stickers/busy.webp' },
    { id: '오운완', label: '오운완', tone: '#fee2e2', img: 'stickers/ounwan.webp' },
    { id: '목표달성', label: '목표달성', tone: '#dbeafe', img: 'stickers/goal.webp' },
    { id: '쉽지않네', label: '쉽지않네', tone: '#e5e7eb', img: 'stickers/not-easy.webp' },
    { id: '파스스', label: '파스스', tone: '#f3f4f6', img: 'stickers/paseuseu.webp' },
    {
      id: '생리', label: '생리', tone: '#f6c8c5',
      svg: '<path d="M20 6.5c4.4 6.2 8.4 10.3 8.4 14.6A8.4 8.4 0 0 1 11.6 21c0-4.3 4-8.4 8.4-14.6z" fill="#f4b6b3" stroke="#cf8480" stroke-width="1.6"/>'
        + '<circle cx="17.2" cy="21.6" r="1.7" fill="#fff8f7"/>'
    },
    {
      id: '감기', label: '감기', tone: '#cfe0ee',
      svg: '<rect x="17.2" y="6.5" width="5.6" height="17" rx="2.8" fill="#fdfdff" stroke="#84a5bf" stroke-width="1.5"/>'
        + '<circle cx="20" cy="27.5" r="5.2" fill="#f3a9a3" stroke="#84a5bf" stroke-width="1.5"/>'
        + '<path d="M26.4 9.4c2.2 1 2.2 3.4 0 4.4M29.4 12.4c2 1 2 3 0 4" fill="none" stroke="#a8c3d8" stroke-width="1.5" stroke-linecap="round"/>'
    },
    {
      id: '소화불량', label: '소화불량', tone: '#f8ddc6',
      svg: '<circle cx="20" cy="20.5" r="11.4" fill="#f7d9c0" stroke="#c79a79" stroke-width="1.6"/>'
        + '<path d="M14.6 17.4c2.4 4.6 7 4.6 10.2 1.2" fill="none" stroke="#b98b68" stroke-width="1.7" stroke-linecap="round"/>'
        + '<path d="M15.8 24.4c3 2 6.4 2 8.6 0" fill="none" stroke="#b98b68" stroke-width="1.6" stroke-linecap="round"/>'
    },
    {
      id: '모임', label: '모임', tone: '#f6e6bb',
      svg: '<circle cx="14" cy="15.6" r="4.2" fill="#fbeec9" stroke="#b09355" stroke-width="1.5"/>'
        + '<path d="M6.4 30.6c0-4.6 3.6-7.4 7.6-7.4s7.6 2.8 7.6 7.4" fill="#fbeec9" stroke="#b09355" stroke-width="1.5"/>'
        + '<circle cx="27.4" cy="18.6" r="3.4" fill="#f3e0ae" stroke="#b09355" stroke-width="1.5"/>'
        + '<path d="M21.4 30.6c0-3.6 2.8-5.6 6-5.6s6 2 6 5.6" fill="#f3e0ae" stroke="#b09355" stroke-width="1.5"/>'
    },
    {
      /* 유튜브 — 모니터 화면 가운데 빨간 로고 + 흰 재생 삼각형 */
      id: '유튜브', label: '유튜브', tone: '#f6d3d1',
      svg: '<rect x="13.4" y="30.4" width="13.2" height="3.2" rx="1.6" fill="#eef2f8" stroke="#8a94a6" stroke-width="1.5"/>'
        + '<rect x="18.5" y="26.8" width="3" height="3.8" rx="1" fill="#e6ebf4" stroke="#8a94a6" stroke-width="1.4"/>'
        + '<rect x="3.6" y="5.6" width="32.8" height="21.8" rx="3.6" fill="#fdfdff" stroke="#8a94a6" stroke-width="1.5"/>'
        + '<rect x="6.6" y="8.6" width="26.8" height="15.8" rx="1.8" fill="#f6f8fc"/>'
        + '<rect x="13.6" y="12.2" width="12.8" height="8.8" rx="2.7" fill="#ef4b45"/>'
        + '<path d="M18.2 13.9 24 16.6 18.2 19.3z" fill="#ffffff"/>'
    },
    {
      /* COMPLETION 도장 — 파랑→보라 빈티지 원형 스탬프(배경 투명 WebP 320px) */
      id: 'COMPLETION 도장', label: 'COMPLETION 도장', tone: '#dfe3ff',
      img: 'stickers/completion.webp',
      keywords: ['도장', '완료', 'completion', '스탬프', '컴플리션']
    }
  ];

  /* 하트 5종 — 기기 이모지 글꼴 대신 순수 채움(fill-only) SVG 하트로 그립니다.
     테두리(stroke)를 전혀 쓰지 않아 어떤 브라우저에서도 검은 윤곽선이 보이지 않습니다.
     id·kind는 이모지 그대로('e:❤️')라서 이미 저장된 하트 스티커와 100% 호환됩니다. */
  var HEART_FILL = {
    '❤️': '#e85356',
    '💗': '#f472b6',
    '🖤': '#2a2625',
    '💙': '#4a8fe7',
    '💜': '#8b6ce8'
  };
  var HEART_PATH = 'M20,34.2C20,34.2 4.6,25.1 4.6,15.1C4.6,10.6 8.1,7 12.6,7C16,7 18.8,8.9 20,11.6'
    + 'C21.2,8.9 24,7 27.4,7C31.9,7 35.4,10.6 35.4,15.1C35.4,25.1 20,34.2 20,34.2Z';
  var HEART_INNER = 'M20,27.4C20,27.4 11.8,21.8 11.8,16.2C11.8,13.8 13.7,11.8 16.1,11.8'
    + 'C17.9,11.8 19.3,12.9 20,14.3C20.7,12.9 22.1,11.8 23.9,11.8C26.3,11.8 28.2,13.8 28.2,16.2'
    + 'C28.2,21.8 20,27.4 20,27.4Z';
  function heartSvg(emoji) {
    var fill = HEART_FILL[emoji];
    if (!fill) return '';
    var gloss = emoji === '🖤' ? '#9b948f' : '#ffffff';
    var glossOp = emoji === '🖤' ? '0.4' : '0.42';
    return '<path d="' + HEART_PATH + '" fill="' + fill + '"/>'
      + (emoji === '💗' ? '<path d="' + HEART_INNER + '" fill="#ffd9e8"/>' : '')
      + '<ellipse cx="13.8" cy="13.6" rx="4" ry="2.7" transform="rotate(-32 13.8 13.6)"'
      + ' fill="' + gloss + '" opacity="' + glossOp + '"/>';
  }

  var EMOJI_GROUPS = [
    { name: '기분·표정', items: [
      ['😊', '웃는 얼굴'], ['😄', '활짝 웃음'], ['🥰', '하트 눈'], ['😍', '반한 얼굴'],
      ['😎', '멋진 얼굴'], ['🥳', '축하 파티'], ['😴', '잘 자는 얼굴'], ['😭', '엉엉 울기'],
      ['😡', '화남'], ['🤯', '머리 터짐'], ['🤒', '아픈 얼굴'], ['🤢', '속 울렁임'], ['🙏🏻', '기도하는 손'],
      ['👍🏻', '엄지척'], ['👏🏻', '박수'], ['👌🏻', '오케이'], ['🫳🏻', '토닥토닥'],
      ['😢', '눈물'], ['🥹', '울컥'], ['🤦🏻‍♀️', '이마 짚기'], ['💃🏻', '춤추기']
    ] },
    { name: '건강·운동', items: [
      ['💪', '알통'], ['🧘', '요가'], ['🏃', '달리기'], ['🚶', '걷기'], ['💊', '약'],
      ['🩹', '반창고'], ['🩸', '피'], ['🏥', '병원'], ['🛁', '목욕']
    ] },
    { name: '일상·모임·음식', items: [
      ['☕', '커피'], ['🍰', '케이크'], ['🍕', '피자'], ['🍺', '맥주'], ['🍷', '와인'],
      ['🍽️', '식사'], ['🛒', '장보기'], ['🎁', '선물'], ['🎉', '축하'], ['✈️', '여행'],
      ['🎬', '영화'], ['📚', '책'], ['✏️', '연필'], ['💻', '노트북'], ['🧹', '청소'], ['🐾', '발자국']
    ] },
    { name: '기호·날씨', items: [
      ['❤️', '빨간 하트'], ['💗', '분홍 하트'], ['🖤', '검은 하트'], ['💙', '파란 하트'],
      ['💜', '보라 하트'], ['⭐', '별'], ['✨', '반짝임'], ['🔥', '불꽃'],
      ['💯', '백 점'], ['✅', '체크'], ['❌', '엑스'], ['☀️', '해'], ['☁️', '구름'],
      ['🌧️', '비'], ['❄️', '눈'], ['🌸', '벚꽃'], ['🍀', '네잎클로버']
    ] }
  ];

  var EMOJI_STICKERS = [];
  EMOJI_GROUPS.forEach(function (g) {
    g.items.forEach(function (it) {
      var item = { id: 'e:' + it[0], emoji: it[0], label: it[1] };
      var h = heartSvg(it[0]);
      if (h) item.svg = h;   /* 하트는 SVG 그림으로 그립니다(이모지 글꼴 대신) */
      EMOJI_STICKERS.push(item);
    });
  });

  /* 캐릭터 스티커 25개 — stickers/char-01.webp … char-25.webp (배경 투명 WebP 240px) */
  var CHARACTER_STICKERS = [];
  for (var ci = 1; ci <= 25; ci++) {
    var cname = 'char-' + (ci < 10 ? '0' + ci : String(ci));
    CHARACTER_STICKERS.push({ id: 'c:' + cname, img: 'stickers/' + cname + '.webp', label: '캐릭터 ' + ci });
  }

  var STICKERS = CHARACTER_STICKERS.concat(BASE_STICKERS).concat(EMOJI_STICKERS);

  /* 패널 순서: 캐릭터 → 손그림 → 이모지 */
  var STICKER_GROUPS = [CHARACTER_STICKERS, BASE_STICKERS, EMOJI_STICKERS];

  var STICKER_MAP = {};
  STICKERS.forEach(function (s) { STICKER_MAP[s.id] = s; });

  /* 이모지 전체 검색 — emoji-ko.json(emojibase-data 한국어, 1,923종)은 패널을 처음 열 때 한 번
     불러와 기억해 두고, 검색어를 넣으면 한국어 이름·키워드로 찾습니다. 외부 API는 쓰지 않습니다. */
  var EMOJI_FILE = 'emoji-ko.json';
  var SEARCH_MAX = 120;      /* 한 번에 그리는 검색 결과 수 — 모바일에서 버벅이지 않게 */
  var SEARCH_DELAY = 120;    /* 입력을 멈춘 뒤 검색하는 시간(ms) */
  /* 피부톤을 받는 이모지(emoji-ko.json의 skins 5종)는 늘 제일 밝은 톤(🏻, 0번째)으로만
     미리보기·캔버스에 붙입니다. 고르는 UI와 저장값(localStorage)은 없앴고,
     이미 저장된 스티커의 kind 는 그대로 둡니다. */
  var emojiIndex = null;     /* 불러온 전체 이모지 [{ e, label, tags, group, skins, … }] */
  var emojiToned = {};       /* 이모지(기준형·톤형 모두) → [🏻, 🏼, 🏽, 🏾, 🏿] */
  var emojiLoad = null;      /* 불러오기 약속(한 번만 부름) */
  var emojiFailed = false;
  var emojiQuery = '';
  var emojiTimer = null;
  var emojiDrawnQuery = null;   /* 마지막으로 그린 검색어 — 같은 검색어면 스크롤을 유지합니다. */

  /* 펜·글상자 기본 잉크색 — 예전 8색 프리셋의 첫 색과 같습니다. */
  var DEFAULT_INK = '#3b3532';
  var WIDTHS = [
    { id: 'thin', label: '가는 펜', w: 2.4 },
    { id: 'mid', label: '중간 펜', w: 5.5 },
    { id: 'bold', label: '굵은 색칠펜', w: 15, alpha: 0.45 }
  ];

  var hooks = {};
  var els = {};
  var st = {
    entries: {},          /* date → entry */
    sha: null,
    token: '',
    repo: '',
    started: false,
    loading: false,
    dirty: false,
    pushTimer: null,
    pollTimer: null,
    localTimer: null,
    year: 2026,
    months: [],           /* [{ y, m }] */
    observer: null,
    shown: false,
    status: '이 기기에만 저장됨',
    stamp: '',
    remoteReady: false,
    pendingEngDates: null
  };

  var ed = {
    date: '',
    stickers: [],
    photo: '',            /* 배경 사진(data URL) — 보드·달력 칸 모두 맨 아래에 깔립니다. */
    photoBusy: false,
    /* 밑그림(따라 그리기) — 불러온 그림을 보드 캔버스 아래에 연하게 깔아 보기만 합니다.
       메모리 전용(ObjectURL)이라 저장·동기화 객체에 넣지 않고 ed.dirty 도 건드리지 않습니다. */
    traceUrl: '',
    traceOpacity: 30,     /* 연하기(%) 10~100 */
    traceHidden: false,   /* 보이기/숨기기 토글 */
    /* 밑그림 위치·크기 — 보드 크기 대비 이동(traceX·traceY %, 보드 기준이라 화면이 커지거나 작아져도 비율 유지)
       와 배율(traceScale 0.3~3.0). traceUnlocked: false = 고정(바로 그리기), true = 위치·크기 조절 모드.
       모두 메모리 전용이라 저장·동기화 객체에 넣지 않고 ed.dirty 도 건드리지 않습니다. */
    traceX: 0,
    traceY: 0,
    traceScale: 1,
    traceUnlocked: false,
    tool: 'pen',          /* pen | eraser */
    color: DEFAULT_INK,
    widthId: 'mid',
    width: 5.5,
    alpha: 1,
    drawing: false,
    pointerId: null,
    undo: [],
    dirty: false,
    drag: null,
    resize: null,
    selected: null,
    /* 자판 글상자 — 보드에 올려 둔 글상자들. 각자 { id, text, color, x, y, scale, w }.
       color는 만들 때 고른 색으로 고정되어, 뒤에 다른 색을 골라도 바뀌지 않습니다. */
    texts: [],
    /* 자판에 치는 중인 새 글상자 미리보기 — '추가'를 누르면 ed.texts로 들어가 확정됩니다. */
    draft: null,
    txtEdit: null,        /* ✏️로 글자를 고치고 있는 글상자의 id (없으면 새 글상자 입력) */
    widthDrag: null       /* ↔ 손잡이로 너비를 조절하는 중 */
  };

  /* ---------------- 도우미 ---------------- */

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function dateKey(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }

  function todayKey() {
    var d = new Date();
    return dateKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }

  function firstWeekday(y, m) { return new Date(y, m - 1, 1).getDay(); }

  function hm(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var h = d.getHours();
    var mm = ('0' + d.getMinutes()).slice(-2);
    var ap = h < 12 ? '오전' : '오후';
    var hh = h % 12; if (!hh) hh = 12;
    return ap + ' ' + hh + ':' + mm;
  }

  function toast(msg) {
    if (typeof hooks.toast === 'function') { try { hooks.toast(msg); } catch (e) { /* noop */ } }
  }

  /* ---------------- 색 고르기 (스펙트럼 띠 · 밝기/채도 띠) ----------------
     · 위 띠: 색상(H) 0~360° 그라데이션 — 찍은 지점의 색 그대로(채도 100%, 밝기 50%).
     · 아래 띠: 가로 = 밝기(L 0~100%), 세로 = 채도(위는 선명 100%, 아래는 회색 0%).
       왼쪽 끝은 검정, 오른쪽 끝은 흰색, 가운데 아래쪽은 회색입니다.
     · 고른 색은 늘 '#rrggbb' 여섯 자리 hex 하나로만 다룹니다(저장·동기화 형식 그대로). */
  var LAST_COLOR_KEY = 'my_library_pen_color_v1';
  var TONE_SAT_TOP = 0.55;   /* 아래 띠의 위 55%는 선명도 100% */
  var TONE_GRAY_FROM = 0.85; /* 85%~아래는 완전한 회색(채도 0) — 손가락으로 집기 쉽게 */
  var TONE_BANDS = 12;
  var TONE_STOPS = 7;
  var pick = { h: 0, s: 0, l: 0 };   /* 지금 색의 HSL(색상 0~360, 채도·밝기 0~100) */
  var toneTouched = false;           /* 아래 띠를 만졌는지 — 안 만졌으면 위 띠를 찍을 때 선명한 색으로 */
  var colorDrag = { kind: '', id: null };

  function isHex6(s) {
    return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
  }

  function clamp01n(v) { return Math.min(1, Math.max(0, v)); }

  function hexToHsl(hex) {
    var m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || ''));
    if (!m) return { h: 0, s: 0, l: 0 };
    var n = parseInt(m[1], 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    var l = (mx + mn) / 2;
    var d = mx - mn;
    var s = 0, h = 0;
    if (d) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s * 100, l: l * 100 };
  }

  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = Math.min(100, Math.max(0, s)) / 100;
    l = Math.min(100, Math.max(0, l)) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs((h / 60) % 2 - 1));
    var m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    function toHex(v) {
      var q = Math.round((v + m) * 255);
      var t = Math.max(0, Math.min(255, q)).toString(16);
      return t.length < 2 ? '0' + t : t;
    }
    return '#' + toHex(r) + toHex(g) + toHex(b);
  }

  function readLastColor() {
    try {
      var c = root.localStorage.getItem(LAST_COLOR_KEY);
      return isHex6(c) ? c.toLowerCase() : '';
    } catch (e) { return ''; }
  }

  function saveLastColor(hex) {
    try { if (isHex6(hex)) root.localStorage.setItem(LAST_COLOR_KEY, hex.toLowerCase()); } catch (e) { /* noop */ }
  }

  function syncPickFromColor(hex) {
    var hsl = hexToHsl(isHex6(hex) ? hex : DEFAULT_INK);
    pick.h = hsl.h; pick.s = hsl.s; pick.l = hsl.l;
  }

  /* 위 띠의 그라데이션 — 15° 간격의 HSL 색을 그대로 꽂아 누른 지점의 색과 맞춥니다. */
  function hueGradientCSS() {
    var stops = [];
    for (var d = 0; d <= 360; d += 15) {
      stops.push(hslToHex(d, 100, 50) + ' ' + (d / 360 * 100).toFixed(2) + '%');
    }
    return 'linear-gradient(90deg,' + stops.join(',') + ')';
  }

  /* 아래 띠의 세로 위치(0~1) → 채도(0~100). 위 55%는 늘 100, 아래 15%는 늘 0(회색),
     그 사이는 부드럽게 줄어듭니다. 그리는 줄과 손가락이 찍는 곳이 같은 식을 씁니다. */
  function satAtY(y) {
    if (y <= TONE_SAT_TOP) return 100;
    if (y >= TONE_GRAY_FROM) return 0;
    return 100 * (1 - (y - TONE_SAT_TOP) / (TONE_GRAY_FROM - TONE_SAT_TOP));
  }

  /* 아래 띠의 가로 위치(0~1) → 밝기(0~100). 양 끝 2%는 검정·흰색으로 꽂습니다. */
  function lightnessAtX(x) {
    if (x <= 0.02) return 0;
    if (x >= 0.98) return 100;
    return x * 100;
  }

  /* 아래 띠는 가로(밝기) × 세로(채도) 2D 색판을 얇은 가로띠 여러 줄로 그립니다.
     각 줄은 그 채도에서 밝기 0→100% 그라데이션입니다. */
  function toneGradientLayers(h) {
    var images = [], sizes = [], positions = [];
    for (var i = 0; i < TONE_BANDS; i++) {
      var y = (i + 0.5) / TONE_BANDS;
      var sat = satAtY(y);
      var stops = [];
      for (var j = 0; j < TONE_STOPS; j++) {
        var light = j / (TONE_STOPS - 1) * 100;
        stops.push(hslToHex(h, sat, light) + ' ' + light.toFixed(1) + '%');
      }
      images.push('linear-gradient(90deg,' + stops.join(',') + ')');
      sizes.push('100% ' + (100 / TONE_BANDS).toFixed(3) + '%');
      positions.push('0 ' + (i / (TONE_BANDS - 1) * 100).toFixed(2) + '%');
    }
    return { image: images.join(','), size: sizes.join(','), pos: positions.join(',') };
  }

  function vault() { return root.ShelfVault; }

  /* ---------------- 공휴일 (2026~2041) ----------------
     양력 공휴일 + 음력 명절(설날·추석 연휴, 부처님오신날) + 대체공휴일.
     2026년 4월 30일 개정된 「관공서의 공휴일에 관한 규정」 기준입니다.
       · 신정·현충일은 대체공휴일 없음
       · 삼일절·노동절·어린이날·부처님오신날·제헌절·광복절·개천절·한글날·성탄절은
         토·일요일 또는 다른 공휴일과 겹치면 그다음 첫 비공휴일이 대체공휴일
       · 설날·추석 연휴는 일요일 또는 다른 공휴일과 겹칠 때 대체공휴일
     임시공휴일·선거일은 정부가 그때그때 정하므로 넣지 않았습니다. */
  var HOLIDAYS = {
    '2026-01-01': '신정', '2026-02-16': '설날', '2026-02-17': '설날', '2026-02-18': '설날',
    '2026-03-01': '삼일절', '2026-03-02': '대체공휴일', '2026-05-01': '노동절', '2026-05-05': '어린이날',
    '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일', '2026-06-06': '현충일', '2026-07-17': '제헌절',
    '2026-08-15': '광복절', '2026-08-17': '대체공휴일', '2026-09-24': '추석', '2026-09-25': '추석',
    '2026-09-26': '추석', '2026-10-03': '개천절', '2026-10-05': '대체공휴일', '2026-10-09': '한글날',
    '2026-12-25': '성탄절', '2027-01-01': '신정', '2027-02-06': '설날', '2027-02-07': '설날',
    '2027-02-08': '설날', '2027-02-09': '대체공휴일', '2027-03-01': '삼일절', '2027-05-01': '노동절',
    '2027-05-03': '대체공휴일', '2027-05-05': '어린이날', '2027-05-13': '부처님오신날', '2027-06-06': '현충일',
    '2027-07-17': '제헌절', '2027-07-19': '대체공휴일', '2027-08-15': '광복절', '2027-08-16': '대체공휴일',
    '2027-09-14': '추석', '2027-09-15': '추석', '2027-09-16': '추석', '2027-10-03': '개천절',
    '2027-10-04': '대체공휴일', '2027-10-09': '한글날', '2027-10-11': '대체공휴일', '2027-12-25': '성탄절',
    '2027-12-27': '대체공휴일', '2028-01-01': '신정', '2028-01-26': '설날', '2028-01-27': '설날',
    '2028-01-28': '설날', '2028-03-01': '삼일절', '2028-05-01': '노동절', '2028-05-02': '부처님오신날',
    '2028-05-05': '어린이날', '2028-06-06': '현충일', '2028-07-17': '제헌절', '2028-08-15': '광복절',
    '2028-10-02': '추석', '2028-10-03': '추석·개천절', '2028-10-04': '추석', '2028-10-05': '대체공휴일',
    '2028-10-06': '대체공휴일', '2028-10-09': '한글날', '2028-12-25': '성탄절', '2029-01-01': '신정',
    '2029-02-12': '설날', '2029-02-13': '설날', '2029-02-14': '설날', '2029-03-01': '삼일절',
    '2029-05-01': '노동절', '2029-05-05': '어린이날', '2029-05-07': '대체공휴일', '2029-05-20': '부처님오신날',
    '2029-05-21': '대체공휴일', '2029-06-06': '현충일', '2029-07-17': '제헌절', '2029-08-15': '광복절',
    '2029-09-21': '추석', '2029-09-22': '추석', '2029-09-23': '추석', '2029-09-24': '대체공휴일',
    '2029-10-03': '개천절', '2029-10-09': '한글날', '2029-12-25': '성탄절', '2030-01-01': '신정',
    '2030-02-02': '설날', '2030-02-03': '설날', '2030-02-04': '설날', '2030-02-05': '대체공휴일',
    '2030-03-01': '삼일절', '2030-05-01': '노동절', '2030-05-05': '어린이날', '2030-05-06': '대체공휴일',
    '2030-05-09': '부처님오신날', '2030-06-06': '현충일', '2030-07-17': '제헌절', '2030-08-15': '광복절',
    '2030-09-11': '추석', '2030-09-12': '추석', '2030-09-13': '추석', '2030-10-03': '개천절',
    '2030-10-09': '한글날', '2030-12-25': '성탄절', '2031-01-01': '신정', '2031-01-22': '설날',
    '2031-01-23': '설날', '2031-01-24': '설날', '2031-03-01': '삼일절', '2031-03-03': '대체공휴일',
    '2031-05-01': '노동절', '2031-05-05': '어린이날', '2031-05-28': '부처님오신날', '2031-06-06': '현충일',
    '2031-07-17': '제헌절', '2031-08-15': '광복절', '2031-09-30': '추석', '2031-10-01': '추석',
    '2031-10-02': '추석', '2031-10-03': '개천절', '2031-10-09': '한글날', '2031-12-25': '성탄절',
    '2032-01-01': '신정', '2032-02-10': '설날', '2032-02-11': '설날', '2032-02-12': '설날',
    '2032-03-01': '삼일절', '2032-05-01': '노동절', '2032-05-03': '대체공휴일', '2032-05-05': '어린이날',
    '2032-05-16': '부처님오신날', '2032-05-17': '대체공휴일', '2032-06-06': '현충일', '2032-07-17': '제헌절',
    '2032-07-19': '대체공휴일', '2032-08-15': '광복절', '2032-08-16': '대체공휴일', '2032-09-18': '추석',
    '2032-09-19': '추석', '2032-09-20': '추석', '2032-09-21': '대체공휴일', '2032-10-03': '개천절',
    '2032-10-04': '대체공휴일', '2032-10-09': '한글날', '2032-10-11': '대체공휴일', '2032-12-25': '성탄절',
    '2032-12-27': '대체공휴일', '2033-01-01': '신정', '2033-01-30': '설날', '2033-01-31': '설날',
    '2033-02-01': '설날', '2033-02-02': '대체공휴일', '2033-03-01': '삼일절', '2033-05-01': '노동절',
    '2033-05-02': '대체공휴일', '2033-05-05': '어린이날', '2033-05-06': '부처님오신날', '2033-06-06': '현충일',
    '2033-07-17': '제헌절', '2033-07-18': '대체공휴일', '2033-08-15': '광복절', '2033-09-07': '추석',
    '2033-09-08': '추석', '2033-09-09': '추석', '2033-10-03': '개천절', '2033-10-09': '한글날',
    '2033-10-10': '대체공휴일', '2033-12-25': '성탄절', '2033-12-26': '대체공휴일', '2034-01-01': '신정',
    '2034-02-18': '설날', '2034-02-19': '설날', '2034-02-20': '설날', '2034-02-21': '대체공휴일',
    '2034-03-01': '삼일절', '2034-05-01': '노동절', '2034-05-05': '어린이날', '2034-05-25': '부처님오신날',
    '2034-06-06': '현충일', '2034-07-17': '제헌절', '2034-08-15': '광복절', '2034-09-26': '추석',
    '2034-09-27': '추석', '2034-09-28': '추석', '2034-10-03': '개천절', '2034-10-09': '한글날',
    '2034-12-25': '성탄절', '2035-01-01': '신정', '2035-02-07': '설날', '2035-02-08': '설날',
    '2035-02-09': '설날', '2035-03-01': '삼일절', '2035-05-01': '노동절', '2035-05-05': '어린이날',
    '2035-05-07': '대체공휴일', '2035-05-15': '부처님오신날', '2035-06-06': '현충일', '2035-07-17': '제헌절',
    '2035-08-15': '광복절', '2035-09-15': '추석', '2035-09-16': '추석', '2035-09-17': '추석',
    '2035-09-18': '대체공휴일', '2035-10-03': '개천절', '2035-10-09': '한글날', '2035-12-25': '성탄절',
    '2036-01-01': '신정', '2036-01-27': '설날', '2036-01-28': '설날', '2036-01-29': '설날',
    '2036-01-30': '대체공휴일', '2036-03-01': '삼일절', '2036-03-03': '대체공휴일', '2036-05-01': '노동절',
    '2036-05-03': '부처님오신날', '2036-05-05': '어린이날', '2036-05-06': '대체공휴일', '2036-06-06': '현충일',
    '2036-07-17': '제헌절', '2036-08-15': '광복절', '2036-10-03': '추석·개천절', '2036-10-04': '추석',
    '2036-10-05': '추석', '2036-10-06': '대체공휴일', '2036-10-07': '대체공휴일', '2036-10-09': '한글날',
    '2036-12-25': '성탄절', '2037-01-01': '신정', '2037-02-14': '설날', '2037-02-15': '설날',
    '2037-02-16': '설날', '2037-02-17': '대체공휴일', '2037-03-01': '삼일절', '2037-03-02': '대체공휴일',
    '2037-05-01': '노동절', '2037-05-05': '어린이날', '2037-05-22': '부처님오신날', '2037-06-06': '현충일',
    '2037-07-17': '제헌절', '2037-08-15': '광복절', '2037-08-17': '대체공휴일', '2037-09-23': '추석',
    '2037-09-24': '추석', '2037-09-25': '추석', '2037-10-03': '개천절', '2037-10-05': '대체공휴일',
    '2037-10-09': '한글날', '2037-12-25': '성탄절', '2038-01-01': '신정', '2038-02-03': '설날',
    '2038-02-04': '설날', '2038-02-05': '설날', '2038-03-01': '삼일절', '2038-05-01': '노동절',
    '2038-05-03': '대체공휴일', '2038-05-05': '어린이날', '2038-05-11': '부처님오신날', '2038-06-06': '현충일',
    '2038-07-17': '제헌절', '2038-07-19': '대체공휴일', '2038-08-15': '광복절', '2038-08-16': '대체공휴일',
    '2038-09-12': '추석', '2038-09-13': '추석', '2038-09-14': '추석', '2038-09-15': '대체공휴일',
    '2038-10-03': '개천절', '2038-10-04': '대체공휴일', '2038-10-09': '한글날', '2038-10-11': '대체공휴일',
    '2038-12-25': '성탄절', '2038-12-27': '대체공휴일', '2039-01-01': '신정', '2039-01-23': '설날',
    '2039-01-24': '설날', '2039-01-25': '설날', '2039-01-26': '대체공휴일', '2039-03-01': '삼일절',
    '2039-04-30': '부처님오신날', '2039-05-01': '노동절', '2039-05-02': '대체공휴일', '2039-05-03': '대체공휴일',
    '2039-05-05': '어린이날', '2039-06-06': '현충일', '2039-07-17': '제헌절', '2039-07-18': '대체공휴일',
    '2039-08-15': '광복절', '2039-10-01': '추석', '2039-10-02': '추석', '2039-10-03': '추석·개천절',
    '2039-10-04': '대체공휴일', '2039-10-05': '대체공휴일', '2039-10-09': '한글날', '2039-10-10': '대체공휴일',
    '2039-12-25': '성탄절', '2039-12-26': '대체공휴일', '2040-01-01': '신정', '2040-02-11': '설날',
    '2040-02-12': '설날', '2040-02-13': '설날', '2040-02-14': '대체공휴일', '2040-03-01': '삼일절',
    '2040-05-01': '노동절', '2040-05-05': '어린이날', '2040-05-07': '대체공휴일', '2040-05-18': '부처님오신날',
    '2040-06-06': '현충일', '2040-07-17': '제헌절', '2040-08-15': '광복절', '2040-09-20': '추석',
    '2040-09-21': '추석', '2040-09-22': '추석', '2040-10-03': '개천절', '2040-10-09': '한글날',
    '2040-12-25': '성탄절', '2041-01-01': '신정', '2041-01-31': '설날', '2041-02-01': '설날',
    '2041-02-02': '설날', '2041-03-01': '삼일절', '2041-05-01': '노동절', '2041-05-05': '어린이날',
    '2041-05-06': '대체공휴일', '2041-05-07': '부처님오신날', '2041-06-06': '현충일', '2041-07-17': '제헌절',
    '2041-08-15': '광복절', '2041-09-09': '추석', '2041-09-10': '추석', '2041-09-11': '추석',
    '2041-10-03': '개천절', '2041-10-09': '한글날', '2041-12-25': '성탄절',
  };
  /* 달력 칸에 들어가는 짧은 이름(부처님오신날 → 부처님, 대체공휴일 → 대체) */
  var HOLIDAY_SHORT = { '부처님오신날': '부처님', '대체공휴일': '대체' };

  function holidayOf(date) { return HOLIDAYS[date] || ''; }

  /* 칸에 넣을 짧은 이름 — 여러 공휴일이 겹친 날은 앞의 것만 */
  function holidayShort(name) {
    var first = String(name || '').split('·')[0];
    return HOLIDAY_SHORT[first] || first;
  }


  function readCfg() {
    try {
      var d = JSON.parse(root.localStorage.getItem('reading-app:sync') || 'null') || {};
      st.token = typeof d.token === 'string' ? d.token : '';
      st.repo = typeof d.repo === 'string' && d.repo ? d.repo : '';
    } catch (e) { st.token = ''; }
  }

  /* ---------------- 자료 ---------------- */

  function normalizeEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var date = String(raw.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    var stickers = Array.isArray(raw.stickers) ? raw.stickers.map(function (s) {
      if (!s || !s.kind) return null;
      return {
        id: String(s.id || ('s' + Math.random().toString(36).slice(2, 8))),
        kind: String(s.kind),
        x: Math.min(1, Math.max(0, Number(s.x) || 0.5)),
        y: Math.min(1, Math.max(0, Number(s.y) || 0.5)),
        /* 크기를 저장하지 않은 옛 기록은 1(처음 크기)로 그대로 이어집니다. */
        scale: clampScale(s.scale)
      };
    }).filter(Boolean) : [];
    /* 글상자 — 새 형식(texts 배열)이 있으면 그대로 읽고, 없으면 예전 한 개짜리
       글상자(text·textColor·textPos)를 읽을 때만 배열 하나로 바꿔 넣습니다. */
    var addedTexts = [];
    var usedTextIds = {};
    if (Array.isArray(raw.texts)) {
      raw.texts.forEach(function (t, i) {
        var it = normalizeTextItem(t, usedTextIds, i);
        if (it) addedTexts.push(it);
      });
    }
    if (!addedTexts.length) addedTexts = legacyTextsOf(raw);
    var firstText = addedTexts[0] || null;
    var drawing = typeof raw.drawing === 'string' && /^data:image\//.test(raw.drawing) ? raw.drawing : '';
    var photo = typeof raw.photo === 'string' && /^data:image\//.test(raw.photo) ? raw.photo : '';
    return {
      date: date,
      texts: addedTexts,
      /* 옛 버전 앱과의 호환 — 첫 글상자를 예전 단일 글상자 필드에도 비춰 둡니다. */
      text: firstText ? firstText.text : '',
      textColor: firstText ? firstText.color : (isHex6(raw.textColor) ? raw.textColor.toLowerCase() : DEFAULT_INK),
      textPos: firstText ? { x: firstText.x, y: firstText.y, scale: firstText.scale } : textPosOf(raw.textPos),
      drawing: drawing,
      photo: photo,
      stickers: stickers,
      updatedAt: String(raw.updatedAt || '')
    };
  }

  function normalizeList(list) {
    var out = [];
    (list || []).forEach(function (raw) {
      var e = normalizeEntry(raw);
      if (e) out.push(e);
    });
    return out;
  }

  function sortedEntries() {
    return Object.keys(st.entries).sort().map(function (k) { return st.entries[k]; });
  }

  /* 기록 한 칸의 내용 지문 — 저장 시각이 같아도 사진·그림·글씨·스티커가 다르면
     다른 기록으로 봅니다(사진 없이 저장해 둔 옛 화면이 사진을 가리지 않게). */
  function entrySignature(e) {
    if (!e) return '';
    return [
      e.updatedAt || '',
      (e.photo || '').length,
      (e.drawing || '').length,
      /* 글상자 하나하나의 글·색·자리·크기·너비 — 하나라도 다르면 다른 기록입니다. */
      (e.texts || []).map(textSignature).join(';'),
      (e.stickers || []).length
    ].join('|');
  }

  function textSignature(t) {
    if (!t) return '';
    return [String(t.text || ''), t.color || '',
      Math.round(Number(t.x) * 1000), Math.round(Number(t.y) * 1000),
      Math.round(clampTextScale(t.scale) * 100),
      t.w === null || t.w === undefined ? '' : Math.round(clampTextW(t.w) * 1000)].join(',');
  }

  /* 시각이 같을 때는 내용이 더 많은 쪽(사진 → 그림 → 글씨 → 스티커 순)을 남깁니다. */
  function richerEntry(a, b) {
    function rank(e) {
      return [e && e.photo ? 1 : 0, e && e.drawing ? 1 : 0,
        e && e.texts ? e.texts.length : 0, e && e.stickers ? e.stickers.length : 0];
    }
    var ra = rank(a);
    var rb = rank(b);
    for (var i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) return ra[i] > rb[i] ? a : b;
    }
    return a;
  }

  function mergeEntries(local, remote) {
    var map = {};
    (local || []).forEach(function (e) { if (e && e.date) map[e.date] = e; });
    (remote || []).forEach(function (e) {
      if (!e || !e.date) return;
      var known = map[e.date];
      var a = Date.parse(e.updatedAt || '') || 0;
      var b = known ? (Date.parse(known.updatedAt || '') || 0) : -1;
      if (!known || a > b) map[e.date] = e;
      else if (a === b && entrySignature(known) !== entrySignature(e)) map[e.date] = richerEntry(known, e);
    });
    return map;
  }

  function payloadOf() {
    var list = sortedEntries();
    return {
      app: '나만의 기록',
      kind: 'diary',
      version: 1,
      updatedAt: new Date().toISOString(),
      count: list.length,
      entries: list
    };
  }

  /* ---------------- 저장 ---------------- */

  function setStatus(text, stamp) {
    st.status = text;
    if (stamp !== undefined) st.stamp = stamp;
    renderStatus();
  }

  function renderStatus() {
    if (!els.status) return;
    var bits = [st.status];
    if (st.stamp) bits.push(st.stamp);
    els.status.textContent = bits.filter(Boolean).join(' · ');
    els.status.setAttribute('data-tone', st.token ? '' : 'local');
  }

  function saveLocalSoon() {
    clearTimeout(st.localTimer);
    st.localTimer = setTimeout(function () {
      st.localTimer = null;
      var v = vault();
      if (!v || !v.isUnlocked()) return;
      v.localSet(LS_NAME, { entries: sortedEntries(), updatedAt: new Date().toISOString() });
    }, 400);
  }

  function schedulePush(delay) {
    readCfg();
    if (!st.token) { st.dirty = true; setStatus('이 기기에만 저장됨'); return; }
    clearTimeout(st.pushTimer);
    st.pushTimer = setTimeout(function () {
      st.pushTimer = null;
      push();
    }, typeof delay === 'number' ? delay : PUSH_DELAY);
  }

  function push() {
    var v = vault();
    readCfg();
    if (!v || !v.isUnlocked()) return Promise.resolve({ ok: false });
    if (!st.token) {
      st.dirty = true;
      setStatus('이 기기에만 저장됨');
      return Promise.resolve({ ok: false, local: true });
    }
    setStatus('저장 중…');
    return v.writeEnc(FILE, payloadOf(), st.sha, '나의 하루 기록 암호화 저장').then(function (r) {
      st.sha = r.sha || st.sha;
      st.dirty = false;
      setStatus('저장됨', hm(new Date().toISOString()));
      return { ok: true };
    }, function (err) {
      st.dirty = true;
      setStatus((err && err.message) || '저장하지 못했어요');
      return { ok: false, error: err };
    });
  }

  /* 합친 기록을 화면과 이 기기 저장소에 반영합니다.
     사진·그림·글씨 중 하나라도 달라졌으면 무조건 다시 그립니다. */
  function applyMerged(merged) {
    var changed = false;
    Object.keys(merged).forEach(function (k) {
      var before = st.entries[k];
      if (!before || entrySignature(before) !== entrySignature(merged[k])) changed = true;
      st.entries[k] = merged[k];
    });
    if (changed) {
      saveLocalSoon();
      renderMonths(false);
    }
    return changed;
  }

  /* 원격 기록을 받아 이 기기 기록과 합칩니다.
     allowPush가 참이면(☁️ 동기화 버튼) 이 기기에만 있는 칸도 GitHub에 올립니다. */
  function mergeRemote(allowPush) {
    var v = vault();
    readCfg();
    if (!v || !v.isUnlocked() || !st.started) return Promise.resolve({ ok: false });
    if (st.loading) return Promise.resolve({ ok: false, busy: true });
    st.loading = true;
    return v.readEnc(FILE).then(function (r) {
      st.loading = false;
      if (!r || r.missing) {
        if (!st.token) setStatus('이 기기에만 저장됨');
        if (!allowPush || !Object.keys(st.entries).length) return { ok: true, empty: true };
        return push().then(function (p) { return { ok: !!(p && p.ok), pushed: !!(p && p.ok) }; });
      }
      if (r.sha) st.sha = r.sha;
      var remote = normalizeList((r.data && r.data.entries) || []);
      var merged = mergeEntries(sortedEntries(), remote);
      var changed = applyMerged(merged);

      /* 원격에 없는 칸이나 내용이 다른 칸이 있으면 이 기기 것을 올립니다. */
      if (allowPush) {
        var remoteSig = {};
        remote.forEach(function (e) { remoteSig[e.date] = entrySignature(e); });
        var needPush = Object.keys(merged).length !== Object.keys(remoteSig).length;
        if (!needPush) {
          Object.keys(merged).forEach(function (k) {
            if (remoteSig[k] !== entrySignature(merged[k])) needPush = true;
          });
        }
        if (needPush) {
          return push().then(function (p) {
            return { ok: !!(p && p.ok), pushed: !!(p && p.ok), changed: changed };
          });
        }
      }
      if (st.token) setStatus('저장됨', hm(new Date().toISOString()));
      st.remoteReady = true;
      if (st.pendingEngDates) syncEnglishDays(st.pendingEngDates);
      return { ok: true, changed: changed };
    }, function (err) {
      st.loading = false;
      st.remoteReady = true;
      if (st.pendingEngDates) syncEnglishDays(st.pendingEngDates);
      setStatus((err && err.message) || '기록을 확인하지 못했어요');
      return { ok: false, error: err };
    });
  }

  /* 영어 탭 연동 — 공부 완료한 날에 '영어' 스티커를 자동으로 붙이고 뗍니다. */
  var ENG_DISMISSED_KEY = 'my_library_eng_dismissed_v1';
  function readEngDismissed() {
    try { return JSON.parse(localStorage.getItem(ENG_DISMISSED_KEY) || '{}') || {}; }
    catch (_) { return {}; }
  }
  function isEngDismissed(date) {
    return !!readEngDismissed()[date];
  }
  function setEngDismissed(date, flag) {
    try {
      var m = readEngDismissed();
      if (flag) m[date] = 1;
      else delete m[date];
      localStorage.setItem(ENG_DISMISSED_KEY, JSON.stringify(m));
    } catch (_) {}
  }

  function hasEnglishSticker(e) {
    return !!(e && Array.isArray(e.stickers) && e.stickers.some(function (s) { return s && s.kind === '영어'; }));
  }

  function applyEnglishStickerToEntry(date, on) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false;
    var prev = st.entries[date];
    var now = new Date().toISOString();
    if (on) {
      if (hasEnglishSticker(prev)) return false;
      var stk = { id: 'stk-eng-' + date, kind: '영어', x: 0.78, y: 0.24, scale: 1 };
      if (prev) {
        prev.stickers = (prev.stickers || []).concat([stk]);
        prev.updatedAt = now;
      } else {
        st.entries[date] = {
          date: date,
          texts: [],
          text: '',
          textColor: DEFAULT_INK,
          textPos: textPosOf(null),
          drawing: '',
          photo: '',
          stickers: [stk],
          updatedAt: now,
          createdAt: now
        };
      }
      return true;
    } else {
      if (!hasEnglishSticker(prev)) return false;
      var rest = (prev.stickers || []).filter(function (s) { return s && s.kind !== '영어'; });
      if (!(prev.texts && prev.texts.length) && !prev.text && !prev.drawing && !prev.photo && !rest.length) {
        delete st.entries[date];
      } else {
        prev.stickers = rest;
        prev.updatedAt = now;
      }
      return true;
    }
  }

  function setEnglishSticker(date, on) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return;
    setEngDismissed(date, !on);
    if (!applyEnglishStickerToEntry(date, !!on)) return;
    saveLocalSoon();
    schedulePush();
    if (st.started) renderMonths(false);
  }

  function syncEnglishDays(dates) {
    st.pendingEngDates = Array.isArray(dates) ? dates.slice() : [];
    if (!st.started || !st.remoteReady) return;
    var changed = false;
    st.pendingEngDates.forEach(function (d) {
      if (!d || isEngDismissed(d)) return;
      if (applyEnglishStickerToEntry(d, true)) changed = true;
    });
    if (changed) {
      saveLocalSoon();
      schedulePush();
      renderMonths(false);
    }
  }

  /* 다른 기기 기록 받아 합치기(올리지는 않습니다). */
  function pull() { return mergeRemote(false); }

  /* ☁️ 동기화 버튼·자동 동기화에서 부르는 한 번에 맞추기(받고 → 다르면 올리기). */
  function syncWithRemote() { return mergeRemote(true); }

  /* 나만의 기록의 ☁️ 동기화에 하루 기록을 함께 묶습니다. */
  function registerSync() {
    var s = root.ShelfSync;
    if (!s || typeof s.registerExtra !== 'function') return;
    s.registerExtra('diary', {
      label: '하루',
      unit: '일',
      count: function () { return st.started ? Object.keys(st.entries).length : null; },
      sync: function () { return syncWithRemote(); },
      push: push
    });
  }

  function startPolling() {
    readCfg();
    if (st.pollTimer || !st.token) return;
    st.pollTimer = setInterval(function () {
      if (document.hidden) return;
      if (st.dirty) return;
      pull();
    }, POLL_MS);
  }

  function stopPolling() {
    if (st.pollTimer) clearInterval(st.pollTimer);
    st.pollTimer = null;
  }

  /* ---------------- 시작 / 잠금 ---------------- */

  function start() {
    bindOnce();
    st.started = true;
    readCfg();
    var v = vault();
    if (!v || !v.isUnlocked()) return Promise.resolve({ ok: false });
    return v.localGet(LS_NAME).then(function (local) {
      if (local && Array.isArray(local.entries)) {
        normalizeList(local.entries).forEach(function (e) { st.entries[e.date] = e; });
      }
      setStatus(st.token ? '확인 중…' : '이 기기에만 저장됨');
      drawYearSelect();
      renderMonths(true);
      return pull().then(function () {
        startPolling();
        st.dirtyPrev = st.dirty;
        if (st.dirty && st.token) schedulePush(1200);
        return { ok: true };
      });
    }, function () {
      drawYearSelect();
      renderMonths(true);
      return { ok: true };
    });
  }

  function lock() {
    clearTimeout(st.pushTimer);
    clearTimeout(st.localTimer);
    stopPolling();
    st.entries = {};
    st.sha = null;
    st.started = false;
    st.months = [];
    st.dirty = false;
    if (els.months) els.months.innerHTML = '';
    if (els.modal && !els.modal.hidden) closeEditor(true);
  }

  function count() { return Object.keys(st.entries).length; }

  /* ---------------- 달력 그리기 ---------------- */

  function startMonthOf(year) {
    return FIRST_MONTH[year] || 1;
  }

  function yearOptions() {
    var list = [];
    for (var y = FIRST_YEAR; y <= LAST_YEAR; y++) list.push(y);
    if (list.indexOf(st.year) < 0) list.push(st.year);
    return list.sort(function (a, b) { return a - b; });
  }

  /* 연도 선택: 화살표(▾)를 눌러 고르는 드롭다운 하나로 그립니다. */
  function drawYearSelect() {
    if (!els.years) return;
    var sel = $('diary-year-select');
    if (!sel) {
      els.years.innerHTML = '<select id="diary-year-select" class="year-select" aria-label="연도 선택"></select>';
      sel = $('diary-year-select');
    }
    var list = yearOptions();
    var key = list.join(',');
    if (sel.getAttribute('data-years') !== key) {
      sel.innerHTML = list.map(function (y) {
        return '<option value="' + y + '">' + y + '</option>';
      }).join('');
      sel.setAttribute('data-years', key);
    }
    if (sel.value !== String(st.year)) sel.value = String(st.year);
  }

  function resetMonths() {
    st.months = [{ y: st.year, m: startMonthOf(st.year) }];
  }

  function nextMonthOf(m) {
    var y = m.y, mo = m.m + 1;
    if (mo > 12) { y += 1; mo = 1; }
    return { y: y, m: mo };
  }

  function stickerInner(kind) {
    var s = STICKER_MAP[kind];
    return s && s.svg ? s.svg : '';
  }

  /* 이모지 스티커의 그림. 모르는 kind('e:' + 이모지)도 그대로 그려서
     다른 기기가 먼저 붙인 스티커도 이 기기에서 보입니다. */
  function stickerEmoji(kind) {
    var s = STICKER_MAP[kind];
    if (s && s.emoji) return s.emoji;
    return String(kind || '').indexOf('e:') === 0 ? String(kind).slice(2) : '';
  }

  function stickerImage(kind) {
    var s = STICKER_MAP[kind];
    return s && s.img ? s.img : '';
  }

  /* ---------------- 이모지 전체 검색 ---------------- */

  function normalizeSearch(q) {
    return String(q == null ? '' : q).toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /* 이모지를 늘 제일 밝은 피부톤(🏻)으로 돌려줍니다. 피부톤을 받지 않는 이모지는 그대로이고,
     이미 톤이 붙은 이모지(👍🏼 등)도 기준형의 제일 밝은 톤(👍🏻)으로 맞춥니다.
     예전에 저장된 스티커는 kind 를 그대로 그리므로(renderStickers) 바뀌지 않습니다. */
  function toneEmoji(em) {
    var arr = emojiToned[em];
    return (arr && arr[0]) ? arr[0] : em;
  }

  /* emoji-ko.json을 항목별로 색인합니다. 항목: [이모지, 이름, 키워드(공백 구분), 묶음 번호, (피부톤 5종)] */
  function buildEmojiIndex(data) {
    var items = (data && data.items) || [];
    var groups = (data && data.groups) || [];
    var idx = [];
    var toned = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var e = it[0], label = it[1] || '', tags = it[2] || '', g = it[3];
      var skins = (it[4] && it[4].length === 5) ? it[4] : null;
      var words = String(tags).split(' ').filter(function (w) { return !!w; });
      var rec = {
        e: e,
        label: label,
        tags: tags,
        group: g,
        skins: skins,
        _l: label.toLowerCase(),
        _t: String(tags).toLowerCase(),
        _w: words.map(function (w) { return w.toLowerCase(); }),
        _g: String(groups[g] || '').toLowerCase()
      };
      idx.push(rec);
      if (skins) {
        toned[e] = skins;
        for (var k = 0; k < skins.length; k++) toned[skins[k]] = skins;
      }
    }
    emojiIndex = idx;
    emojiToned = toned;
  }

  function ensureEmojiData() {
    if (emojiIndex) return null;
    if (emojiLoad) return emojiLoad;
    emojiFailed = false;
    var fetcher = root.fetch || (typeof fetch === 'function' ? fetch : null);
    if (!fetcher) { emojiFailed = true; return null; }
    emojiLoad = fetcher.call(root, EMOJI_FILE, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res || !res.ok) throw new Error('emoji-ko.json ' + (res ? res.status : ''));
        return res.json();
      })
      .then(function (data) {
        buildEmojiIndex(data);
        emojiLoad = 'done';
        if (els.stkPanel && !els.stkPanel.hidden) drawStickerPanel();
        return emojiIndex;
      })
      .catch(function () {
        emojiFailed = true;
        emojiLoad = null;
        if (els.stkPanel && !els.stkPanel.hidden) drawStickerPanel();
        return null;
      });
    return emojiLoad;
  }

  /* 검색 점수 — 작을수록 위. 이름 정확히(0) → 키워드 정확히(1) → 이름이 이 낱말로 시작(2)
     → 이름에 포함(3) → 키워드가 이 낱말로 시작(4) → 키워드에 포함(5) → 묶음 이름에 포함(6).
     여러 낱말을 띄어 쓰면 모든 낱말이 맞는 이모지만 남기고 점수를 더합니다. */
  function scoreEmoji(rec, tokens) {
    var total = 0;
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      var s = -1;
      if (rec._l === t) s = 0;
      else if (rec._w.indexOf(t) >= 0) s = 1;
      else if (rec._l.indexOf(t) === 0) s = 2;
      else if (rec._l.indexOf(t) > 0) s = 3;
      else {
        var words = rec._w;
        for (var j = 0; j < words.length; j++) {
          if (words[j].indexOf(t) === 0) { s = 4; break; }
        }
        if (s < 0) {
          if (rec._t.indexOf(t) >= 0) s = 5;
          else if (rec._g.indexOf(t) >= 0) s = 6;
          else return -1;
        }
      }
      total += s;
    }
    return total;
  }

  function searchEmoji(q) {
    var norm = normalizeSearch(q);
    if (!norm || !emojiIndex) return null;
    var tokens = norm.split(' ');
    var hits = [];
    for (var i = 0; i < emojiIndex.length; i++) {
      var s = scoreEmoji(emojiIndex[i], tokens);
      if (s >= 0) hits.push({ i: i, s: s });
    }
    hits.sort(function (a, b) { return a.s - b.s || a.i - b.i; });
    var out = [];
    var n = Math.min(hits.length, SEARCH_MAX);
    for (var k = 0; k < n; k++) out.push(emojiIndex[hits[k].i]);
    return { total: hits.length, items: out };
  }

  /* 그림 스티커(캐릭터·손그림·사진)를 이름과 검색어(keywords)로 찾습니다.
     이모지는 emoji-ko.json 전체 검색이 따로 맡으므로 여기서는 건너뜁니다. */
  function searchStickerDefs(q) {
    var norm = normalizeSearch(q);
    if (!norm) return [];
    var tokens = norm.split(' ');
    var out = [];
    for (var i = 0; i < STICKERS.length; i++) {
      var s = STICKERS[i];
      if (s.emoji) continue;
      var hay = (s.label + ' ' + s.id + ' ' + ((s.keywords || []).join(' '))).toLowerCase();
      var ok = true;
      for (var j = 0; j < tokens.length; j++) {
        if (hay.indexOf(tokens[j]) < 0) { ok = false; break; }
      }
      if (ok) out.push(s);
    }
    return out;
  }

  /* 그림 스티커 고르기 버튼 하나 — 패널 기본 목록과 검색 결과가 같은 모양을 씁니다. */
  function stickerPickHTML(s) {
    var inner;
    if (s.img) inner = '<img class="stk-img-pick" src="' + s.img + '" alt="" loading="lazy" decoding="async">';
    else inner = '<span class="dstk-svg">' + stickerIcon(s.id, 'pick') + '</span>';
    return '<button type="button" class="dstk-pick" data-sticker="' + esc(s.id) + '" aria-label="' + esc(s.label) + '" title="' + esc(s.label) + '">'
      + inner + '</button>';
  }

  /* 이모지 고르기 버튼 하나 — 하트 5종은 기존 heartSvg(순수 채움 SVG)로 그려 한결같이 보입니다.
     누르면 붙는 kind는 기존과 똑같이 'e:' + 이모지 입니다. */
  function emojiPickHTML(emoji, label) {
    var id = 'e:' + emoji;
    var s = STICKER_MAP[id];
    var inner;
    if (s && s.svg) inner = '<span class="dstk-svg">' + stickerIcon(id, 'pick') + '</span>';
    else inner = '<span class="dstk-em" aria-hidden="true">' + esc(emoji) + '</span>';
    return '<button type="button" class="dstk-pick" data-sticker="' + esc(id) + '" aria-label="' + esc(label) + '" title="' + esc(label) + '">'
      + inner + '</button>';
  }

  function findSticker(id) {
    for (var i = 0; i < ed.stickers.length; i++) {
      if (ed.stickers[i].id === id) return ed.stickers[i];
    }
    return null;
  }

  /* 저장된 크기 — 값이 없거나 잘못된 값이면 1, 0.5~2.6 사이로 다듬습니다. */
  function clampScale(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) n = 1;
    n = Math.round(n * 100) / 100;
    return Math.min(STK_MAX, Math.max(STK_MIN, n));
  }

  /* 0~1 정규화 좌표 — 값이 없으면 기본 자리, 넘치면 보드 안으로 다듬습니다. */
  function clamp01(v, dflt) {
    var n = Number(v);
    if (!isFinite(n)) n = dflt;
    return Math.min(1, Math.max(0, n));
  }

  /* 글상자 글자 크기 — 스티커(0.5~2.6)와 따로 0.3~4.0배까지. */
  function clampTextScale(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) n = 1;
    n = Math.round(n * 100) / 100;
    return Math.min(TXT_MAX, Math.max(TXT_MIN, n));
  }

  /* 글상자 너비 — 카드 너비의 4%~100%. 값이 없으면(null) 글 길이에 맞춘 자동 너비입니다. */
  function clampTextW(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    n = Math.round(n * 10000) / 10000;
    return Math.min(TXT_W_MAX, Math.max(TXT_W_MIN, n));
  }

  /* 글상자 자리·크기 — 저장값이 없거나 옛 기록이면 보드 가운데·100%로 맞춥니다. */
  function textPosOf(raw) {
    var p = raw && typeof raw === 'object' ? raw : {};
    return {
      x: clamp01(p.x, TEXT_DEFAULT.x),
      y: clamp01(p.y, TEXT_DEFAULT.y),
      scale: clampTextScale(p.scale)
    };
  }

  /* 새 글상자 id — 스티커('s…')·옛 글상자('txt')와 겹치지 않게 't…'. */
  function newTextId() {
    var id;
    do { id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    while (findText(id));
    return id;
  }

  function findText(id) {
    for (var i = 0; i < ed.texts.length; i++) {
      if (ed.texts[i].id === id) return ed.texts[i];
    }
    return null;
  }

  function isTextId(id) { return id === DRAFT_ID || !!findText(id); }

  function textInfo(t) {
    return { id: t.id, x: t.x, y: t.y, scale: clampTextScale(t.scale) };
  }

  /* 저장된 글상자 하나를 다듬습니다 — 글(trim 후 빈 글은 버림)·색·자리·크기·너비.
     id가 없는 옛 기록은 첫 글상자는 'txt', 그 뒤는 't1'·'t2'…로 고정해 늘 같은 id가 되게 합니다. */
  function normalizeTextItem(raw, used, idx) {
    if (!raw || typeof raw !== 'object') return null;
    var text = String(raw.text === null || raw.text === undefined ? '' : raw.text);
    if (!text.trim()) return null;
    var id = typeof raw.id === 'string' && raw.id && raw.id !== DRAFT_ID ? raw.id : '';
    if (!id || used[id]) {
      id = idx === 0 ? TEXT_ID : 'txt' + idx;
      var n = idx;
      while (used[id]) { n += 1; id = 'txt' + n; }
    }
    used[id] = 1;
    var p = textPosOf(raw);
    return {
      id: id,
      text: text,
      color: isHex6(raw.color) ? raw.color.toLowerCase() : DEFAULT_INK,
      x: p.x, y: p.y, scale: p.scale,
      w: clampTextW(raw.w)
    };
  }

  /* 예전 한 개짜리 글상자(text·textColor·textPos) → 글상자 배열 한 개. */
  function legacyTextsOf(raw) {
    var text = String(raw.text || '');
    if (!text.trim()) return [];
    var p = textPosOf(raw.textPos);
    return [{
      id: TEXT_ID,
      text: text,
      color: isHex6(raw.textColor) ? raw.textColor.toLowerCase() : DEFAULT_INK,
      x: p.x, y: p.y, scale: p.scale,
      w: null
    }];
  }

  /* 앨범 칸·보드에 내보낼 글상자들 — 저장된 항목의 texts를 그대로 복사합니다. */
  function textsOfEntry(e) {
    if (!e || !Array.isArray(e.texts)) return [];
    return e.texts.map(function (t) {
      return {
        id: t.id, text: String(t.text || ''), color: t.color,
        x: clamp01(t.x, TEXT_DEFAULT.x), y: clamp01(t.y, TEXT_DEFAULT.y),
        scale: clampTextScale(t.scale), w: clampTextW(t.w)
      };
    });
  }

  //__NEXT_MARK__
  /* 스티커든 글상자든 같은 방식으로 다루기 위한 하나의 문 — id로 자리·크기를 꺼냅니다. */
  function itemInfo(id) {
    if (id === DRAFT_ID) return ed.draft ? textInfo(ed.draft) : null;
    var t = findText(id);
    if (t) return textInfo(t);
    return findSticker(id);
  }

  function itemNode(id) {
    if (!els.layer) return null;
    var nodes = els.layer.querySelectorAll('[data-stk-id]');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute('data-stk-id') === id) return nodes[i];
    }
    return null;
  }

  function setItemPos(id, x, y) {
    if (id === DRAFT_ID) { if (ed.draft) { ed.draft.x = x; ed.draft.y = y; } return; }
    var t = findText(id);
    if (t) { t.x = x; t.y = y; return; }
    var s = findSticker(id);
    if (s) { s.x = x; s.y = y; }
  }

  /* 스티커 상자의 한 변(보드 너비 기준 %) — 그림 스티커는 안쪽 여백이 있어 조금 큽니다. */
  function stickerWidth(kind, scale) {
    var base = stickerImage(kind) ? 13 : 11;
    return Math.round(base * clampScale(scale) * 100) / 100;
  }

  function scaleLabel(scale) { return Math.round((Number(scale) || 1) * 100) + '%'; }

  /* 캔버스·달력 칸 모두 같은 상자에 담아 크기·그림자·미리보기가 똑같이 동작합니다.
     사진 스티커(img) → 그린 그림(svg: 손그림·하트) → 이모지 글꼴 순서로 그립니다. */
  function stickerIcon(kind, cls) {
    var img = stickerImage(kind);
    if (img) {
      return '<img class="stk stk-img ' + (cls || '') + '" src="' + img + '" alt="" loading="lazy" decoding="async">';
    }
    var inner = stickerInner(kind);
    if (inner) {
      return '<svg class="stk ' + (cls || '') + '" viewBox="0 0 40 40" aria-hidden="true" focusable="false">' + inner + '</svg>';
    }
    var em = stickerEmoji(kind);
    if (em) {
      return '<svg class="stk emo ' + (cls || '') + '" viewBox="0 0 40 40" aria-hidden="true" focusable="false">'
        + '<text x="20" y="20" text-anchor="middle" dominant-baseline="central" font-size="31">' + esc(em) + '</text></svg>';
    }
    return '<svg class="stk ' + (cls || '') + '" viewBox="0 0 40 40" aria-hidden="true" focusable="false"></svg>';
  }

  /* 자판 기록 글상자 하나 — 확대 보드에서는 스티커처럼 끌어 옮기고 ↘/−·+로 글자 크기를,
     ↔ 손잡이로 좌우 너비를 바꾸고, 달력 칸에서는 보드와 똑같은 자리·비율로 보기만 합니다.
     box = { id, text, color, x, y, scale, w } (w가 없으면 글 길이에 맞는 자동 너비). */
  function textItemHTML(box, viewOnly, hasBg) {
    var p = textPosOf(box);
    var isDraft = box.id === DRAFT_ID;
    /* 미리보기(아직 추가 전)는 지금 고른 색(ed.color)을 그대로 따라가고,
       이미 올려 둔 글상자는 만들 때 굳은 자기 색(box.color)을 씁니다. */
    var tcol = isDraft
      ? (isHex6(ed.color) ? ed.color.toLowerCase() : DEFAULT_INK)
      : (isHex6(box.color) ? box.color.toLowerCase() : DEFAULT_INK);
    var w = clampTextW(box.w);
    var selected = isDraft ? ed.selected === DRAFT_ID : ed.selected === box.id;
    var cls = 'dstk-item dtxt-item'
      + (viewOnly ? ' is-static' : '')
      + (hasBg ? ' has-bg' : '')
      + (isDraft ? ' is-draft' : '')
      + (!viewOnly && selected ? ' is-selected' : '');
    var style = 'left:' + (p.x * 100) + '%;top:' + (p.y * 100) + '%;--tsc:' + p.scale + ';--tcol:' + tcol
      + (w ? ';width:' + (w * 100) + '%' : '');
    var html = '<div class="' + cls + '" data-stk-id="' + esc(box.id) + '" data-scale="' + p.scale + '"'
      + ' style="' + style + '">'
      + '<span class="dtxt-body">' + esc(box.text) + '</span>';
    if (viewOnly) return html + '</div>';
    return html
      + '<button type="button" class="dstk-del" data-stk-del="' + esc(box.id) + '" aria-label="글상자 지우기">×</button>'
      + '<span class="dstk-size">'
      + (isDraft ? '' : '<button type="button" class="dstk-edit" data-txt-edit="' + esc(box.id) + '" aria-label="글 고치기" title="글 고치기">✏️</button>')
      + '<button type="button" class="dstk-step" data-stk-step="-1" aria-label="글 작게" title="작게">−</button>'
      + '<span class="dstk-pct" aria-hidden="true">' + scaleLabel(p.scale) + '</span>'
      + '<button type="button" class="dstk-step" data-stk-step="1" aria-label="글 크게" title="크게">+</button>'
      + '</span>'
      + '<button type="button" class="dstk-handle" data-stk-handle="1" aria-label="끌어서 글 크기 조절" title="끌어서 크기 조절">↘</button>'
      + '<button type="button" class="dstk-w" data-txt-width="1" aria-label="끌어서 글상자 좌우 너비 조절" title="끌어서 좌우 너비 조절">↔</button>'
      + '</div>';
  }

  function entryOf(date) { return st.entries[date] || null; }

  function weekdayOf(y, m, d) { return new Date(y, m - 1, d).getDay(); }

  /* 날짜 숫자 — 달력 칸과 확대 보드가 같은 클래스를 써서 위치·색·모양이 같습니다.
     일요일은 빨강, 토요일은 파랑, 기록이 있으면 진한 색, 오늘이면 동그라미 배경. */
  function dnumClass(y, m, d, hasEntry) {
    var wd = weekdayOf(y, m, d);
    var date = dateKey(y, m, d);
    var cls = 'dnum';
    if (holidayOf(date)) cls += ' hol';
    if (wd === 0) cls += ' sun';
    else if (wd === 6) cls += ' sat';
    if (hasEntry) cls += ' has';
    if (date === todayKey()) cls += ' today';
    return cls;
  }

  /* 달력 칸 = 확대 모달의 보드와 똑같은 카드 한 장.
     날짜 숫자(좌상단) → 손글씨 그림 → 스티커(x·y 비율 그대로) 순서로 겹쳐
     확대했을 때와 같은 그림이 되도록 그립니다. */
  function dayCellHTML(y, m, d) {
    var date = dateKey(y, m, d);
    var e = entryOf(date);
    var hol = holidayOf(date);
    var cls = 'dday';
    if (e) cls += ' has';
    if (hol) cls += ' hol';
    if (date === todayKey()) cls += ' today';

    var card = '<span class="' + dnumClass(y, m, d, !!e) + '">' + d + '</span>';
    if (e && e.photo) {
      card = '<img class="dphoto" src="' + e.photo + '" alt="" loading="lazy" decoding="async">' + card;
    }
    if (e && e.drawing) {
      card += '<img class="ddraw" src="' + e.drawing + '" alt="" loading="lazy" decoding="async">';
    }
    if (e && e.stickers && e.stickers.length) {
      card += e.stickers.map(function (s) {
        return '<span class="dstk-item' + (stickerImage(s.kind) ? ' is-img' : '') + '"'
          + ' style="left:' + (s.x * 100) + '%;top:' + (s.y * 100) + '%;width:' + stickerWidth(s.kind, s.scale) + '%">'
          + stickerIcon(s.kind) + '</span>';
      }).join('');
    }
    /* 공휴일 이름 — 사진·손글씨를 가리지 않게 칸 아래에 작고 반투명하게 */
    if (hol) card += '<span class="dhol">' + esc(holidayShort(hol)) + '</span>';

    /* 자판 기록 — 올려 둔 글상자들을 카드 안에 같은 자리·비율로 겹쳐 그립니다(칸 크기를 밀지 않습니다). */
    if (e && e.texts && e.texts.length) {
      card += e.texts.map(function (t) { return textItemHTML(t, true, !!e.photo); }).join('');
    }
    return '<button type="button" class="' + cls + '" data-date="' + date + '"'
      + ' aria-label="' + y + '년 ' + m + '월 ' + d + '일' + (hol ? ' ' + esc(hol) : '') + ' 열기"'
      + (hol ? ' title="' + esc(hol) + '"' : '') + '>'
      + '<span class="dcard">' + card + '</span>'
      + '</button>';
  }

  function monthHTML(y, m) {
    var blanks = firstWeekday(y, m);
    var total = daysInMonth(y, m);
    var cells = '';
    for (var i = 0; i < blanks; i++) cells += '<span class="dday blank" aria-hidden="true"></span>';
    for (var d = 1; d <= total; d++) cells += dayCellHTML(y, m, d);
    var tail = (blanks + total) % 7;
    if (tail) for (var k = 0; k < 7 - tail; k++) cells += '<span class="dday blank" aria-hidden="true"></span>';
    var label = y + '년 ' + m + '월';
    var n = 0;
    for (var dd = 1; dd <= total; dd++) if (entryOf(dateKey(y, m, dd))) n++;
    return '<section class="dmonth" data-month="' + y + '-' + pad(m) + '">'
      + '<header class="dmonth-head"><span class="dmonth-title">' + label + '</span>'
      + (n ? '<span class="dmonth-count">' + n + '일 기록</span>' : '')
      + '</header>'
      + '<div class="dweek" aria-hidden="true"><span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="sat">토</span></div>'
      + '<div class="dgrid">' + cells + '</div>'
      + '</section>';
  }

  function renderMonths(reset) {
    if (!els.months) return;
    if (reset) resetMonths();
    if (!st.months.length) resetMonths();
    var html = st.months.map(function (mm) { return monthHTML(mm.y, mm.m); }).join('');
    els.months.innerHTML = html;
    if (reset) window.scrollTo(0, 0);
    observeSentinel();
  }

  /* 스크롤을 내리면 다음 달을 이어 붙입니다. */
  function appendMonth() {
    if (!st.months.length || st.months.length >= MAX_MONTHS) return false;
    var last = st.months[st.months.length - 1];
    st.months.push(nextMonthOf(last));
    var mm = st.months[st.months.length - 1];
    if (!els.months) return false;
    els.months.insertAdjacentHTML('beforeend', monthHTML(mm.y, mm.m));
    return true;
  }

  function observeSentinel() {
    if (!els.sentinel) return;
    if (!('IntersectionObserver' in root)) return;
    if (st.observer) return;
    st.observer = new root.IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        if (appendMonth()) {
          /* 한 번에 너무 많이 붙지 않게 잠깐 미룹니다. */
          setTimeout(function () { observeCheck(); }, 80);
        }
      });
    }, { rootMargin: '600px 0px' });
    st.observer.observe(els.sentinel);
  }

  /* 새로 붙인 달로 화면이 아직 짧으면 한 번 더 붙입니다. */
  function observeCheck() {
    if (!els.sentinel || !els.months) return;
    var rect = els.sentinel.getBoundingClientRect();
    if (rect.top < (root.innerHeight || 800) + 600) {
      if (appendMonth()) setTimeout(observeCheck, 60);
    }
  }

  function setYear(year) {
    if (!year || isNaN(year)) return;
    st.year = year;
    drawYearSelect();
    renderMonths(true);
  }

  function show() {
    bindOnce();
    st.shown = true;
    if (!st.started) start();
    else {
      drawYearSelect();
      if (!els.months.children.length) renderMonths(true);
      /* 탭을 열 때마다 최신 기록을 한 번 확인합니다(다른 기기에서 넣은 사진도 바로). */
      if (st.token && !st.dirty) pull();
    }
    renderStatus();
    setTimeout(observeCheck, 120);
  }

  function hide() { st.shown = false; }

  /* ---------------- 날짜 확대 편집 ---------------- */

  function canvas() { return els.canvas; }

  function ctx() {
    var c = canvas();
    return c ? c.getContext('2d') : null;
  }

  function clearCanvas() {
    var g = ctx();
    if (!g) return;
    g.save();
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, CANVAS_W, CANVAS_H);
    g.restore();
  }

  function resetPenStyle() {
    var g = ctx();
    if (!g) return;
    g.globalCompositeOperation = ed.tool === 'eraser' ? 'destination-out' : 'source-over';
    g.globalAlpha = ed.tool === 'eraser' ? 1 : ed.alpha;
    g.strokeStyle = ed.color;
    g.lineWidth = ed.tool === 'eraser' ? 26 : ed.width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
  }

  function pointAt(ev) {
    var c = canvas();
    var rect = c.getBoundingClientRect();
    return {
      x: (ev.clientX - rect.left) / rect.width * CANVAS_W,
      y: (ev.clientY - rect.top) / rect.height * CANVAS_H
    };
  }

  function pushUndo() {
    var c = canvas();
    if (!c) return;
    try {
      ed.undo.push(c.toDataURL('image/webp', 0.7));
      if (ed.undo.length > MAX_UNDO) ed.undo.shift();
    } catch (e) { /* noop */ }
    if (els.undo) els.undo.disabled = false;
  }

  function restoreDrawing(data) {
    var c = canvas();
    var g = ctx();
    if (!c || !g) return;
    clearCanvas();
    if (!data) return;
    var img = new Image();
    img.onload = function () { g.drawImage(img, 0, 0, CANVAS_W, CANVAS_H); };
    img.src = data;
  }

  function undo() {
    if (!ed.undo.length) { toast('되돌릴 것이 없어요.'); return; }
    var data = ed.undo.pop();
    if (els.undo) els.undo.disabled = ed.undo.length === 0;
    restoreDrawing(data === '__empty__' ? '' : data);
    ed.dirty = true;
  }

  function hasInk() {
    var c = canvas();
    if (!c) return false;
    var g = c.getContext('2d');
    try {
      var data = g.getImageData(0, 0, c.width, c.height).data;
      for (var i = 3; i < data.length; i += 4) {
        if (data[i] > 6) return true;
      }
    } catch (e) { return true; }
    return false;
  }

  function exportDrawing() {
    var c = canvas();
    if (!c) return '';
    var out = document.createElement('canvas');
    out.width = EXPORT_W;
    out.height = EXPORT_H;
    var g = out.getContext('2d');
    g.drawImage(c, 0, 0, EXPORT_W, EXPORT_H);
    var data;
    try { data = out.toDataURL('image/webp', 0.86); } catch (e) { data = ''; }
    if (!data || data.indexOf('data:image/png') === 0) {
      try { data = out.toDataURL('image/png'); } catch (e2) { data = ''; }
    }
    return data;
  }

  /* ---------------- 배경 사진 ----------------
     고른 사진을 보드 비율(800:560)로 가운데를 남기고 잘라 긴 변 700px · WebP 0.8 로 줄입니다.
     미리 잘라 두므로 확대 보드와 달력 칸 어디에 깔아도 같은 구도로 꽉 맞습니다. */

  function resizePhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = root.URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement('canvas');
          c.width = PHOTO_W;
          c.height = PHOTO_H;
          var g = c.getContext('2d');
          g.fillStyle = '#fffefb';
          g.fillRect(0, 0, PHOTO_W, PHOTO_H);
          var iw = img.naturalWidth || img.width;
          var ih = img.naturalHeight || img.height;
          if (!iw || !ih) { root.URL.revokeObjectURL(url); reject(new Error('사진 크기를 읽지 못했어요.')); return; }
          var s = Math.max(PHOTO_W / iw, PHOTO_H / ih);
          var sw = PHOTO_W / s;
          var sh = PHOTO_H / s;
          g.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, PHOTO_W, PHOTO_H);
          var data = '';
          try { data = c.toDataURL('image/webp', 0.8); } catch (e) { data = ''; }
          if (!data || data.indexOf('data:image/webp') !== 0) {
            try { data = c.toDataURL('image/jpeg', 0.82); } catch (e2) { data = ''; }
          }
          root.URL.revokeObjectURL(url);
          if (!data) { reject(new Error('사진을 담지 못했어요. 다른 사진으로 해 보세요.')); return; }
          resolve(data);
        } catch (err) {
          root.URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = function () {
        root.URL.revokeObjectURL(url);
        reject(new Error('사진을 읽지 못했어요.'));
      };
      img.src = url;
    });
  }

  function renderPhoto() {
    if (els.boardPhoto) {
      if (ed.photo) {
        els.boardPhoto.src = ed.photo;
        els.boardPhoto.hidden = false;
      } else {
        els.boardPhoto.removeAttribute('src');
        els.boardPhoto.hidden = true;
      }
    }
    if (els.photoClear) els.photoClear.hidden = !ed.photo;
    if (els.photoBtn) els.photoBtn.classList.toggle('has-photo', !!ed.photo);
    /* 배경 사진이 깔리면 글상자에 은은한 반투명 종이를 깔아 글씨가 묻히지 않게 합니다. */
    var ti = els.layer ? els.layer.querySelector('.dtxt-item') : null;
    if (ti) ti.classList.toggle('has-bg', !!ed.photo);
  }

  function onPhotoFile(file) {
    if (!file || ed.photoBusy) return;
    if (file.type && !/^image\//.test(file.type)) {
      toast('사진 파일만 넣을 수 있어요.');
      return;
    }
    ed.photoBusy = true;
    if (els.photoBtn) els.photoBtn.disabled = true;
    resizePhoto(file).then(function (data) {
      ed.photoBusy = false;
      if (els.photoBtn) els.photoBtn.disabled = false;
      ed.photo = data;
      ed.dirty = true;
      renderPhoto();
      toast('사진을 배경에 깔았어요. 위에 글씨도 쓸 수 있어요.');
    }, function (err) {
      ed.photoBusy = false;
      if (els.photoBtn) els.photoBtn.disabled = false;
      toast((err && err.message) || '사진을 넣지 못했어요.');
    });
  }

  /* ---------------- 밑그림(따라 그리기) ----------------
     고른 그림을 원본 비율 그대로(object-fit: contain) 보드에 연하게 깔아 그 위에 따라 그립니다.
     ObjectURL 은 메모리에만 있어 저장·동기화되지 않고, 에디터를 닫으면 바로 풀어 줍니다.
     · 지우개·그림 전체 지우기는 캔버스만 지우므로 밑그림은 그대로 남습니다.
     · 사진 지우기(clearPhoto)는 ed.photo 만 지우므로 밑그림과 서로 간섭하지 않습니다. */

  var TRACE_SCALE_MIN = 0.3;
  var TRACE_SCALE_MAX = 3.0;
  var TRACE_SHIFT_MAX = 100;   /* 보드 크기 대비 % — 화면 밖으로 완전히 사라지지 않게 ±100% 안에서만 */
  var tracePointers = {};      /* 지금 닿고 있는 손가락·포인터: pointerId → { id, x, y } */
  var traceGesture = null;     /* 끌기·핀치 시작 기준값 */

  function clampTraceScale(v) {
    v = Number(v);
    if (!isFinite(v)) v = 1;
    return Math.min(TRACE_SCALE_MAX, Math.max(TRACE_SCALE_MIN, v));
  }

  function clampTraceShift(v) {
    v = Number(v);
    if (!isFinite(v)) v = 0;
    return Math.min(TRACE_SHIFT_MAX, Math.max(-TRACE_SHIFT_MAX, v));
  }

  function resetTracePointers() {
    tracePointers = {};
    traceGesture = null;
  }

  function resetTraceTransform() {
    ed.traceX = 0;
    ed.traceY = 0;
    ed.traceScale = 1;
    ed.traceUnlocked = false;
    resetTracePointers();
  }

  function renderTrace() {
    var img = els.boardTrace;
    var has = !!ed.traceUrl;
    var pct = Math.min(100, Math.max(0, Number(ed.traceOpacity) || 0));
    var sc = clampTraceScale(ed.traceScale);
    var tx = clampTraceShift(ed.traceX);
    var ty = clampTraceShift(ed.traceY);
    ed.traceScale = sc;
    ed.traceX = tx;
    ed.traceY = ty;
    var scPct = Math.round(sc * 100);
    /* 위치·크기 조절 모드이며 밑그림이 보일 때만 이동 레이어와 안내 배지를 켭니다. */
    var moving = has && !!ed.traceUnlocked && !ed.traceHidden;
    if (img) {
      if (has) {
        if (img.getAttribute('src') !== ed.traceUrl) img.src = ed.traceUrl;
        img.hidden = !!ed.traceHidden;
        img.style.opacity = (pct / 100).toFixed(2);
        /* transform-origin: center center — translate % 는 밑그림 요소(보드와 같은 크기) 기준입니다. */
        img.style.transform = 'translate(' + tx.toFixed(2) + '%, ' + ty.toFixed(2) + '%) scale(' + sc.toFixed(3) + ')';
      } else {
        img.removeAttribute('src');
        img.hidden = true;
        img.style.opacity = '';
        img.style.transform = '';
      }
    }
    if (els.board) els.board.classList.toggle('is-tracing-move', moving);
    if (els.traceHandle) els.traceHandle.hidden = !moving;
    if (els.traceBadge) els.traceBadge.hidden = !moving;
    if (els.traceBar) els.traceBar.hidden = !has;
    if (els.traceBtn) els.traceBtn.classList.toggle('has-trace', has);
    if (els.traceOpacity) els.traceOpacity.value = String(pct);
    if (els.tracePct) els.tracePct.textContent = Math.round(pct) + '%';
    if (els.traceToggle) {
      els.traceToggle.textContent = ed.traceHidden ? '보이기' : '숨기기';
      els.traceToggle.setAttribute('aria-pressed', ed.traceHidden ? 'false' : 'true');
    }
    if (els.traceScale) els.traceScale.value = String(scPct);
    if (els.traceScalePct) els.traceScalePct.textContent = scPct + '%';
    if (els.traceLock) {
      els.traceLock.textContent = ed.traceUnlocked ? '🔒 고정' : '✋ 위치/크기';
      els.traceLock.setAttribute('aria-pressed', ed.traceUnlocked ? 'true' : 'false');
      els.traceLock.title = ed.traceUnlocked ? '밑그림 위치·크기 고정하고 그리기' : '밑그림을 끌어서 옮기거나 크기 바꾸기';
    }
  }

  function clearTrace() {
    if (ed.traceUrl) {
      try { root.URL.revokeObjectURL(ed.traceUrl); } catch (e) { /* noop */ }
    }
    ed.traceUrl = '';
    ed.traceOpacity = 30;
    ed.traceHidden = false;
    resetTraceTransform();
    renderTrace();
  }

  function onTraceFile(file) {
    if (!file) return;
    if (file.type && !/^image\//.test(file.type)) {
      toast('그림 파일만 밑그림으로 넣을 수 있어요.');
      return;
    }
    var url = root.URL.createObjectURL(file);
    var probe = new Image();
    probe.onload = function () {
      var prev = ed.traceUrl;
      ed.traceUrl = url;
      ed.traceHidden = false;
      resetTraceTransform();
      renderTrace();
      if (prev && prev !== url) {
        try { root.URL.revokeObjectURL(prev); } catch (e) { /* noop */ }
      }
      toast('밑그림을 깔았어요. 연하게 보이는 그림 위에 따라 그려 보세요.');
    };
    probe.onerror = function () {
      try { root.URL.revokeObjectURL(url); } catch (e) { /* noop */ }
      toast('밑그림을 읽지 못했어요. 다른 그림으로 해 보세요.');
    };
    probe.src = url;
  }

  /* ---------------- 밑그림 위치·크기 제스처 ----------------
     traceUnlocked === true 일 때만 보드 전체를 덮는 #diary-trace-handle 이 입력을 받습니다.
     · 1포인터 끌기: 보드 크기 대비 % 로 traceX·traceY 이동
     · 2포인터 핀치: 두 손가락 거리 비율로 traceScale, 가운데 점의 이동을 위치에 반영
     · 마우스 휠: 크기를 5%씩 조금씩 바꿉니다(데스크톱 보조). */

  function tracePointerList() {
    var out = [];
    for (var k in tracePointers) {
      if (Object.prototype.hasOwnProperty.call(tracePointers, k)) out.push(tracePointers[k]);
    }
    return out;
  }

  /* 지금 닿아 있는 포인터(1개=끌기, 2개=핀치)를 기준으로 제스처 시작값을 다시 잡습니다. */
  function traceBaseFromPointers() {
    var list = tracePointerList();
    if (!list.length) { traceGesture = null; return; }
    if (list.length === 1) {
      traceGesture = { mode: 'drag', pid: list[0].id, sx: list[0].x, sy: list[0].y, x0: ed.traceX, y0: ed.traceY };
    } else {
      var a = list[0], c = list[1];
      var dx = c.x - a.x, dy = c.y - a.y;
      traceGesture = {
        mode: 'pinch', idA: a.id, idB: c.id,
        d0: Math.max(1, Math.sqrt(dx * dx + dy * dy)),
        mx: (a.x + c.x) / 2, my: (a.y + c.y) / 2,
        s0: ed.traceScale, x0: ed.traceX, y0: ed.traceY
      };
    }
  }

  function onTraceHandleDown(e) {
    if (!ed.traceUrl || !ed.traceUnlocked || ed.traceHidden) return;
    if (e.pointerType === 'mouse' && typeof e.button === 'number' && e.button !== 0) return;
    var h = els.traceHandle;
    if (h && h.setPointerCapture) {
      try { h.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    tracePointers[e.pointerId] = { id: e.pointerId, x: e.clientX, y: e.clientY };
    traceBaseFromPointers();
    e.preventDefault();
  }

  function onTraceHandleMove(e) {
    if (!traceGesture || !tracePointers[e.pointerId]) return;
    tracePointers[e.pointerId].x = e.clientX;
    tracePointers[e.pointerId].y = e.clientY;
    var b = els.board ? els.board.getBoundingClientRect() : null;
    if (!b || !b.width || !b.height) return;
    var g = traceGesture;
    if (g.mode === 'drag') {
      if (e.pointerId !== g.pid) return;
      ed.traceX = clampTraceShift(g.x0 + (e.clientX - g.sx) / b.width * 100);
      ed.traceY = clampTraceShift(g.y0 + (e.clientY - g.sy) / b.height * 100);
    } else {
      var a = tracePointers[g.idA], c = tracePointers[g.idB];
      if (!a || !c) return;
      var dx = c.x - a.x, dy = c.y - a.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      ed.traceScale = clampTraceScale(g.s0 * (d / g.d0));
      var mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
      ed.traceX = clampTraceShift(g.x0 + (mx - g.mx) / b.width * 100);
      ed.traceY = clampTraceShift(g.y0 + (my - g.my) / b.height * 100);
    }
    renderTrace();
    e.preventDefault();
  }

  function onTraceHandleUp(e) {
    if (!tracePointers[e.pointerId]) return;
    delete tracePointers[e.pointerId];
    /* 한 손가락이 남으면 그 손가락의 지금 자리에서 끌기를 이어 갑니다. */
    traceBaseFromPointers();
    var h = els.traceHandle;
    try {
      if (h && h.hasPointerCapture && h.hasPointerCapture(e.pointerId)) h.releasePointerCapture(e.pointerId);
    } catch (err) { /* noop */ }
  }

  function onTraceWheel(e) {
    if (!ed.traceUrl || !ed.traceUnlocked || ed.traceHidden) return;
    e.preventDefault();
    /* 한 번 넘길 때 5%씩(슬라이더 step 과 같게) — 트랙패드 관성으로 확 뛰지 않게 합니다. */
    var step = e.deltaY < 0 ? 0.05 : -0.05;
    ed.traceScale = clampTraceScale(Math.round((ed.traceScale + step) * 100) / 100);
    renderTrace();
  }

  /* 색 고르기 띠의 모습(현재 색 점·핸들·그라데이션)을 지금 색에 맞춥니다.
     띠를 끌 때마다 불리므로 DOM을 새로 그리지 않고 스타일만 바꿉니다. */
  function drawColorPicker() {
    if (els.chip) {
      els.chip.style.background = ed.color;
      els.chip.setAttribute('title', '현재 색 ' + ed.color);
    }
    if (els.spec) {
      if (!els.spec.getAttribute('data-ready')) {
        els.spec.style.backgroundImage = hueGradientCSS();
        els.spec.setAttribute('data-ready', '1');
      }
      els.spec.setAttribute('aria-valuenow', String(Math.round(pick.h)));
      els.spec.setAttribute('aria-valuetext', '색상 ' + Math.round(pick.h) + '도, ' + ed.color);
    }
    if (els.specMarker) {
      els.specMarker.style.left = (clamp01n(pick.h / 360) * 100).toFixed(2) + '%';
      els.specMarker.style.background = ed.color;
    }
    if (els.tone) {
      var g = toneGradientLayers(pick.h);
      els.tone.style.backgroundImage = g.image;
      els.tone.style.backgroundSize = g.size;
      els.tone.style.backgroundPosition = g.pos;
      els.tone.setAttribute('aria-valuenow', String(Math.round(pick.l)));
      els.tone.setAttribute('aria-valuetext', '밝기 ' + Math.round(pick.l) + '%, 선명도 ' + Math.round(pick.s) + '%');
    }
    if (els.toneMarker) {
      els.toneMarker.style.left = (clamp01n(pick.l / 100) * 100).toFixed(2) + '%';
      els.toneMarker.style.top = (clamp01n(1 - pick.s / 100) * 100).toFixed(2) + '%';
      els.toneMarker.style.background = ed.color;
    }
  }

  /* 색 선택기가 바꾸는 것은 펜 획 색(ed.color)과 **아직 추가하지 않은 새 글상자(미리보기)**의 색뿐입니다.
     이미 보드에 올려 둔 글상자의 글자색(--tcol)은 그 글상자를 만들 때 색(color)으로 굳어 있어,
     뒤에 다른 색을 골라도 절대 바뀌지 않습니다. */
  function applyPickerColor() {
    ed.color = hslToHex(pick.h, pick.s, pick.l);
    if (ed.tool !== 'pen') {
      ed.tool = 'pen';
      if (els.eraser) {
        els.eraser.classList.remove('is-active');
        els.eraser.setAttribute('aria-pressed', 'false');
      }
    }
    drawColorPicker();
  }

  function pickerPos(el, ev) {
    var r = el.getBoundingClientRect();
    return {
      x: clamp01n(r.width ? (ev.clientX - r.left) / r.width : 0),
      y: clamp01n(r.height ? (ev.clientY - r.top) / r.height : 0)
    };
  }

  /* 위 띠: 색상만 바꿉니다. 아래 띠를 아직 안 만졌으면 선명한 색(채도 100·밝기 50)으로,
     이미 만졌으면 그 밝기·채도를 그대로 둔 채 색상만 바뀝니다. */
  function setHueAt(ev) {
    var p = pickerPos(els.spec, ev);
    pick.h = Math.min(359.99, p.x * 360);
    if (!toneTouched) { pick.s = 100; pick.l = 50; }
    applyPickerColor();
  }

  /* 아래 띠: 가로 = 밝기, 세로 = 채도(위는 선명하게, 아래는 회색). */
  function setToneAt(ev) {
    var p = pickerPos(els.tone, ev);
    pick.l = lightnessAtX(p.x);
    pick.s = satAtY(p.y);
    applyPickerColor();
  }

  function nudgeHue(delta) {
    pick.h = ((pick.h + delta) % 360 + 360) % 360;
    if (!toneTouched) { pick.s = 100; pick.l = 50; }
    applyPickerColor();
    saveLastColor(ed.color);
  }

  function nudgeTone(dl, ds) {
    pick.l = Math.min(100, Math.max(0, pick.l + dl));
    pick.s = Math.min(100, Math.max(0, pick.s + ds));
    applyPickerColor();
    saveLastColor(ed.color);
  }

  function drawToolbar() {
    drawColorPicker();
    if (els.widths) {
      els.widths.innerHTML = WIDTHS.map(function (w) {
        var dot = Math.min(22, 6 + w.w);
        return '<button type="button" class="dwidth' + (w.id === ed.widthId ? ' is-active' : '') + '" data-width="' + w.id + '" aria-label="' + w.label + '"><i style="width:' + dot + 'px;height:' + dot + 'px"></i></button>';
      }).join('');
    }
    if (els.eraser) {
      els.eraser.classList.toggle('is-active', ed.tool === 'eraser');
      els.eraser.setAttribute('aria-pressed', ed.tool === 'eraser' ? 'true' : 'false');
    }
    if (els.undo) els.undo.disabled = ed.undo.length === 0;
  }

  /* 스티커 고르기 — 설명 글자 없이 이모지 그림만 격자로 늘어놓습니다.
     검색어가 없으면 기존 스티커(캐릭터 → 손그림·사진 → 이모지)를 그대로 보여 주고,
     검색어가 있으면 전체 이모지(emoji-ko.json)에서 찾아 보여 줍니다. */
  function drawStickerPanel() {
    if (!els.stkGrid) return;
    var q = normalizeSearch(emojiQuery);
    var html = '';
    var note = '';
    var prevScroll = els.stkGrid.scrollTop;
    var sameQuery = emojiDrawnQuery === q;
    if (q) {
      var locals = searchStickerDefs(q);
      var localHtml = locals.map(stickerPickHTML).join('');
      if (!emojiIndex) {
        if (emojiFailed) {
          if (locals.length) {
            html = localHtml;
            note = '검색 결과 ' + locals.length + '개';
          } else {
            html = '<span class="dstk-empty">이모지 목록을 불러오지 못했어요. 연결을 확인하고 다시 열어 주세요.</span>';
          }
        } else {
          html = localHtml + '<span class="dstk-empty">이모지 목록을 불러오는 중…</span>';
          ensureEmojiData();
        }
      } else {
        var res = searchEmoji(q);
        var total = locals.length + (res ? res.total : 0);
        if (!total) {
          html = '<span class="dstk-empty">‘' + esc(String(emojiQuery).trim()) + '’ 검색 결과가 없어요. 다른 낱말로 찾아보세요.</span>';
        } else {
          var emojiHtml = res ? res.items.map(function (rec) { return emojiPickHTML(toneEmoji(rec.e), rec.label); }).join('') : '';
          var shown = locals.length + (res ? res.items.length : 0);
          html = localHtml + emojiHtml;
          if (total > shown) {
            note = '검색 결과 ' + total + '개 중 ' + shown + '개만 보여요. 검색어를 더 넣어 좁혀 보세요.';
          } else {
            note = '검색 결과 ' + total + '개';
          }
        }
      }
    } else {
      STICKER_GROUPS.forEach(function (group, gi) {
        if (gi) html += '<span class="dstk-sep" aria-hidden="true"></span>';
        html += group.map(function (s) {
          if (s.emoji) return emojiPickHTML(toneEmoji(s.emoji), s.label);
          return stickerPickHTML(s);
        }).join('');
      });
    }
    els.stkGrid.innerHTML = html;
    if (els.stkNote) {
      els.stkNote.textContent = note;
      els.stkNote.hidden = !note;
    }
    els.stkGrid.scrollTop = (sameQuery && !q) ? prevScroll : 0;
    emojiDrawnQuery = q;
  }

  function setStickerPanel(open) {
    if (!els.stkPanel || !els.stkBtn) return;
    var want = !!open;
    els.stkPanel.hidden = !want;
    els.stkBtn.classList.toggle('is-open', want);
    els.stkBtn.setAttribute('aria-expanded', want ? 'true' : 'false');
    if (want) {
      drawStickerPanel();
      ensureEmojiData();
    }
  }

  function renderStickers() {
    if (!els.layer) return;
    /* 자판 글상자는 스티커보다 아래(z-index 2)에 깔아, 작은 스티커가 글을 덮지 않게 합니다.
       올려 둔 글상자를 차례로 그리고, 자판에 치는 중인 새 글상자(미리보기)는 맨 뒤에 붙입니다. */
    var html = '';
    ed.texts.forEach(function (t) {
      if (String(t.text || '').trim()) html += textItemHTML(t, false, !!ed.photo);
    });
    if (ed.draft && String(ed.draft.text || '').trim()) html += textItemHTML(ed.draft, false, !!ed.photo);
    html += ed.stickers.map(function (s) {
      /* 그림 스티커는 안쪽 여백이 있어 조금 크게 붙여 이모지와 비슷한 크기로 보이게 합니다. */
      var sc = clampScale(s.scale);
      var cls = 'dstk-item' + (stickerImage(s.kind) ? ' is-img' : '') + (ed.selected === s.id ? ' is-selected' : '');
      return '<div class="' + cls + '" data-stk-id="' + s.id + '" data-scale="' + sc + '"'
        + ' style="left:' + (s.x * 100) + '%;top:' + (s.y * 100) + '%;width:' + stickerWidth(s.kind, sc) + '%">'
        + stickerIcon(s.kind)
        + '<button type="button" class="dstk-del" data-stk-del="' + s.id + '" aria-label="스티커 지우기">×</button>'
        + '<span class="dstk-size">'
        + '<button type="button" class="dstk-step" data-stk-step="-1" aria-label="스티커 작게" title="작게">−</button>'
        + '<span class="dstk-pct" aria-hidden="true">' + scaleLabel(sc) + '</span>'
        + '<button type="button" class="dstk-step" data-stk-step="1" aria-label="스티커 크게" title="크게">+</button>'
        + '</span>'
        + '<button type="button" class="dstk-handle" data-stk-handle="1" aria-label="끌어서 스티커 크기 조절" title="끌어서 크기 조절">↘</button>'
        + '</div>';
    }).join('');
    els.layer.innerHTML = html;
    settleTextItems();
    placeChrome();
  }

  /* 선택한 글상자의 −/%/+ 가 보드 아래로 잘리면 글 위로 올리고,
     오른쪽 끝에 닿은 글상자는 바깥으로 붙는 손잡이(×·↘·↔)를 안쪽으로 들입니다(보드 밖은 overflow: hidden). */
  function placeChrome() {
    var board = els.board;
    if (!board || !els.layer) return;
    var br = board.getBoundingClientRect();
    Array.prototype.forEach.call(els.layer.querySelectorAll('.dtxt-item'), function (n) {
      var r = n.getBoundingClientRect();
      /* 아래에 자리가 없고 위에는 있으면 위로, 둘 다 없으면 그대로 둡니다. */
      var below = r.bottom + 40 > br.bottom;
      var above = r.top - 40 < br.top;
      n.classList.toggle('ctrl-top', below && !above);
      n.classList.toggle('ctrl-in', below && above);
      /* 바깥으로 붙는 손잡이(↔까지 합쳐 52px)가 보드 밖에서 잘리지 않도록,
         오른쪽 끝에 가까우면 왼쪽 바깥으로, 양쪽 끝에 다 닿으면 안쪽으로 들입니다. */
      var pad = 52;
      n.classList.toggle('ctrl-right', r.right + pad > br.right);
      n.classList.toggle('ctrl-left', r.left - pad < br.left);
    });
  }

  /* 글상자 하나를 보드 안으로 다듬은 자리 — 글이 보드보다 작으면 네 변이 보드 가장자리에
     딱 닿을 때까지(왼쪽 0 · 오른쪽 100%) 옮길 수 있고, 보드보다 크면 위·왼쪽 모서리부터 맞춥니다. */
  function fitTextPosFor(id, x, y) {
    var node = itemNode(id);
    var board = els.board;
    if (!node || !board) return { x: x, y: y };
    var br = board.getBoundingClientRect();
    var r = node.getBoundingClientRect();
    var w = r.width, h = r.height, bw = br.width, bh = br.height;
    if (!bw || !bh) return { x: x, y: y };
    var left = x * bw - w / 2;
    var top = y * bh - h / 2;
    left = w <= bw ? Math.min(Math.max(left, 0), bw - w) : 0;
    top = h <= bh ? Math.min(Math.max(top, 0), bh - h) : 0;
    return { x: clamp01n((left + w / 2) / bw), y: clamp01n((top + h / 2) / bh) };
  }

  /* 글을 치거나 크기를 바꿔 상자가 보드 밖으로 나가면 다시 안으로 앉힙니다. */
  function settleTextItem(box) {
    if (!box || !String(box.text || '').trim()) return;
    var node = itemNode(box.id);
    if (!node) return;
    var p = fitTextPosFor(box.id, box.x, box.y);
    if (Math.abs(p.x - box.x) < 0.0005 && Math.abs(p.y - box.y) < 0.0005) return;
    box.x = p.x;
    box.y = p.y;
    node.style.left = (p.x * 100) + '%';
    node.style.top = (p.y * 100) + '%';
  }

  function settleTextItems() {
    ed.texts.forEach(settleTextItem);
    if (ed.draft) settleTextItem(ed.draft);
  }

  /* 크기 바꾸기 — 보드에 붙은 그 스티커(또는 글상자)만 바로 키우거나 줄입니다.
     글상자는 글자 크기만 0.3~4.0배로 바뀌고 너비(w)는 그대로입니다(너비는 ↔ 손잡이로 따로). */
  function setItemScale(id, next) {
    var node;
    var box = id === DRAFT_ID ? ed.draft : findText(id);
    if (box) {
      var sc = clampTextScale(next);
      if (sc === clampTextScale(box.scale)) return;
      box.scale = sc;
      ed.dirty = true;
      node = itemNode(id);
      if (!node) { renderStickers(); return; }
      /* 글자 크기는 CSS가 카드 너비(cqw) × --tsc 로 그립니다 — 보드와 달력 칸이 같은 비율. */
      node.style.setProperty('--tsc', String(sc));
      node.setAttribute('data-scale', String(sc));
      var pctT = node.querySelector('.dstk-pct');
      if (pctT) pctT.textContent = scaleLabel(sc);
      settleTextItem(box);
      placeChrome();
      return;
    }
    var s = findSticker(id);
    if (!s) return;
    var sc2 = clampScale(next);
    if (sc2 === clampScale(s.scale)) return;
    s.scale = sc2;
    ed.dirty = true;
    node = itemNode(id);
    if (!node) { renderStickers(); return; }
    node.style.width = stickerWidth(s.kind, sc2) + '%';
    node.setAttribute('data-scale', String(sc2));
    var pct = node.querySelector('.dstk-pct');
    if (pct) pct.textContent = scaleLabel(sc2);
  }

  /* 새 글상자가 처음 놓이는 자리 — 이미 있는 글상자 수만큼 자리를 옮겨 겹치지 않게. */
  function nextTextSpot() {
    var i = ed.texts.length;
    if (i < TXT_SPOTS.length) return TXT_SPOTS[i].slice();
    var j = i - TXT_SPOTS.length;
    return [0.2 + (j % 4) * 0.2, 0.2 + (Math.floor(j / 4) % 4) * 0.2];
  }

  function stickersOfEntry(e) {
    return (e && Array.isArray(e.stickers) ? e.stickers : []).map(function (s) {
      return { id: s.id, kind: s.kind, x: s.x, y: s.y, scale: clampScale(s.scale) };
    });
  }

  function openEditor(date) {
    if (!els.modal) return;
    clearTrace();
    var e = entryOf(date);
    var p = date.split('-');
    ed.date = date;
    ed.stickers = stickersOfEntry(e);
    /* 이 날에 올려 둔 글상자들 — 각자 자기 글·색·자리·크기·너비 그대로입니다. */
    ed.texts = textsOfEntry(e);
    ed.draft = null;
    ed.txtEdit = null;
    ed.widthDrag = null;
    ed.undo = [];
    ed.dirty = false;
    ed.selected = null;
    ed.drag = null;
    ed.resize = null;
    ed.tool = 'pen';
    /* 색 선택기는 펜과 '새로 추가할 글상자'의 색입니다. 이미 올려 둔 글상자 색은 만들 때 정해진
       그 색(color)으로 고정되어 있어, 여기서 색을 골라도 바뀌지 않습니다.
       날을 열면 지난번에 고른 색(없으면 기본 잉크색)에서 시작합니다. */
    ed.color = readLastColor() || DEFAULT_INK;
    syncPickFromColor(ed.color);
    toneTouched = ed.color.toLowerCase() !== DEFAULT_INK;
    ed.widthId = 'mid';
    ed.width = 5.5;
    ed.alpha = 1;
    var hol = holidayOf(date);
    if (els.heading) els.heading.textContent = Number(p[0]) + '년 ' + Number(p[1]) + '월 ' + Number(p[2]) + '일'
      + (hol ? ' · ' + hol : '');
    /* 확대한 보드에도 달력 칸과 똑같은 자리(좌상단)에 날짜 숫자를 깔아 둡니다. */
    if (els.boardNum) {
      els.boardNum.className = dnumClass(Number(p[0]), Number(p[1]), Number(p[2]), !!e) + ' dnum-board';
      els.boardNum.textContent = String(Number(p[2]));
    }
    if (els.text) els.text.value = '';
    updateTextAddBtn();
    if (els.modalDay) els.modalDay.textContent = e && e.drawing ? '그림 있음' : '';
    ed.photo = e && e.photo ? e.photo : '';
    ed.photoBusy = false;
    renderPhoto();
    resetPenStyle();
    clearCanvas();
    if (e && e.drawing) restoreDrawing(e.drawing);
    drawToolbar();
    drawStickerPanel();
    setStickerPanel(false);
    renderStickers();
    showModal(els.modal);
  }

  function showModal(node) {
    if (!node || !node.hidden) return;
    node.hidden = false;
    document.body.classList.add('modal-open');
  }

  function hideModal(node) {
    if (!node) return;
    node.hidden = true;
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
  }

  function closeEditor(silent) {
    setStickerPanel(false);
    hideModal(els.modal);
    if (!silent) ed.dirty = false;
    ed.date = '';
    ed.stickers = [];
    ed.texts = [];
    ed.draft = null;
    ed.txtEdit = null;
    ed.widthDrag = null;
    if (els.text) els.text.value = '';
    updateTextAddBtn();
    ed.photo = '';
    ed.photoBusy = false;
    clearTrace();
    ed.undo = [];
    ed.drawing = false;
  }

  function saveEditor() {
    if (!ed.date) return;
    var date = ed.date;
    /* ✏️로 고치던 글이 있으면 먼저 확정합니다. */
    if (ed.txtEdit) finishTextEdit();
    /* '➕ 글상자 추가'를 누르지 않았어도 자판에 남은 글이 있으면 글상자로 올려 저장합니다(잃지 않게). */
    if (ed.draft && String(ed.draft.text || '').trim()) {
      commitDraft();
      if (els.text) els.text.value = '';
    }
    ed.draft = null;
    var texts = ed.texts.filter(function (t) {
      return t && String(t.text || '').trim();
    }).map(function (t) {
      return {
        id: t.id,
        text: String(t.text).trim(),
        color: isHex6(t.color) ? t.color.toLowerCase() : DEFAULT_INK,
        x: clamp01n(t.x), y: clamp01n(t.y),
        scale: clampTextScale(t.scale),
        w: clampTextW(t.w)
      };
    });
    var first = texts[0] || null;
    var drawing = hasInk() ? exportDrawing() : '';
    var stickers = ed.stickers.slice();
    var photo = ed.photo || '';
    var prev = st.entries[date] || {};
    var hadEng = hasEnglishSticker(prev);
    var hasEng = stickers.some(function (s) { return s && s.kind === '영어'; });
    if (hadEng && !hasEng) setEngDismissed(date, true);
    else if (hasEng) setEngDismissed(date, false);
    if (!texts.length && !drawing && !stickers.length && !photo) {
      delete st.entries[date];
      saveLocalSoon();
      schedulePush();
      closeEditor();
      renderMonths(false);
      toast('기록을 비웠어요.');
      return;
    }
    st.entries[date] = {
      date: date,
      /* 새 형식 — 글상자 여러 개를 각자의 글·글자색·자리·크기·너비(w)로 저장합니다. */
      texts: texts,
      /* 옛 버전 앱과의 호환 — 첫 글상자를 예전 단일 글상자 필드에도 그대로 비춰 둡니다. */
      text: first ? first.text : '',
      textColor: first ? first.color : '',
      textPos: first ? { x: first.x, y: first.y, scale: first.scale } : textPosOf(null),
      drawing: drawing || '',
      photo: photo,
      stickers: stickers,
      updatedAt: new Date().toISOString(),
      /* 기존 값이 있으면 만든 시각을 남겨 둡니다. */
      createdAt: prev.createdAt || new Date().toISOString()
    };
    saveLocalSoon();
    schedulePush();
    closeEditor();
    renderMonths(false);
    toast((texts.length || drawing || stickers.length) ? '하루 기록을 저장했어요.' : '저장했어요.');
  }

  /* ---------------- 캔버스 이벤트 ---------------- */

  function onPointerDown(e) {
    /* 밑그림 위치·크기 조절 중에는 캔버스에 선이 그려지지 않게 막습니다(핸들이 위에서 입력을 받고 있음). */
    if (ed.traceUnlocked && ed.traceUrl && !ed.traceHidden) return;
    pushUndo();
    /* 그림을 그리기 시작하면 스티커 선택을 풀어 크기 버튼이 보드 위에 남지 않게 합니다. */
    if (ed.selected) { ed.selected = null; renderStickers(); }
    var g = ctx();
    if (!g) return;
    if (canvas().setPointerCapture) {
      try { canvas().setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    ed.drawing = true;
    ed.pointerId = e.pointerId;
    ed.dirty = true;
    resetPenStyle();
    var p = pointAt(e);
    g.beginPath();
    g.moveTo(p.x, p.y);
    g.lineTo(p.x + 0.01, p.y + 0.01);
    g.stroke();
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (!ed.drawing) return;
    if (ed.pointerId !== null && e.pointerId !== ed.pointerId) return;
    var g = ctx();
    if (!g) return;
    var p = pointAt(e);
    g.lineTo(p.x, p.y);
    g.stroke();
    e.preventDefault();
  }

  function onPointerUp(e) {
    if (!ed.drawing) return;
    ed.drawing = false;
    ed.pointerId = null;
    var g = ctx();
    if (g) {
      g.closePath();
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  }

  /* 스티커·글상자 옮기기 — 하나를 집어 보드 안에서 움직입니다. */
  function onLayerPointerDown(e) {
    var item = e.target.closest ? e.target.closest('.dstk-item') : null;
    if (!item) return;
    if (e.target.closest('[data-stk-del]')) return;
    var id = item.getAttribute('data-stk-id');
    var s = itemInfo(id);
    if (!s) return;
    ed.selected = id;
    /* 다시 그리면 방금 누른 요소가 사라져 드래그가 끊깁니다. 그래서 자리 표시만 바꿉니다. */
    Array.prototype.forEach.call(els.layer.querySelectorAll('.dstk-item'), function (n) {
      n.classList.toggle('is-selected', n.getAttribute('data-stk-id') === id);
    });
    if (isTextId(id)) placeChrome();
    /* ↔ 오른쪽 가장자리 손잡이 — 끌어서 글상자의 좌우 너비를 늘리거나 줄입니다. */
    var wHandle = e.target.closest('[data-txt-width]');
    if (wHandle) {
      startWidthResize(e, id, wHandle);
      return;
    }
    /* 오른쪽 아래 ↘ 손잡이 — 끌어서 크기 조절 */
    var handle = e.target.closest('[data-stk-handle]');
    if (handle) {
      startResize(e, s, handle);
      return;
    }
    /* ✏️·−/+ 버튼과 % 표시는 크기·글만 건드리고 상자를 옮기지 않습니다. */
    if (e.target.closest('.dstk-size')) return;
    if (item.setPointerCapture) {
      try { item.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    ed.drag = { id: id, pointerId: e.pointerId, moved: false, el: item };
    e.preventDefault();
  }

  /* 크기 조절 시작 — 스티커·글상자 중심에서 손가락까지의 거리를 기준으로 잡습니다. */
  function startResize(e, s, handle) {
    var board = els.board;
    if (!board) return;
    var rect = board.getBoundingClientRect();
    var cx = rect.left + s.x * rect.width;
    var cy = rect.top + s.y * rect.height;
    var dx = e.clientX - cx;
    var dy = e.clientY - cy;
    var d0 = Math.sqrt(dx * dx + dy * dy);
    if (d0 < STK_DRAG_FLOOR) d0 = STK_DRAG_FLOOR;
    if (handle.setPointerCapture) {
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    var text = s.id === DRAFT_ID || !!findText(s.id);
    ed.resize = {
      id: s.id, pointerId: e.pointerId,
      startScale: text ? clampTextScale(s.scale) : clampScale(s.scale),
      d0: d0, cx: cx, cy: cy
    };
    e.preventDefault();
  }

  /* ↔ 너비 조절 시작 — 글상자의 왼쪽 끝은 그 자리에 두고 오른쪽 끝을 끌어 너비를 바꿉니다.
     자동 너비(글 길이에 맞춘)였던 상자자도 이 순간의 너비(w)를 고정값으로 잡고 시작합니다. */
  function startWidthResize(e, id, handle) {
    var board = els.board;
    var box = id === DRAFT_ID ? ed.draft : findText(id);
    var node = itemNode(id);
    if (!board || !box || !node) return;
    var br = board.getBoundingClientRect();
    var r = node.getBoundingClientRect();
    if (!br.width) return;
    var left = clamp01n((r.left - br.left) / br.width);
    var w = clampTextW(r.width / br.width) || TXT_W_MIN;
    /* 왼쪽 끝 + 너비가 카드 오른쪽 끝(100%)을 넘지 않게 너비를 다듬습니다. */
    w = clampTextW(Math.min(w, 1 - left)) || TXT_W_MIN;
    box.w = w;
    box.x = clamp01n(left + w / 2);
    node.style.width = (w * 100) + '%';
    node.style.left = (box.x * 100) + '%';
    if (handle.setPointerCapture) {
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    ed.widthDrag = { id: id, pointerId: e.pointerId, left: left };
    ed.dirty = true;
    placeChrome();
    e.preventDefault();
  }

  function onLayerPointerMove(e) {
    if (ed.widthDrag && e.pointerId === ed.widthDrag.pointerId) {
      var wd = ed.widthDrag;
      var wboard = els.board;
      if (!wboard) return;
      var wbr = wboard.getBoundingClientRect();
      if (!wbr.width) return;
      var wbox = wd.id === DRAFT_ID ? ed.draft : findText(wd.id);
      if (!wbox) { ed.widthDrag = null; return; }
      /* 왼쪽 끝은 그대로 두고, 오른쪽 끝을 손가락이 있는 곳까지(최소 4% ~ 최대 카드 오른쪽 끝 100%). */
      var px = (e.clientX - wbr.left) / wbr.width;
      var nw = clampTextW(Math.max(TXT_W_MIN, Math.min(1 - wd.left, px - wd.left))) || TXT_W_MIN;
      wbox.w = nw;
      wbox.x = clamp01n(wd.left + nw / 2);
      var wnode = itemNode(wd.id);
      if (wnode) {
        wnode.style.width = (nw * 100) + '%';
        wnode.style.left = (wbox.x * 100) + '%';
      }
      ed.dirty = true;
      placeChrome();
      e.preventDefault();
      return;
    }
    if (ed.resize && e.pointerId === ed.resize.pointerId) {
      var r = ed.resize;
      var rdx = e.clientX - r.cx;
      var rdy = e.clientY - r.cy;
      var d = Math.sqrt(rdx * rdx + rdy * rdy);
      setItemScale(r.id, r.startScale * d / r.d0);
      e.preventDefault();
      return;
    }
    if (!ed.drag || e.pointerId !== ed.drag.pointerId) return;
    var board = els.board;
    if (!board) return;
    var rect = board.getBoundingClientRect();
    var x = (e.clientX - rect.left) / rect.width;
    var y = (e.clientY - rect.top) / rect.height;
    x = Math.min(1, Math.max(0, x));
    y = Math.min(1, Math.max(0, y));
    /* 글상자는 상자 네 변이 보드 가장자리(0%~100%)에 닿을 때까지 그대로 옮길 수 있습니다. */
    if (isTextId(ed.drag.id)) {
      var fp = fitTextPosFor(ed.drag.id, x, y);
      x = fp.x;
      y = fp.y;
    }
    setItemPos(ed.drag.id, x, y);
    ed.drag.moved = true;
    ed.dirty = true;
    var node = itemNode(ed.drag.id);
    if (node) {
      node.style.left = (x * 100) + '%';
      node.style.top = (y * 100) + '%';
      if (isTextId(ed.drag.id)) placeChrome();
    }
    e.preventDefault();
  }

  function onLayerPointerUp(e) {
    if (ed.widthDrag && (e.pointerId === undefined || e.pointerId === ed.widthDrag.pointerId)) {
      var wbox = ed.widthDrag.id === DRAFT_ID ? ed.draft : findText(ed.widthDrag.id);
      ed.widthDrag = null;
      if (wbox) settleTextItem(wbox);
      ed.dirty = true;
      renderStickers();
      return;
    }
    if (ed.resize && (e.pointerId === undefined || e.pointerId === ed.resize.pointerId)) {
      ed.resize = null;
      ed.dirty = true;
      renderStickers();
      return;
    }
    if (!ed.drag || (e.pointerId !== undefined && e.pointerId !== ed.drag.pointerId)) return;
    ed.drag = null;
    renderStickers();
  }

  /* 새 스티커 자리 — 날짜 숫자(좌상단)를 가리지 않도록 보드 가운데부터 놓고,
     9개를 넘으면 예전처럼 5칸 × 4줄로 이어 붙입니다. */
  var STK_SPOTS = [
    [0.5, 0.5], [0.3, 0.4], [0.7, 0.4], [0.3, 0.68], [0.7, 0.68],
    [0.5, 0.26], [0.5, 0.74], [0.18, 0.54], [0.82, 0.54]
  ];

  function addSticker(kind) {
    /* 붙인 스티커가 서로 겹치지 않게 차례로 놓습니다. */
    var i = ed.stickers.length;
    var x, y;
    if (i < STK_SPOTS.length) {
      x = STK_SPOTS[i][0];
      y = STK_SPOTS[i][1];
    } else {
      var j = i - STK_SPOTS.length;
      x = 0.16 + (j % 5) * 0.17;
      y = 0.16 + (Math.floor(j / 5) % 4) * 0.22;
    }
    ed.stickers.push({
      id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      kind: kind,
      x: x,
      y: y,
      scale: 1
    });
    ed.dirty = true;
    ed.selected = ed.stickers[ed.stickers.length - 1].id;
    renderStickers();
  }

  function deleteSticker(id) {
    ed.stickers = ed.stickers.filter(function (s) { return s.id !== id; });
    if (ed.selected === id) ed.selected = null;
    ed.dirty = true;
    renderStickers();
  }

  /* ---------------- 자판 글상자 여러 개 ---------------- */

  /* '추가' 버튼 글자 — 새 글을 쓰는 중이면 ➕, 고치는 중이면 ✓. */
  function updateTextAddBtn() {
    if (!els.textAdd) return;
    els.textAdd.textContent = ed.txtEdit ? '✓ 고치기 완료' : '➕ 글상자 추가';
    els.textAdd.classList.toggle('is-edit', !!ed.txtEdit);
  }

  /* 자판에 친 글 → 임시 글상자(미리보기) 초안. 자판에 글이 남아 있을 때만 있습니다. */
  function ensureDraft() {
    var val = els.text ? els.text.value : '';
    if (!String(val).trim()) { ed.draft = null; return null; }
    if (!ed.draft) {
      var spot = nextTextSpot();
      ed.draft = { id: DRAFT_ID, text: val, x: spot[0], y: spot[1], scale: TEXT_DEFAULT.scale, w: null };
    } else {
      ed.draft.text = val;
    }
    return ed.draft;
  }

  /* 미리보기 → 확정. 그때 고른 색(ed.color)이 이 글상자의 색으로 굳고, 뒤에 색을 바꿔도 안 바뀝니다. */
  function commitDraft() {
    if (!ed.draft) return null;
    var text = String(ed.draft.text || '').trim();
    if (!text) { ed.draft = null; return null; }
    var box = {
      id: newTextId(),
      text: text,
      color: isHex6(ed.color) ? ed.color.toLowerCase() : DEFAULT_INK,
      x: clamp01n(ed.draft.x), y: clamp01n(ed.draft.y),
      scale: clampTextScale(ed.draft.scale),
      w: clampTextW(ed.draft.w)
    };
    ed.texts.push(box);
    ed.draft = null;
    ed.selected = box.id;
    return box;
  }

  /* ➕ 글상자 추가 — 자판에 쓴 글을 새 글상자 하나로 보드에 올립니다.
     고치는 중(ed.txtEdit)이면 그 글상자를 확정하고 입력을 비웁니다. */
  function addTextFromInput() {
    if (ed.txtEdit) { finishTextEdit(); return true; }
    var val = els.text ? els.text.value : '';
    if (!String(val).trim()) { toast('자판에 글을 먼저 써 주세요.'); return false; }
    ensureDraft();
    var box = commitDraft();
    if (els.text) els.text.value = '';
    ed.dirty = true;
    if (box) ed.selected = box.id;
    renderStickers();
    toast(box ? '글상자를 추가했어요. 끌어서 옮기고 ↔·↘ 손잡이로 크기를 바꿔 보세요.' : '');
    return !!box;
  }

  /* ✏️ 글 고치기 — 누른 글상자의 글을 자판으로 불러와 고칩니다(색·자리·크기·너비는 그대로). */
  function startTextEdit(id) {
    var box = findText(id);
    if (!box) return;
    if (ed.txtEdit === id) return;
    /* 다른 글을 고치던 중이면 먼저 확정하고, 자판에 새 글을 쓰다 말았으면 잃지 않게 올려 둡니다. */
    if (ed.txtEdit) finishTextEdit();
    if (ed.draft && String(ed.draft.text || '').trim()) commitDraft();
    ed.txtEdit = id;
    ed.selected = id;
    if (els.text) els.text.value = box.text;
    updateTextAddBtn();
    renderStickers();
    if (els.text) {
      try { els.text.focus(); } catch (err) { /* noop */ }
    }
  }

  function finishTextEdit() {
    if (!ed.txtEdit) return;
    var id = ed.txtEdit;
    ed.txtEdit = null;
    var box = findText(id);
    if (box) {
      var text = String(els.text ? els.text.value : box.text).trim();
      if (!text) {
        ed.texts = ed.texts.filter(function (t) { return t.id !== id; });
        if (ed.selected === id) ed.selected = null;
        toast('빈 글상자를 지웠어요. 저장을 눌러야 반영돼요.');
      } else {
        box.text = text;
        ed.selected = id;
        toast('글상자 글을 고쳤어요. 저장을 눌러야 반영돼요.');
      }
    }
    if (els.text) els.text.value = '';
    ed.dirty = true;
    updateTextAddBtn();
    renderStickers();
  }

  function deleteTextBox(id) {
    if (id === DRAFT_ID) {
      ed.draft = null;
      if (els.text) els.text.value = '';
      if (ed.selected === DRAFT_ID) ed.selected = null;
      ed.dirty = true;
      renderStickers();
      toast('쓰던 글을 지웠어요.');
      return;
    }
    ed.texts = ed.texts.filter(function (t) { return t.id !== id; });
    if (ed.txtEdit === id) { ed.txtEdit = null; if (els.text) els.text.value = ''; updateTextAddBtn(); }
    if (ed.selected === id) ed.selected = null;
    ed.dirty = true;
    renderStickers();
    toast('글상자를 지웠어요. 저장을 눌러야 반영돼요.');
  }

  /* ---------------- 이벤트 묶기 ---------------- */

  var bound = false;

  function bindOnce() {
    if (bound) return;
    bound = true;
    els = {
      months: $('diary-months'),
      years: $('diary-years'),
      sentinel: $('diary-sentinel'),
      more: $('diary-more'),
      status: $('diary-status'),
      modal: $('diary-modal'),
      heading: $('diary-heading'),
      modalDay: $('diary-modal-day'),
      board: $('diary-board'),
      boardNum: $('diary-board-num'),
      boardPhoto: $('diary-photo'),
      boardTrace: $('diary-trace'),
      photoBtn: $('diary-photo-btn'),
      photoInput: $('diary-photo-input'),
      photoClear: $('diary-photo-clear'),
      traceBtn: $('diary-trace-btn'),
      traceInput: $('diary-trace-input'),
      traceBar: $('diary-trace-bar'),
      traceOpacity: $('diary-trace-opacity'),
      tracePct: $('diary-trace-pct'),
      traceToggle: $('diary-trace-toggle'),
      traceScale: $('diary-trace-scale'),
      traceScalePct: $('diary-trace-scale-pct'),
      traceLock: $('diary-trace-lock'),
      traceReset: $('diary-trace-reset'),
      traceHandle: $('diary-trace-handle'),
      traceBadge: $('diary-trace-badge'),
      traceClear: $('diary-trace-clear'),
      canvas: $('diary-canvas'),
      layer: $('diary-layer'),
      colors: $('diary-colors'),
      chip: $('diary-color-chip'),
      spec: $('diary-spectrum'),
      specMarker: $('diary-spectrum-marker'),
      tone: $('diary-brightness'),
      toneMarker: $('diary-brightness-marker'),
      widths: $('diary-widths'),
      eraser: $('diary-eraser'),
      undo: $('diary-undo'),
      clear: $('diary-clear'),
      stkBtn: $('diary-sticker-btn'),
      stkPanel: $('diary-sticker-panel'),
      stkGrid: $('diary-sticker-grid'),
      stkSearch: $('diary-sticker-search'),
      stkClear: $('diary-sticker-search-clear'),
      stkNote: $('diary-sticker-note'),
      text: $('diary-text'),
      textAdd: $('diary-text-add'),
      save: $('diary-save'),
      cancel: $('diary-cancel'),
      close: $('diary-close'),
      hint: $('diary-hint')
    };

    if (els.years) {
      /* 네이티브 드롭다운이라 'change'로 받습니다(마우스·터치 모두). */
      els.years.addEventListener('change', function (e) {
        var sel = e.target;
        if (!sel || sel.id !== 'diary-year-select') return;
        setYear(Number(sel.value));
      });
    }
    if (els.months) {
      els.months.addEventListener('click', function (e) {
        var cell = e.target.closest('[data-date]');
        if (!cell) return;
        openEditor(cell.getAttribute('data-date'));
      });
    }
    if (els.more) els.more.addEventListener('click', function () { appendMonth(); });
    if (els.sentinel && !('IntersectionObserver' in root)) {
      /* 아주 옛 브라우저: 버튼으로만 이어 붙입니다. */
    }

    var c = canvas();
    if (c) {
      c.addEventListener('pointerdown', onPointerDown);
      c.addEventListener('pointermove', onPointerMove);
      c.addEventListener('pointerup', onPointerUp);
      c.addEventListener('pointercancel', onPointerUp);
      c.addEventListener('pointerleave', onPointerUp);
      c.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
    if (els.layer) {
      els.layer.addEventListener('pointerdown', onLayerPointerDown);
      els.layer.addEventListener('pointermove', onLayerPointerMove);
      els.layer.addEventListener('pointerup', onLayerPointerUp);
      els.layer.addEventListener('pointercancel', onLayerPointerUp);
      els.layer.addEventListener('click', function (e) {
        var del = e.target.closest('[data-stk-del]');
        if (del) {
          e.stopPropagation();
          var did = del.getAttribute('data-stk-del');
          if (isTextId(did)) deleteTextBox(did);
          else deleteSticker(did);
          return;
        }
        var edBtn = e.target.closest('[data-txt-edit]');
        if (edBtn) {
          e.stopPropagation();
          startTextEdit(edBtn.getAttribute('data-txt-edit'));
          return;
        }
        var step = e.target.closest('[data-stk-step]');
        if (step) {
          e.stopPropagation();
          var item = step.closest('.dstk-item');
          var s = item ? itemInfo(item.getAttribute('data-stk-id')) : null;
          if (s) setItemScale(s.id, Number(s.scale) + Number(step.getAttribute('data-stk-step')) * STK_STEP);
        }
      });
    }
    if (els.stkBtn) {
      els.stkBtn.addEventListener('click', function () {
        setStickerPanel(els.stkPanel ? els.stkPanel.hidden : false);
      });
    }
    /* 이모지 검색 — 입력이 멈추면 잠깐 뒤(120ms)에 찾아 그립니다. */
    if (els.stkSearch) {
      els.stkSearch.addEventListener('input', function () {
        emojiQuery = els.stkSearch.value;
        if (els.stkClear) els.stkClear.hidden = !emojiQuery;
        if (emojiTimer) clearTimeout(emojiTimer);
        emojiTimer = setTimeout(function () { emojiTimer = null; drawStickerPanel(); }, SEARCH_DELAY);
      });
      els.stkSearch.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (emojiTimer) { clearTimeout(emojiTimer); emojiTimer = null; }
        emojiQuery = els.stkSearch.value;
        drawStickerPanel();
      });
    }
    if (els.stkClear) {
      els.stkClear.addEventListener('click', function () {
        if (els.stkSearch) { els.stkSearch.value = ''; els.stkSearch.focus(); }
        emojiQuery = '';
        els.stkClear.hidden = true;
        if (emojiTimer) { clearTimeout(emojiTimer); emojiTimer = null; }
        drawStickerPanel();
      });
    }
    /* 자판 기록 — 여기는 늘 '새 글상자'를 쓰는 칸입니다.
       글을 치면 그때 고른 색으로 보드에 미리보기(점선 상자)가 먼저 보이고,
       ➕ 글상자 추가를 누르면 그 자리·크기·너비 그대로 독립된 글상자 하나가 됩니다. */
    if (els.text) {
      els.text.addEventListener('input', function () {
        if (ed.txtEdit) {
          /* ✏️로 고치는 중인 글상자의 글만 바꿉니다 — 색·자리·크기·너비는 그대로. */
          var ebox = findText(ed.txtEdit);
          if (ebox) ebox.text = els.text.value;
          ed.dirty = true;
          renderStickers();
          return;
        }
        var hadDraft = ed.draft;
        ensureDraft();
        if (!ed.draft) {
          if (ed.selected === DRAFT_ID) ed.selected = null;
        } else if (!hadDraft) {
          ed.selected = DRAFT_ID;
        }
        ed.dirty = true;
        renderStickers();
      });
      els.text.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        addTextFromInput();
      });
    }
    if (els.textAdd) {
      els.textAdd.addEventListener('click', function () { addTextFromInput(); });
    }
    if (els.photoBtn && els.photoInput) {
      els.photoBtn.addEventListener('click', function () { els.photoInput.click(); });
      els.photoInput.addEventListener('change', function () {
        var f = els.photoInput.files && els.photoInput.files[0];
        els.photoInput.value = '';
        if (f) onPhotoFile(f);
      });
    }
    if (els.photoClear) {
      els.photoClear.addEventListener('click', function () {
        ed.photo = '';
        ed.dirty = true;
        renderPhoto();
        toast('배경 사진을 지웠어요. 저장을 눌러야 반영돼요.');
      });
    }
    if (els.traceBtn && els.traceInput) {
      els.traceBtn.addEventListener('click', function () { els.traceInput.click(); });
      els.traceInput.addEventListener('change', function () {
        var f = els.traceInput.files && els.traceInput.files[0];
        els.traceInput.value = '';
        if (f) onTraceFile(f);
      });
    }
    if (els.traceOpacity) {
      els.traceOpacity.addEventListener('input', function () {
        ed.traceOpacity = Math.min(100, Math.max(0, Number(els.traceOpacity.value) || 0));
        renderTrace();
      });
    }
    if (els.traceToggle) {
      els.traceToggle.addEventListener('click', function () {
        if (!ed.traceUrl) return;
        ed.traceHidden = !ed.traceHidden;
        /* 숨긴 채로는 옮기거나 키울 수 없으니 숨길 때는 위치·크기 조절 모드도 끕니다. */
        if (ed.traceHidden) { ed.traceUnlocked = false; resetTracePointers(); }
        renderTrace();
      });
    }
    if (els.traceScale) {
      els.traceScale.addEventListener('input', function () {
        ed.traceScale = clampTraceScale((Number(els.traceScale.value) || 100) / 100);
        renderTrace();
      });
    }
    if (els.traceLock) {
      els.traceLock.addEventListener('click', function () {
        if (!ed.traceUrl) return;
        ed.traceUnlocked = !ed.traceUnlocked;
        /* 숨김 상태에서 위치/크기를 누르면 자동으로 다시 보이게 합니다. */
        if (ed.traceHidden) ed.traceHidden = false;
        resetTracePointers();
        renderTrace();
        if (ed.traceUnlocked) toast('밑그림을 끌어서 옮기고, 두 손가락(마우스 휠)으로 크기를 바꿔 보세요. 다 되면 🔒 고정을 누르세요.');
      });
    }
    if (els.traceReset) {
      els.traceReset.addEventListener('click', function () {
        if (!ed.traceUrl) return;
        ed.traceX = 0;
        ed.traceY = 0;
        ed.traceScale = 1;
        traceBaseFromPointers();
        renderTrace();
        toast('밑그림을 원래 자리·크기로 되돌렸어요.');
      });
    }
    if (els.traceHandle) {
      els.traceHandle.addEventListener('pointerdown', onTraceHandleDown);
      els.traceHandle.addEventListener('pointermove', onTraceHandleMove);
      els.traceHandle.addEventListener('pointerup', onTraceHandleUp);
      els.traceHandle.addEventListener('pointercancel', onTraceHandleUp);
      els.traceHandle.addEventListener('wheel', onTraceWheel, { passive: false });
      els.traceHandle.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
    if (els.traceClear) {
      els.traceClear.addEventListener('click', function () {
        if (!ed.traceUrl) return;
        clearTrace();
        toast('밑그림을 지웠어요. 그린 선은 그대로 있어요.');
      });
    }
    if (els.stkGrid) {
      els.stkGrid.addEventListener('click', function (e) {
        var b = e.target.closest('[data-sticker]');
        if (!b) return;
        /* 고른 뒤에도 패널은 열어 둡니다 — 여러 개를 이어서 붙일 수 있게. */
        addSticker(b.getAttribute('data-sticker'));
      });
    }
    /* 스티커 버튼·패널 바깥을 누르면 패널을 닫습니다. */
    document.addEventListener('pointerdown', function (e) {
      if (!els.stkPanel || els.stkPanel.hidden) return;
      if (els.stkPanel.contains(e.target)) return;
      if (els.stkBtn && els.stkBtn.contains(e.target)) return;
      setStickerPanel(false);
    }, true);
    /* 색 고르기 — 위 스펙트럼 띠와 아래 밝기·채도 띠.
       포인터(마우스·터치·S펜)로 누르거나 끌면 그 지점의 색이 바로 펜·글상자 색이 됩니다. */
    if (els.spec) {
      els.spec.addEventListener('pointerdown', function (e) {
        if (typeof e.button === 'number' && e.button !== 0) return;
        e.preventDefault();
        try { els.spec.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        colorDrag.kind = 'hue'; colorDrag.id = e.pointerId;
        setHueAt(e);
      });
      els.spec.addEventListener('pointermove', function (e) {
        if (colorDrag.kind !== 'hue' || colorDrag.id !== e.pointerId) return;
        e.preventDefault();
        setHueAt(e);
      });
      var endHue = function (e) {
        if (colorDrag.kind !== 'hue' || (e && colorDrag.id !== e.pointerId)) return;
        colorDrag.kind = ''; colorDrag.id = null;
        saveLastColor(ed.color);
      };
      els.spec.addEventListener('pointerup', endHue);
      els.spec.addEventListener('pointercancel', endHue);
      els.spec.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); nudgeHue(-5); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); nudgeHue(5); }
      });
    }
    if (els.tone) {
      els.tone.addEventListener('pointerdown', function (e) {
        if (typeof e.button === 'number' && e.button !== 0) return;
        e.preventDefault();
        try { els.tone.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        colorDrag.kind = 'tone'; colorDrag.id = e.pointerId;
        toneTouched = true;
        setToneAt(e);
      });
      els.tone.addEventListener('pointermove', function (e) {
        if (colorDrag.kind !== 'tone' || colorDrag.id !== e.pointerId) return;
        e.preventDefault();
        setToneAt(e);
      });
      var endTone = function (e) {
        if (colorDrag.kind !== 'tone' || (e && colorDrag.id !== e.pointerId)) return;
        colorDrag.kind = ''; colorDrag.id = null;
        saveLastColor(ed.color);
      };
      els.tone.addEventListener('pointerup', endTone);
      els.tone.addEventListener('pointercancel', endTone);
      els.tone.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); toneTouched = true; nudgeTone(-2, 0); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); toneTouched = true; nudgeTone(2, 0); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); toneTouched = true; nudgeTone(0, 5); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); toneTouched = true; nudgeTone(0, -5); }
      });
    }
    if (els.widths) {
      els.widths.addEventListener('click', function (e) {
        var b = e.target.closest('[data-width]');
        if (!b) return;
        for (var i = 0; i < WIDTHS.length; i++) {
          if (WIDTHS[i].id === b.getAttribute('data-width')) {
            ed.widthId = WIDTHS[i].id;
            ed.width = WIDTHS[i].w;
            ed.alpha = WIDTHS[i].alpha || 1;
          }
        }
        ed.tool = 'pen';
        drawToolbar();
      });
    }
    if (els.eraser) {
      els.eraser.addEventListener('click', function () {
        ed.tool = ed.tool === 'eraser' ? 'pen' : 'eraser';
        drawToolbar();
      });
    }
    if (els.undo) els.undo.addEventListener('click', undo);
    if (els.clear) {
      els.clear.addEventListener('click', function () {
        if (!hasInk()) { clearCanvas(); return; }
        pushUndo();
        clearCanvas();
        ed.dirty = true;
        toast('그림을 모두 지웠어요. 실행 취소로 되돌릴 수 있어요.');
      });
    }
    if (els.save) els.save.addEventListener('click', saveEditor);
    if (els.cancel) els.cancel.addEventListener('click', function () { closeEditor(); });
    if (els.close) els.close.addEventListener('click', function () { closeEditor(); });
    if (els.modal) {
      els.modal.addEventListener('click', function (e) {
        if (e.target === els.modal) closeEditor();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (els.stkPanel && !els.stkPanel.hidden) { setStickerPanel(false); return; }
      if (els.modal && !els.modal.hidden) closeEditor();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (!st.started || !st.token || st.dirty) return;
      pull();
    });
    root.addEventListener('online', function () {
      if (!st.started || !st.token) return;
      pull();
    });
  }

  root.ShelfDiary = {
    init: function (h) { hooks = h || {}; bindOnce(); registerSync(); },
    start: start,
    lock: lock,
    show: show,
    hide: hide,
    count: count,
    sync: syncWithRemote,
    registerSync: registerSync,
    setYear: setYear,
    open: openEditor,
    setEnglishSticker: setEnglishSticker,
    syncEnglishDays: syncEnglishDays,
    STICKERS: STICKERS,
    /* 검증용 */
    _state: function () {
      return {
        year: st.year,
        months: st.months.slice(),
        entries: Object.keys(st.entries).length,
        status: st.status,
        sha: st.sha,
        color: ed.color,
        selected: ed.selected,
        txtEdit: ed.txtEdit,
        texts: ed.texts.map(function (t) {
          return { id: t.id, text: t.text, color: t.color, x: t.x, y: t.y, scale: t.scale, w: t.w };
        }),
        draft: ed.draft ? {
          id: ed.draft.id, text: ed.draft.text, x: ed.draft.x, y: ed.draft.y,
          scale: ed.draft.scale, w: ed.draft.w
        } : null,
        trace: {
          on: !!ed.traceUrl, opacity: ed.traceOpacity, hidden: ed.traceHidden,
          x: ed.traceX, y: ed.traceY, scale: ed.traceScale, unlocked: ed.traceUnlocked
        }
      };
    }
  };

  /* sync.js가 이미 불러온 뒤(스크립트 순서상)라 바로 ☁️ 동기화에 묶어 둡니다. */
  registerSync();
})(typeof globalThis !== 'undefined' ? globalThis : this);
