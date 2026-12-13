/* 나만의 기록 — 오프라인 캐시
   앱 껍데기만 저장하고, 기록 데이터(books.json · videos.json · webtoons.json ·
   english-days.json · *.enc.json)는
   항상 새로 확인합니다. 비밀 보관함(secret-webtoons.json)은 앱이 GitHub API로
   직접 다루고(암호문), 이 캐시는 건드리지 않습니다. */
const CACHE = 'shelf-v23';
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
  './manifest.webmanifest',
  './icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];
/* 캐릭터 스티커 25개(오프라인에서도 붙일 수 있게 함께 저장) */
for (let i = 1; i <= 25; i++) SHELL.push('./stickers/char-' + (i < 10 ? '0' + i : i) + '.webp');
const DATA_FILES = ['/books.json', '/videos.json', '/webtoons.json', '/vault.enc.json',
  '/english-days.json', '/english-answers.enc.json', '/stocks.enc.json'];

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
      fetch(request, { cache: 'no-store' })
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('./' + url.pathname.split('/').pop())))
    );
    return;
  }

  // 나머지(표지 이미지 포함)는 캐시 우선
  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response && response.ok && url.pathname.match(/\.(?:css|js|png|jpg|jpeg|webp|svg|webmanifest|html)$/)) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
