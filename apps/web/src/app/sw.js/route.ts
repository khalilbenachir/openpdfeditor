import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * The service worker, made at request time so it can list this build's files.
 * It precaches the static files (scripts, styles, the PDF engine's WASM; the PDF
 * fonts in /fonts are kept the first time the editor uses them),
 * so every browser tool keeps working without a connection after the first visit.
 */
export const dynamic = 'force-dynamic';

let cached: string | null = null;

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function build(): string {
  const root = process.cwd();
  const next = join(root, '.next');
  const buildId = existsSync(join(next, 'BUILD_ID'))
    ? readFileSync(join(next, 'BUILD_ID'), 'utf8').trim()
    : 'dev';
  const urls = [
    ...walk(join(next, 'static'))
      .filter((p) => !p.endsWith('.map'))
      .map((p) => `/_next/static/${relative(join(next, 'static'), p).split(sep).join('/')}`),
    '/icon.svg',
    '/icons/192.png',
    '/icons/512.png',
    '/manifest.webmanifest',
  ];
  return `/* OpenPDFEditor service worker, build ${buildId} */
const VERSION = ${JSON.stringify(buildId)};
const STATIC = 'ope-static-' + VERSION;
const PAGES = 'ope-pages';
const ASSETS = ${JSON.stringify(urls)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC).then(async (cache) => {
      // Small batches, so one failed file does not stop the others.
      for (let i = 0; i < ASSETS.length; i += 20)
        await Promise.all(ASSETS.slice(i, i + 20).map((u) => cache.add(u).catch(() => {})));
    }).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('ope-static-') && k !== STATIC).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

// The page asks for its language's tool pages, so they open offline too.
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'cache-pages' || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(PAGES).then((cache) =>
      Promise.all(data.urls.map((u) => cache.add(new Request(u, { credentials: 'same-origin' })).catch(() => {}))),
    ).then(() => event.source && event.source.postMessage({ type: 'pages-cached' })),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (e) {
    const hit =
      (await cache.match(request, { ignoreVary: true })) ||
      (await caches.match(request, { ignoreVary: true, ignoreSearch: !request.url.includes('_rsc=') }));
    if (hit) return hit;
    if (request.mode === 'navigate') {
      const lang = new URL(request.url).pathname.split('/')[1] || 'en';
      const home = await cache.match('/' + lang);
      if (home) return home;
    }
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;
  // Hashed or fixed files: the query only carries settings (worker bootstrap), never a version.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((hit) =>
        // A copy without the cached URL: a worker script then keeps its own address,
        // with the #params= its bootstrap reads.
        hit ? new Response(hit.body, hit) : fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(STATIC).then((c) => c.put(request, copy));
        }
        return response;
      })),
    );
    return;
  }
  event.respondWith(networkFirst(request));
});
`;
}

export function GET() {
  cached ??= build();
  return new Response(cached, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': '/',
    },
  });
}
