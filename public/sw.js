/* 合欢歡の侦探所 Service Worker —— 只缓存静态外壳；/api 永远走网络 */
const CACHE = 'huanhe-shell-v1';
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/library.js',
  '/first-level.mjs', '/official-channels.mjs', '/second-level.mjs',
  '/manifest.webmanifest',
  '/assets/avatars/master.jpg', '/assets/avatars/gemini.jpg', '/assets/avatars/glm.jpg', '/assets/avatars/dsh.jpg',
  '/assets/icons/icon-192.png', '/assets/icons/icon-512.png', '/assets/icons/apple-touch-icon.png',
  '/assets/stickers/heart.svg', '/assets/stickers/star.svg', '/assets/stickers/note.svg', '/assets/stickers/cat.svg',
  '/assets/sponsor/wechat.jpg', '/assets/sponsor/alipay.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // API 必须实时
  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html')))
  );
});
