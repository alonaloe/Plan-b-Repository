/* Instalação multiplataforma e service worker. */
import { createInstallController } from "./device-install.mjs";
export const deviceInstall = createInstallController(window,{native:!!document.querySelector('meta[name="planb-desktop"]')});

export function registerSW() {
  if (document.querySelector('meta[name="planb-desktop"]') || !("serviceWorker" in navigator) || import.meta.env.DEV) return Promise.resolve(false);
  return navigator.serviceWorker.register("/sw.js").then(async () => {
    // Registrar não significa que a instalação terminou. Nunca anunciar o cache
    // como pronto antes de existir um worker ativo.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        navigator.serviceWorker.ready.then(() => true),
        new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 15000); }),
      ]);
    } finally { clearTimeout(timer); }
  }).catch(() => false);
}
