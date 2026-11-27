/* AUTO-GENERATED SERVICE WORKER — LPS PERSONAL OFFLINE-FIRST PWA */
const CACHE_VERSION = "BS3HeG1XnSUJqZV7fvTxl";
const SHELL_CACHE = `lps-shell-${CACHE_VERSION}`;
const STATIC_CACHE = `lps-static-${CACHE_VERSION}`;
const RSC_CACHE = `lps-rsc-${CACHE_VERSION}`;
const FONT_CACHE = "lps-google-fonts-v1";

const APP_SHELL_ROUTES = [
  "/",
  "/athletes",
  "/factory-floor",
  "/loads",
  "/agenda",
  "/settings",
  "/auth",
  "/manifest.webmanifest",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg"
];
const PRECACHE_STATIC_ASSETS = [
  "/_next/static/BS3HeG1XnSUJqZV7fvTxl/_buildManifest.js",
  "/_next/static/BS3HeG1XnSUJqZV7fvTxl/_ssgManifest.js",
  "/_next/static/chunks/117-e8b5821ac153ec0e.js",
  "/_next/static/chunks/134-0a14d2f8b2e38f1c.js",
  "/_next/static/chunks/186-8e4f07a36ba01fd3.js",
  "/_next/static/chunks/28-12dc6292cb473410.js",
  "/_next/static/chunks/350-68988810e6f29edc.js",
  "/_next/static/chunks/444-480f8a2304e33b43.js",
  "/_next/static/chunks/44530001-f9675aa827440b71.js",
  "/_next/static/chunks/529-80ec0c6b4a235310.js",
  "/_next/static/chunks/552-5170fc3a98ca3d80.js",
  "/_next/static/chunks/562-c605330f219bbc35.js",
  "/_next/static/chunks/566-993f8e45e97f152b.js",
  "/_next/static/chunks/595-083786e712a9306c.js",
  "/_next/static/chunks/6-bd711657b0cb19ff.js",
  "/_next/static/chunks/608-9a2ad5f375e717f5.js",
  "/_next/static/chunks/754-30b5318bc6d3de54.js",
  "/_next/static/chunks/900-1119f218cdbbe5c2.js",
  "/_next/static/chunks/app/agenda/page-a711afa1b68e5bc9.js",
  "/_next/static/chunks/app/athletes/page-13b22e7949052b42.js",
  "/_next/static/chunks/app/auth/page-5cf9713ffb9001ca.js",
  "/_next/static/chunks/app/factory-floor/page-210f35573db60a3f.js",
  "/_next/static/chunks/app/layout-bc8444cd7962dd16.js",
  "/_next/static/chunks/app/loading-e47777fc7331dc77.js",
  "/_next/static/chunks/app/loads/page-abd0e647306eeacb.js",
  "/_next/static/chunks/app/page-6ae2f4507575bbe4.js",
  "/_next/static/chunks/app/settings/page-bcb6ad3e957a53c5.js",
  "/_next/static/chunks/app/_not-found/page-16891237c985a52d.js",
  "/_next/static/chunks/f75dc1a8-5014dbb29c61b596.js",
  "/_next/static/chunks/fd9d1056-17ce1eb79d6b0ab3.js",
  "/_next/static/chunks/framework-00a8ba1a63cfdc9e.js",
  "/_next/static/chunks/main-525e00d5de5497af.js",
  "/_next/static/chunks/main-app-89e5c6adc2365a99.js",
  "/_next/static/chunks/pages/_app-15e2daefa259f0b5.js",
  "/_next/static/chunks/pages/_error-28b803cb2479b966.js",
  "/_next/static/chunks/polyfills-42372ed130431b0a.js",
  "/_next/static/chunks/webpack-cebdacc7cc4aa95c.js",
  "/_next/static/css/29c1ce2d20ee697f.css",
  "/_next/static/media/19cfc7226ec3afaa-s.woff2",
  "/_next/static/media/21350d82a1f187e9-s.woff2",
  "/_next/static/media/8e9860b6e62d6359-s.woff2",
  "/_next/static/media/ba9851c3c22cd980-s.woff2",
  "/_next/static/media/c5fe6dc8356a8c31-s.woff2",
  "/_next/static/media/df0a9ae256c0569c-s.woff2",
  "/_next/static/media/e4af272ccee01ff0-s.p.woff2"
];

