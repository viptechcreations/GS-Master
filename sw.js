// ============================================================================
// UNIVERSAL 24-HOUR OFFLINE SERVICE WORKER (GS Master / Math Master / Vocab Master)
// ============================================================================
// Offline access sirf 24 ghante tak valid rahega.
// 24 ghante baad cache auto-reset ho jayega aur naya 24h window unlock karne ke liye
// ek baar internet se connect karke app kholna hoga.

const CACHE_VERSION = "master-offline-24h-v1";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const META_CACHE = `${CACHE_VERSION}-meta`;
const META_KEY = "/__offline_expiry_meta__";

// 24 Hours in milliseconds (24 * 60 * 60 * 1000)
const OFFLINE_TTL_MS = 24 * 60 * 60 * 1000;

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./books.html",
  "./articles.html",
  "./marathons.html",
  "./mindmap.html",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png"
];

const CACHEABLE_CDNS = [
  "cdn.tailwindcss.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net"
];

// ---- Helper: Save current timestamp as last online sync ----
async function updateOnlineTimestamp() {
  try {
    const meta = await caches.open(META_CACHE);
    await meta.put(
      META_KEY,
      new Response(JSON.stringify({ lastOnline: Date.now() }), {
        headers: { "Content-Type": "application/json" }
      })
    );
  } catch (_) {}
}

// ---- Helper: Check if 24-hour offline window is still valid ----
async function isOfflineAccessValid() {
  try {
    const meta = await caches.open(META_CACHE);
    const res = await meta.match(META_KEY);
    if (!res) return false;
    const data = await res.json();
    if (!data || !data.lastOnline) return false;
    return (Date.now() - Number(data.lastOnline)) <= OFFLINE_TTL_MS;
  } catch (_) {
    return false;
  }
}

// ---- Helper: Reset / Clear all cached app data after 24 hours ----
async function resetExpiredCaches() {
  try {
    await Promise.all([
      caches.delete(STATIC_CACHE),
      caches.delete(RUNTIME_CACHE),
      caches.delete(META_CACHE)
    ]);
  } catch (_) {}
}

// ---- Helper: Clean Branded "24h Offline Expired" Page ----
function buildExpiredHtmlResponse() {
  const html = `<!DOCTYPE html>
<html lang="hi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Offline Access Expired</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      font-family: system-ui, -apple-system, sans-serif;
      background: #f8fafc; color: #0f172a; padding: 20px; box-sizing: border-box;
    }
    .card {
      max-width: 380px; width: 100%; background: #ffffff; border: 1px solid #e2e8f0;
      border-radius: 24px; padding: 28px 24px; text-align: center;
      box-shadow: 0 14px 30px -10px rgba(79, 70, 229, 0.16);
    }
    .icon {
      width: 60px; height: 60px; margin: 0 auto 14px; border-radius: 18px;
      background: linear-gradient(135deg, #4f46e5, #7c3aed); color: #fff;
      display: flex; align-items: center; justify-content: center; font-size: 28px;
    }
    h2 { margin: 0 0 8px; font-size: 18px; font-weight: 800; color: #0f172a; }
    p { margin: 0 0 18px; font-size: 13px; line-height: 1.6; color: #475569; font-weight: 600; }
    button {
      width: 100%; padding: 12px 16px; border: none; border-radius: 14px; cursor: pointer;
      background: linear-gradient(90deg, #4f46e5, #7c3aed); color: #fff;
      font-size: 13px; font-weight: 800;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">⏳</div>
    <h2>24 घंटे का Offline Access समाप्त हो गया</h2>
    <p>आपका ऑफलाइन डेटा रीसेट हो गया है। अगले 24 घंटे का ऑफलाइन एक्सेस और नए अपडेट्स पाने के लिए कृपया एक बार इंटरनेट ऑन करके Retry करें।</p>
    <button onclick="location.reload()">🔄 Internet On करके Retry करें</button>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
}

// 1. INSTALL: Pre-cache core files & start 24h timer
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await Promise.allSettled(
        CORE_ASSETS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: "no-cache" });
            if (res && res.ok) await cache.put(url, res);
          } catch (_) {}
        })
      );
      await updateOnlineTimestamp();
    }).then(() => self.skipWaiting())
  );
});

// 2. ACTIVATE: Clean old versions
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// 3. FETCH: 24-Hour Expiring Offline-First Logic
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Skip Firebase / Live APIs
  if (url.hostname.includes("firebaseio.com") || url.hostname.includes("firebasedatabase.app")) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isAllowedCdn = CACHEABLE_CDNS.some((host) => url.hostname.includes(host));
  if (!isSameOrigin && !isAllowedCdn) return;

  const isHtmlOrJson =
    req.mode === "navigate" ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith(".json");

  // Strategy A: HTML & JSON -> Network-First (resets 24h timer whenever online!)
  if (isSameOrigin && isHtmlOrJson) {
    event.respondWith(
      fetch(req)
        .then(async (netRes) => {
          if (netRes && netRes.ok) {
            const clone = netRes.clone();
            const cache = await caches.open(RUNTIME_CACHE);
            await cache.put(req, clone);
            await updateOnlineTimestamp(); // Online sync successful -> fresh 24h window!
          }
          return netRes;
        })
        .catch(async () => {
          const valid = await isOfflineAccessValid();
          if (!valid) {
            await resetExpiredCaches();
            if (req.mode === "navigate") return buildExpiredHtmlResponse();
            return new Response(JSON.stringify({ offlineExpired: true }), {
              status: 503,
              headers: { "Content-Type": "application/json" }
            });
          }

          const cached = await caches.match(req, { ignoreSearch: true });
          if (cached) return cached;
          if (req.mode === "navigate") return caches.match("./index.html");
          return new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { "Content-Type": "application/json" }
          });
        })
    );
    return;
  }

  // Strategy B: PDFs, Images, Fonts, CDNs -> Cache-First (only if 24h window is valid or online)
  event.respondWith(
    (async () => {
      const valid = await isOfflineAccessValid();
      if (valid) {
        const cached = await caches.match(req, { ignoreSearch: false });
        if (cached) return cached;
      }

      try {
        const netRes = await fetch(req);
        if (netRes && (netRes.ok || netRes.type === "opaque")) {
          const clone = netRes.clone();
          const cache = await caches.open(RUNTIME_CACHE);
          await cache.put(req, clone);
          await updateOnlineTimestamp();
        }
        return netRes;
      } catch (_) {
        if (!valid) {
          await resetExpiredCaches();
          return new Response("Offline access expired (24h limit).", { status: 503 });
        }
        return caches.match(req, { ignoreSearch: true });
      }
    })()
  );
});
