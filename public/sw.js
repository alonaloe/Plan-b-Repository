/* Plan-B service worker v3: guarda o programa inteiro para abrir sem internet.
   Dados: o próprio app guarda uma cópia local (IndexedDB) e sincroniza depois. */
const CACHE = "planb-shell-v3";
const FONTS = "planb-fonts-v1";

async function precache() {
  const c = await caches.open(CACHE);
  const res = await fetch("/", { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) return;
  const html = await res.clone().text();
  await c.put("/", res);
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await Promise.all(["/icon.svg", "/icon-192.png", "/icon-512.png", "/manifest.webmanifest", ...assets].map((u) => c.add(u).catch(() => {})));
}

self.addEventListener("install", (e) => {
  e.waitUntil(precache().catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONTS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // fontes do Google: guarda na primeira vez
  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    e.respondWith(caches.open(FONTS).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      try { const r = await fetch(req); if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; } catch { return hit || Response.error(); }
    }));
    return;
  }
  if (url.origin !== location.origin || url.pathname.startsWith("/api") || url.pathname.startsWith("/.netlify")) return;

  // páginas: rede primeiro (versão nova), cópia guardada sem internet
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        const type = r.headers.get("content-type") || "";
        if (r.ok && type.includes("text/html")) {
          const copy = r.clone();
          caches.open(CACHE).then(async (c) => {
            await c.put("/", copy.clone());
            // guarda também os arquivos da versão nova
            const html = await copy.text();
            for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) if (!(await c.match(m[1]))) c.add(m[1]).catch(() => {});
          });
        }
        return r;
      } catch {
        return (await caches.match("/")) || Response.error();
      }
    })());
    return;
  }
  // arquivos do programa (nomes com hash) e ícones: cache primeiro
  if (url.pathname.startsWith("/assets/") || /\.(png|svg|webmanifest)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return r;
    })));
  }
});
