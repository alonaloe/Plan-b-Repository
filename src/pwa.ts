/* Instalação como programa (PWA) e service worker. */
let deferred: any = null;
const listeners = new Set<() => void>();
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e;
  listeners.forEach((l) => l());
});
window.addEventListener("appinstalled", () => { deferred = null; listeners.forEach((l) => l()); });

export const onInstallChange = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };
export const canInstall = () => !!deferred;
export const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: window-controls-overlay)").matches || (navigator as any).standalone === true;
export async function install() {
  if (!deferred) return false;
  deferred.prompt();
  const r = await deferred.userChoice;
  deferred = null;
  listeners.forEach((l) => l());
  return r?.outcome === "accepted";
}

export function registerSW() {
  if (!("serviceWorker" in navigator) || import.meta.env.DEV) return Promise.resolve(false);
  return navigator.serviceWorker.register("/sw.js").then(() => true).catch(() => false);
}