function normalizePathname(pathname) {
  if (!pathname || pathname === "/") return "/";
  return pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

async function putInBatches(cacheName, urls, batchSize = 8) {
  const cache = await caches.open(cacheName);
  for (let i = 0; i < urls.length; i += batchSize) {
    const slice = urls.slice(i, i + batchSize);
    await Promise.allSettled(
      slice.map(async (url) => {
        const req = new Request(url, { credentials: "same-origin" });
        const res = await fetch(req);
        if (res && res.ok && !res.redirected) {
          await cache.put(url, res.clone());
        }
      })
    );
  }
}

async function fetchWithTimeout(request, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      await putInBatches(SHELL_CACHE, APP_SHELL_ROUTES, 4);
      await putInBatches(STATIC_CACHE, PRECACHE_STATIC_ASSETS, 10);
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const validCaches = new Set([
        SHELL_CACHE,
        STATIC_CACHE,
        RSC_CACHE,
        FONT_CACHE,
      ]);
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key.startsWith("lps-") && !validCaches.has(key)) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "WARM_APP_SHELL" && Array.isArray(data.routes)) {
    event.waitUntil(putInBatches(SHELL_CACHE, data.routes, 4));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // 1. NUNCA interceptar mutações (POST, PATCH, PUT, DELETE) — exclusivas da syncQueue Dexie
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return;
  }

  // 2. NUNCA interceptar rotas /api/* ou endpoints do Supabase
  if (
    url.pathname.startsWith("/api/") ||
    url.hostname.includes("supabase.co") ||
    url.hostname.includes("supabase.in")
  ) {
    return;
  }

  // 3. Google Fonts (Cache-First para tipografia offline)
  if (
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com"
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONT_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && (response.ok || response.type === "opaque")) {
            await cache.put(request, response.clone());
          }
          return response;
        } catch {
          return Response.error();
        }
      })()
    );
    return;
  }

  // Ignorar outros domínios externos (ex: YouTube embeds)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Ignorar o próprio arquivo do Service Worker
  if (url.pathname === "/sw.js") {
    return;
  }

  // 4. Assets Estáticos Imutáveis (/_next/static/**, ícones, manifest, imagens locais) -> Cache-First
  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    /\.(?:js|css|woff2?|ttf|otf|svg|png|jpg|jpeg|gif|webp|ico)$/i.test(
      url.pathname
    );

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const exactMatch =
          (await cache.match(request)) ||
          (await cache.match(url.pathname)) ||
          (await caches.match(url.pathname));
        if (exactMatch) return exactMatch;

        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            await cache.put(url.pathname, networkRes.clone());
          }
          return networkRes;
        } catch {
          return Response.error();
        }
      })()
    );
    return;
  }

  // 5. Requisições RSC do Next.js App Router (transição SPA entre abas) -> Network-First com fallback Cache normalizado
  const isRscRequest =
    request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");

  if (isRscRequest) {
    const normalizedPath = normalizePathname(url.pathname);
    const rscCacheKey = `${url.origin}${normalizedPath}?__lps_rsc=1`;

    event.respondWith(
      (async () => {
        const cache = await caches.open(RSC_CACHE);
        try {
          const networkRes = await fetchWithTimeout(request, 3000);
          if (networkRes && networkRes.ok && !networkRes.redirected) {
            await cache.put(rscCacheKey, networkRes.clone());
          }
          return networkRes;
        } catch {
          const cachedRsc = await cache.match(rscCacheKey);
          if (cachedRsc) {
            return cachedRsc;
          }
          // Se o payload RSC ainda não estiver em cache, retorna erro controlado para o Next.js
          // acionar a navegação HTML, que será atendida imediatamente pelo SHELL_CACHE abaixo!
          return Response.error();
        }
      })()
    );
    return;
  }

  // 6. Navegações HTML (abertura do app, reload F5 ou fallback de rota sem internet) -> Network-First com fallback App Shell
  const acceptHeader = request.headers.get("Accept") || "";
  const isHtmlNavigation =
    request.mode === "navigate" || acceptHeader.includes("text/html");

  if (isHtmlNavigation) {
    const normalizedPath = normalizePathname(url.pathname);

    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const networkRes = await fetchWithTimeout(request, 3500);
          if (networkRes && networkRes.ok && !networkRes.redirected) {
            await cache.put(normalizedPath, networkRes.clone());
          }
          return networkRes;
        } catch {
          const cachedRouteHtml = await cache.match(normalizedPath);
          if (cachedRouteHtml) {
            return cachedRouteHtml;
          }
          const cachedRootShell = await cache.match("/");
          if (cachedRootShell) {
            return cachedRootShell;
          }
          return new Response(
            "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"/><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/><title>LPS Personal Offline</title></head><body style=\"background:#09090b;color:#f4f4f5;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center\"><div><h1 style=\"color:#D4AF37;font-size:18px\">LPS Personal • Modo Offline</h1><p style=\"color:#a1a1aa;font-size:14px\">Abra o aplicativo conectado uma primeira vez para concluir o cache inicial do App Shell.</p></div></body></html>",
            {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            }
          );
        }
      })()
    );
  }
});
