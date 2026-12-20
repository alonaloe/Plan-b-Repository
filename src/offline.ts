/* Plan-B offline: cache local (IndexedDB) das leituras e fila das alterações feitas sem internet. */

type OutItem = { id?: number; method: string; path: string; body?: unknown; tempId?: number; at: number };

let dbp: Promise<IDBDatabase> | null = null;
function idb(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open("planb", 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("cache")) d.createObjectStore("cache");
        if (!d.objectStoreNames.contains("outbox")) d.createObjectStore("outbox", { keyPath: "id", autoIncrement: true });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbp;
}
function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return idb().then((d) => new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export const cacheGet = <T,>(key: string) => tx<{ data: T; at: number } | undefined>("cache", "readonly", (s) => s.get(key)).then((r) => r?.data).catch(() => undefined);
export const cachePut = (key: string, data: unknown) => tx("cache", "readwrite", (s) => s.put({ data, at: Date.now() }, key)).catch(() => {});
const cacheKeys = () => tx<IDBValidKey[]>("cache", "readonly", (s) => s.getAllKeys()).catch(() => [] as IDBValidKey[]);

/* ---------- Fila de alterações ---------- */
const listeners = new Set<(n: number) => void>();
let pendingCount = 0;
export const onOutbox = (fn: (n: number) => void) => { listeners.add(fn); fn(pendingCount); return () => { listeners.delete(fn); }; };
async function refreshCount() {
  pendingCount = await tx<number>("outbox", "readonly", (s) => s.count()).catch(() => 0);
  listeners.forEach((l) => l(pendingCount));
}
refreshCount();

let tempSeq = 0;
export const newTempId = () => -(Date.now() % 1e9) - ++tempSeq;

/** Base da coleção: "/api/cards/12" → "/api/cards". */
const baseOf = (path: string) => path.split("?")[0].replace(/\/-?\d+(\/.*)?$/, "");

/** Aplica a alteração nas listas guardadas, para a tela já mostrar o resultado sem internet. */
async function patchCaches(method: string, path: string, obj: any) {
  const base = baseOf(path);
  const idm = path.split("?")[0].match(/\/(-?\d+)$/);
  const targetId = idm ? Number(idm[1]) : obj?.id;
  for (const k of await cacheKeys()) {
    const key = String(k);
    if (key.split("?")[0] !== base) continue;
    const data = await cacheGet<any>(key);
    if (!Array.isArray(data)) continue;
    const q = new URLSearchParams(key.split("?")[1] ?? "");
    let next = data;
    if (method === "POST") {
      if (q.get("space") && obj?.spaceId && Number(q.get("space")) !== Number(obj.spaceId)) continue;
      next = [obj, ...data];
    } else if (method === "PATCH") next = data.map((x) => (x?.id === targetId ? { ...x, ...obj } : x));
    else if (method === "DELETE") next = data.filter((x) => x?.id !== targetId);
    await cachePut(key, next);
  }
}

export async function enqueue(method: string, path: string, body?: unknown) {
  const now = new Date().toISOString();
  let result: any = { ok: true, offline: true };
  let tempId: number | undefined;
  if (method === "POST") {
    tempId = newTempId();
    result = { createdAt: now, updatedAt: now, data: {}, body: "", status: "aberta", ...(body as object), id: tempId, offline: true };
  } else if (method === "PATCH") result = { ...(body as object), offline: true };
  await tx("outbox", "readwrite", (s) => s.add({ method, path, body, tempId, at: Date.now() } satisfies OutItem));
  await patchCaches(method, path, method === "PATCH" ? body : result);
  await refreshCount();
  return result;
}

function remap(v: any, map: Map<number, number>): any {
  if (typeof v === "number" && v < 0 && map.has(v)) return map.get(v);
  if (Array.isArray(v)) return v.map((x) => remap(x, map));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x, map)]));
  return v;
}

let syncing: Promise<number> | null = null;
/** Envia a fila para a nuvem, na ordem em que as alterações foram feitas. */
export function syncOutbox(): Promise<number> {
  if (syncing) return syncing;
  syncing = (async () => {
    const items = await tx<OutItem[]>("outbox", "readonly", (s) => s.getAll()).catch(() => [] as OutItem[]);
    const map = new Map<number, number>();
    let sent = 0;
    for (const it of items) {
      const path = it.path.replace(/\/(-\d+)(?=\/|$|\?)/g, (m, n) => (map.has(Number(n)) ? `/${map.get(Number(n))}` : m));
      if (/\/-\d+(\/|$|\?)/.test(path)) { await tx("outbox", "readwrite", (s) => s.delete(it.id!)); continue; } // item que nunca chegou a existir
      let res: Response;
      try {
        res = await fetch(path, {
          method: it.method, credentials: "same-origin",
          headers: it.body !== undefined ? { "content-type": "application/json" } : undefined,
          body: it.body !== undefined ? JSON.stringify(remap(it.body, map)) : undefined,
        });
      } catch {
        break; // a internet caiu de novo: tenta depois
      }
      if (res.ok && it.tempId) {
        const j = await res.json().catch(() => null);
        if (j?.id) map.set(it.tempId, j.id);
      }
      // 4xx: o servidor recusou (ex.: item apagado) — descarta para não travar a fila
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        await tx("outbox", "readwrite", (s) => s.delete(it.id!));
        sent++;
      } else break;
    }
    await refreshCount();
    return sent;
  })().finally(() => { syncing = null; });
  return syncing;
}

/* ---------- Conversas do Núcleo feitas offline ---------- */
const CHAT_KEY = "pb.chat.offline";
export type OfflineMsg = { role: "user" | "assistant"; content: string; createdAt: string; actions?: Array<{ tool: string; summary: string }> };
export const offlineChat = {
  all: (): OfflineMsg[] => { try { return JSON.parse(localStorage.getItem(CHAT_KEY) ?? "[]"); } catch { return []; } },
  add: (m: OfflineMsg) => localStorage.setItem(CHAT_KEY, JSON.stringify([...offlineChat.all(), m].slice(-200))),
  clear: () => localStorage.removeItem(CHAT_KEY),
};
export async function syncOfflineChat() {
  const items = offlineChat.all();
  if (!items.length) return 0;
  const r = await fetch("/api/messages", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }) });
  if (r.ok) offlineChat.clear();
  return r.ok ? items.length : 0;
}
