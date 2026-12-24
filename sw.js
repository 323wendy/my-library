/* 나만의 기록 — 오프라인 캐시
   앱 껍데기(화면·코드·스타일)는 **네트워크 우선**으로 받아 새 배포가 바로 반영되고,
   인터넷이 없을 때만 저장해 둔 사본을 씁니다.
   기록 데이터(books.json · videos.json · webtoons.json · diary.enc.json ·
   english-days.json · *.enc.json)는 항상 새로 확인합니다.
   비밀 보관함(secret-webtoons.json)은 앱이 GitHub API로 직접 다루고(암호문),
   이 캐시는 건드리지 않습니다. */
const CACHE = 'shelf-v54';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './core.js',
  './vault.js',
  './sync.js',
  './secret.js',
  './diary.js',
  './english.js',
  './english.css',
  './stocks-core.js',
  './stocks-quotes.js',
  './stocks.js',
  './stocks.css',
  './app.js',
  './emoji-ko.json',
  './manifest.webmanifest',
  './icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];
/* 캐릭터 스티커 25개(오프라인에서도 붙일 수 있게 함께 저장) */
for (let i = 1; i <= 25; i++) SHELL.push('./stickers/char-' + (i < 10 ? '0' + i : i) + '.webp');
/* 필테·요가·조퇴 사진 스티커 */
SHELL.push('./stickers/pilates.webp');
SHELL.push('./stickers/yoga.webp');
SHELL.push('./stickers/early-leave.webp');
SHELL.push('./stickers/english.webp');
SHELL.push('./stickers/naegahaenaem.webp');
SHELL.push('./stickers/gatsaeng.webp');
SHELL.push('./stickers/busy.webp');
SHELL.push('./stickers/ounwan.webp');
SHELL.push('./stickers/goal.webp');
SHELL.push('./stickers/not-easy.webp');
SHELL.push('./stickers/paseuseu.webp');
SHELL.push('./stickers/completion.webp');   /* COMPLETION 도장 */
const DATA_FILES = ['/books.json', '/videos.json', '/webtoons.json', '/vault.enc.json',
  '/diary.enc.json', '/english-days.json', '/english-answers.enc.json', '/stocks.enc.json',
  '/emoji-ko.json'];

/* 화면·코드·스타일은 네트워크 우선(새로 올린 코드가 캐시에 묻히지 않게) */
function isShellRequest(request, url) {
  if (request.mode === 'navigate') return true;
  return /\.(?:html|css|js|webmanifest)$/i.test(url.pathname);
}

/* ?v=30 같은 버전 쿼리를 붙여도 같은 파일로 찾도록 쿼리를 뺀 주소로 저장·조회합니다. */
function cacheKey(url) {
  return url.origin + url.pathname;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(SHELL.map((url) =>
        fetch(new Request(url, { cache: 'reload' }))
          .then((res) => (res && res.ok ? cache.put(url, res) : null))
          .catch(() => null)
      ))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 기록 데이터는 네트워크 우선 (GitHub에 새 기록을 올리면 바로 보이도록)
  if (DATA_FILES.some((name) => url.pathname.endsWith(name))) {
    event.respondWith(
      fetch(url.href, { cache: 'no-store', credentials: 'same-origin' })
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(cacheKey(url), copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(cacheKey(url)).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // 앱 껍데기(화면·코드·스타일)는 네트워크 우선 — 온라인이면 항상 최신 코드
  if (isShellRequest(request, url)) {
    event.respondWith(
      fetch(url.href, { cache: 'no-store', credentials: 'same-origin' })
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(cacheKey(url), copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(cacheKey(url))
          .then((hit) => hit || caches.match('./index.html'))
          .then((hit) => hit || caches.match('./'))
          .then((hit) => hit || new Response('오프라인 상태예요. 연결을 확인해 주세요.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          })))
    );
    return;
  }

  // 나머지(표지·스티커·아이콘 이미지)는 캐시 우선
  event.respondWith(
    caches.match(cacheKey(url)).then((hit) => {
      if (hit) return hit;
      return fetch(url.href).then((response) => {
        if (response && response.ok && /\.(?:png|jpg|jpeg|webp|svg|gif)$/i.test(url.pathname)) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(cacheKey(url), copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
