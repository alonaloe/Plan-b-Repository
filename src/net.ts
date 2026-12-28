import { useSyncExternalStore } from "react";

/* Estado da conexão: o navegador diz se há rede; o ping confirma se a nuvem do Plan-B responde. */
export const isDesktop = typeof document !== "undefined" && document.querySelector('meta[name="planb-desktop"][content="local"]') !== null;
export const isAndroid = typeof document !== "undefined" && document.querySelector('meta[name="planb-android"]') !== null;
export type NetState = { online: boolean; reason: "" | "sem-internet" | "servidor" | "login" | "local"; checkedAt: number };

let state: NetState = { online: !isDesktop && navigator.onLine, reason: isDesktop ? "local" : navigator.onLine ? "" : "sem-internet", checkedAt: 0 };
const subs = new Set<() => void>();
function set(next: Partial<NetState>) {
  const merged = { ...state, ...next, checkedAt: Date.now() };
  if (merged.online !== state.online || merged.reason !== state.reason) {
    state = merged;
    subs.forEach((s) => s());
  } else state = merged;
}

export const isOnline = () => state.online;
export const markOffline = (reason: NetState["reason"] = "sem-internet") => set({ online: false, reason: isDesktop ? "local" : reason });
export const markOnline = () => { if (!isDesktop) set({ online: true, reason: "" }); };

let inflight: Promise<boolean> | null = null;
export function ping(): Promise<boolean> {
  if (isDesktop) return Promise.resolve(false);
  if (inflight) return inflight;
  inflight = (async () => {
    if (!navigator.onLine) { markOffline("sem-internet"); return false; }
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const r = await fetch("/api/ping", { cache: "no-store", credentials: "same-origin", signal: ctrl.signal });
      clearTimeout(t);
      const type = r.headers.get("content-type") ?? "";
      if (!type.includes("json")) { markOffline("login"); return false; }
      if (!r.ok) { markOffline(r.status === 401 || r.status === 403 ? "login" : "servidor"); return false; }
      markOnline();
      return true;
    } catch {
      markOffline("sem-internet");
      return false;
    }
  })().finally(() => { inflight = null; });
  return inflight;
}

window.addEventListener("online", () => { ping(); });
window.addEventListener("offline", () => markOffline("sem-internet"));
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") ping(); });
setInterval(() => { if (document.visibilityState === "visible") ping(); }, 30_000);

export const onNet = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
export function useNet() {
  return useSyncExternalStore(onNet, () => state);
}
