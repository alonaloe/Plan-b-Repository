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
    t.oncomplete = () => resolve(req.result);
    t.onabort = () => reject(t.error ?? new Error("Operação local cancelada"));
    t.onerror = () => reject(t.error ?? req.error);
  }));
}

export const cacheGet = <T,>(key: string) => tx<{ data: T; at: number } | undefined>("cache", "readonly", (s) => s.get(key)).then((r) => r?.data).catch(() => undefined);
export const cachePut = (key: string, data: unknown) => tx("cache", "readwrite", (s) => s.put({ data, at: Date.now() }, key)).catch(() => {});
export const outboxSize = () => tx<number>("outbox", "readonly", (s) => s.count());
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
  // Só referências relacionais de nível superior; não alterar valores
  // financeiros, notas ou campos definidos pelo usuário dentro de data.
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  const fields = new Set(["id", "spaceId", "cardId", "fromId", "toId", "panelId", "appId"]);
  return Object.fromEntries(Object.entries(v).map(([k, x]) =>
    [k, fields.has(k) && typeof x === "number" && map.has(x) ? map.get(x) : x]));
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
      if (/\/-\d+(\/|$|\?)/.test(path)) break; // mantém o item para recuperação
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
      // 401/403, erros de validação e páginas de login nunca confirmam uma gravação.
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) break;
      const j = await res.json().catch(() => null);
      if (!j || typeof j !== "object") break;
      if (it.tempId) {
        if (!Number.isSafeInteger(j?.id) || j.id <= 0) break;
        map.set(it.tempId, j.id);
      }
      // Persiste a substituição dos IDs na fila ANTES de remover a criação.
      // Assim, uma queda de rede entre criar e editar não perde a referência.
      const d = await idb();
      await new Promise<void>((resolve, reject) => {
        const t = d.transaction("outbox", "readwrite");
        const s = t.objectStore("outbox");
        const cursor = s.openCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          const pending = c.value as OutItem;
          if (pending.id === it.id) c.delete();
          else if (it.tempId) {
            const nextPath = pending.path.replace(/\/(-\d+)(?=\/|$|\?)/g, (m, n) => map.has(Number(n)) ? "/" + map.get(Number(n)) : m);
            c.update({ ...pending, path: nextPath, body: remap(pending.body, map) });
          }
          c.continue();
        };
        t.oncomplete = () => resolve();
        t.onabort = () => reject(t.error ?? new Error("Fila local não confirmada"));
        t.onerror = () => reject(t.error);
      });
      sent++;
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
  if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return 0;
  // Não apaga novas mensagens adicionadas enquanto o envio estava em andamento.
  const remaining = offlineChat.all().slice(items.length);
  localStorage.setItem(CHAT_KEY, JSON.stringify(remaining));
  return items.length;
}
