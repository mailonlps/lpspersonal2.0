import fs from "node:fs";
import path from "node:path";

/**
 * Gera deterministicamente public/sw.js injetando todos os chunks estáticos
 * compilados em .next/static/** e as rotas principais do App Shell do Next.js 14.
 */
export function generateServiceWorkerFile(rootDir = process.cwd(), explicitBuildId) {
  const nextDir = path.join(rootDir, ".next");
  const staticDir = path.join(nextDir, "static");
  const publicDir = path.join(rootDir, "public");
  const buildIdPath = path.join(nextDir, "BUILD_ID");

  let buildId = explicitBuildId || "";
  if (!buildId && fs.existsSync(buildIdPath)) {
    buildId = fs.readFileSync(buildIdPath, "utf8").trim();
  }
  if (!buildId) {
    buildId = `lps-${Date.now()}`;
  }

  const staticAssets = [];

  function walkStatic(currentDir) {
    if (!fs.existsSync(currentDir)) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walkStatic(fullPath);
      } else if (entry.isFile() && !entry.name.endsWith(".map")) {
        const rel = path
          .relative(staticDir, fullPath)
          .split(path.sep)
          .map((segment) => encodeURIComponent(segment))
          .join("/");
        staticAssets.push(`/_next/static/${rel}`);
      }
    }
  }

  walkStatic(staticDir);

  const appShellRoutes = [
    "/",
    "/athletes",
    "/factory-floor",
    "/loads",
    "/agenda",
    "/settings",
    "/auth",
    "/manifest.webmanifest",
    "/icons/icon-192.svg",
    "/icons/icon-512.svg",
  ];

  const swSource = `/* AUTO-GENERATED SERVICE WORKER — LPS PERSONAL OFFLINE-FIRST PWA */
const CACHE_VERSION = ${JSON.stringify(buildId)};
const SHELL_CACHE = \`lps-shell-\${CACHE_VERSION}\`;
const STATIC_CACHE = \`lps-static-\${CACHE_VERSION}\`;
const RSC_CACHE = \`lps-rsc-\${CACHE_VERSION}\`;
const FONT_CACHE = "lps-google-fonts-v1";

const APP_SHELL_ROUTES = ${JSON.stringify(appShellRoutes, null, 2)};
const PRECACHE_STATIC_ASSETS = ${JSON.stringify(staticAssets, null, 2)};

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
    /\\.(?:js|css|woff2?|ttf|otf|svg|png|jpg|jpeg|gif|webp|ico)$/i.test(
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
    const rscCacheKey = \`\${url.origin}\${normalizedPath}?__lps_rsc=1\`;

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
            "<!doctype html><html lang=\\"pt-BR\\"><head><meta charset=\\"utf-8\\"/><meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1\\"/><title>LPS Personal Offline</title></head><body style=\\"background:#09090b;color:#f4f4f5;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center\\"><div><h1 style=\\"color:#D4AF37;font-size:18px\\">LPS Personal • Modo Offline</h1><p style=\\"color:#a1a1aa;font-size:14px\\">Abra o aplicativo conectado uma primeira vez para concluir o cache inicial do App Shell.</p></div></body></html>",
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
`;

  fs.mkdirSync(publicDir, { recursive: true });
  const swOutputPath = path.join(publicDir, "sw.js");
  fs.writeFileSync(swOutputPath, swSource, "utf8");
  return {
    swOutputPath,
    buildId,
    staticAssetsCount: staticAssets.length,
    routesCount: appShellRoutes.length,
  };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("generate-sw.mjs")) {
  const info = generateServiceWorkerFile();
  console.log(
    `[LPS PWA] public/sw.js gerado (buildId: ${info.buildId}, rotas: ${info.routesCount}, assets estáticos: ${info.staticAssetsCount})`
  );
}
