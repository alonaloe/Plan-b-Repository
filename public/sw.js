/* Plan-B: cache completo e versionado, gerado pelo build.
   Somente arquivos do programa. Dados e credenciais não entram neste cache. */
const BUILD = "__PLANB_BUILD_ID__";
const FILES = /* __PLANB_FILES__ */ [];
const CACHE = "planb-shell-" + BUILD;
const FONTS = "planb-fonts-v1";
const PATHS = new Set(FILES);

async function precache() {
  if (!FILES.includes("/") || !FILES.some(p => p.startsWith("/assets/"))) throw new Error("Build offline incompleto");
  const c = await caches.open(CACHE);
  try {
    for (const path of FILES) {
      const response = await fetch(path, { cache: "reload", credentials: "same-origin" });
      const type = response.headers.get("content-type") || "";
      if (!response.ok || response.redirected || (path === "/" ? !type.includes("text/html") : type.includes("text/html"))) {
        throw new Error("Arquivo offline indisponível: " + path);
      }
      if (path === "/") {
        const html = await response.clone().text();
        if (!FILES.some(p => p.startsWith("/assets/") && html.includes(p))) throw new Error("HTML não corresponde ao build");
      }
      await c.put(path, response);
    }
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
}

// Não ativa a versão nova antes que TODOS os arquivos estejam disponíveis.
// Sem skipWaiting: uma janela aberta continua na versão anterior até fechar.
self.addEventListener("install", e => e.waitUntil(precache()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith("planb-shell-") && k !== CACHE).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    e.respondWith((async () => {
      const c = await caches.open(FONTS);
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") await c.put(req, r.clone()).catch(() => {});
      return r;
    })());
    return;
  }
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api") || url.pathname.startsWith("/.netlify")) return;

  // HTML e assets pertencem sempre à mesma versão, inclusive após reiniciar.
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      return (await c.match("/")) || fetch(req);
    })());
    return;
  }
  if (PATHS.has(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      return (await c.match(url.pathname)) || fetch(req);
    })());
  }
});
