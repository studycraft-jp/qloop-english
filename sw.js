// アプリ本体(js/css/html)を変更して公開したら、VERSION を上げること。
// data/*.json だけ変えた場合は上げなくてよい（開くたびに裏で更新される）。
const VERSION = 'v152';
const APP_CACHE_PREFIX = 'toeic-';
const SHELL_PREFIX = `${APP_CACHE_PREFIX}shell-`;
const SHELL = `${SHELL_PREFIX}${VERSION}`;
const DATA = `${APP_CACHE_PREFIX}data`;
const IMG = `${APP_CACHE_PREFIX}img`;
const FILES = [
  './', 'index.html', 'privacy.html', 'terms.html', 'credits.html', 'manifest.webmanifest',
  'css/style.css', 'css/glass.css', 'js/glass.js', 'js/slide.js', 'js/pickers.js', 'icons/glass-1.svg', 'icons/glass-2.svg', 'icons/glass-3.svg', 'icons/glass-4.svg', 'icons/glass-5.svg', 'icons/glass-6.svg', 'icons/glass-7.svg', 'icons/glass-8.svg', 'icons/glass-9.svg',
  'fonts/LINESeedJP-Bold.woff2', 'fonts/LINESeedJP-ExtraBold.woff2',
  'js/forms.js', 'js/sheet.js', 'js/inapp.js', 'js/app.js', 'js/adfree.js', 'js/legal-theme.js', 'js/pwa.js', 'js/install-button.js', 'js/plan.js', 'js/mock.js', 'js/storage.js', 'js/speech.js', 'js/srs.js', 'js/quiz.js', 'js/demo.js', 'js/credit.js', 'js/credits.js', 'js/bilingual.js',
  'js/segview.js', 'js/setquiz.js', 'js/part6.js', 'js/part7.js', 'js/part34.js', 'js/part1.js', 'js/vocablist.js', 'js/trhtml.js', 'js/reading.js', 'js/listeningtab.js', 'js/motion.js', 'js/intro.js',
  'js/vocab.js', 'js/finish.js', 'js/vocabaudio.js', 'js/vocabclips.js', 'js/part5.js', 'js/listening.js', 'js/stats.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png', 'icons/favicon-16.png', 'icons/q-loop.svg',
  'img/ogp.png',
];

const materials = ['vocab', 'part1', 'listening', 'part34', 'part5', 'part6', 'part7']
  .map(name => new URL(`data/${name}.json`, self.registration.scope).href);
const requests = new Map();

const photoMaterial = new URL('data/part1.json', self.registration.scope).href;

async function cachePhotos(items, progress) {
  const cache = await caches.open(IMG);
  const urls = [...new Set(items.map(q => new URL(q.image, self.registration.scope).href))];
  let next = 0, done = 0;
  async function worker() {
    while (next < urls.length) {
      const url = urls[next++];
      if (!await cache.match(url)) await refreshPhoto(cache, url);
      done++;
      if (progress && (done % 10 === 0 || done === urls.length)) await progress(done, urls.length);
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
}

async function refreshPhoto(cache, url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) {
    throw Error('写真を読み込めませんでした');
  }
  await cache.put(url, response.clone());
  return response;
}

async function prepareOffline() {
  const cache = await caches.open(DATA);
  await Promise.all(materials.map(async url => {
    const response = await cache.match(url) || await revalidate(url);
    if (url === photoMaterial) await cachePhotos(await response.clone().json(), async (done, total) => {
      for (const client of await self.clients.matchAll()) client.postMessage({ type: 'offline-progress', done, total });
    });
  }));
}

let preparing;
async function refresh(url) {
  const cache = await caches.open(DATA);
  const old = await cache.match(url);
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  const etag = response.headers.get('ETag');
  if (old && etag && etag === old.headers.get('ETag')) return old;
  const body = await response.clone().text();
  if (old && body === await old.clone().text()) return old;
  const items = JSON.parse(body);
  if (!Array.isArray(items) || !items.length) throw Error('Empty material');
  if (old && url === photoMaterial) await cachePhotos(items);
  await cache.put(url, response.clone());
  if (old) {
    const clients = await self.clients.matchAll();
    clients.forEach(client => client.postMessage({ type: 'material-updated' }));
  }
  return response;
}

function revalidate(url) {
  if (!requests.has(url)) {
    requests.set(url, refresh(url).finally(() => requests.delete(url)));
  }
  return requests.get(url);
}

self.addEventListener('install', event => {
  // 本体が保存できたら起動可能にする。教材の保存は中断後も続きから再試行する。
  event.waitUntil(caches.open(SHELL).then(cache =>
    cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('message', event => {
  if (event.data?.type === 'prepare-offline') {
    preparing ??= prepareOffline().finally(() => { preparing = null; });
    const reply = ready => event.source?.postMessage({ type: 'offline-status', ready });
    event.waitUntil(preparing.then(() => reply(true), () => reply(false)));
  }
  if (event.data?.type === 'apply-update') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'check-materials') {
    event.waitUntil(Promise.allSettled(materials.map(revalidate)).then(results => {
      event.ports[0]?.postMessage({ ok: results.every(result => result.status === 'fulfilled') });
    }));
  }
});

self.addEventListener('activate', e => {
  const keep = new Set([SHELL, DATA, IMG]);
  e.waitUntil(
    caches.keys()
      // 同一オリジン配下の他アプリ用キャッシュを消さないよう、このアプリの接頭辞（toeic-）に一致する古いキャッシュだけを削除する。
      .then(keys => Promise.all(keys.filter(k => k.startsWith(APP_CACHE_PREFIX) && !keep.has(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (new URL(req.url).pathname.includes('/audio/')) return;

  // 模試は開いた時だけ取得。最新版を優先し、オフライン時は前回の内容を使う。
  if (new URL(req.url).pathname.includes('/data/mock')) {
    e.respondWith((async () => {
      const cache = await caches.open(DATA);
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok) {
          await cache.put(req, res.clone()).catch(() => {});
          return res;
        }
      } catch { /* 通信できない場合はキャッシュを確認 */ }
      return (await cache.match(req)) || Response.error();
    })());
    return;
  }
  if (materials.includes(req.url)) {
    const fresh = revalidate(req.url);
    e.waitUntil(fresh.then(() => {}, () => {}));
    e.respondWith(caches.open(DATA).then(async cache => (await cache.match(req)) || (await fresh).clone()));
    return;
  }
  if (new URL(req.url).pathname.includes('/img/') && !new URL(req.url).pathname.endsWith('/img/ogp.png')) {
    const cache = caches.open(IMG);
    const fresh = cache.then(store => refreshPhoto(store, req.url));
    e.waitUntil(fresh.catch(() => {}));
    e.respondWith(cache.then(async store => (await store.match(req)) || await fresh));
    return;
  }
  // 本体: 保存済み優先。Cloudflareが .html を拡張子なしのURLへ転送するため、
  // 転送済みの応答をそのまま返すとSafariがページ遷移を拒否する。中身だけ詰め替えて返す。
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const res = (await cache.match(req, { ignoreSearch: true })) || await fetch(req);
    if (!res.redirected) return res;
    const headers = new Headers(res.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  })());
});
