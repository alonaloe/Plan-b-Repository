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

/** IDs temporários negativos e seguros para JavaScript, inclusive entre reinícios. */
export function newTempId() {
  const n = crypto.getRandomValues(new Uint32Array(2));
  return -(1 + (n[0] & 0xfffff) * 0x100000000 + n[1]);
}

const cleanPath = (path: string) => path.split("?")[0];
const baseOf = (path: string) => cleanPath(path).replace(/\/-?\d+(\/.*)?$/, "");
const rowPath = /^\/api\/panels\/(-?\d+)\/rows$/;
const rowItem = /^\/api\/rows\/(-?\d+)$/;

function cardMatches(key: string, card: any) {
  const q = new URLSearchParams(key.split("?")[1] ?? "");
  if (q.has("space") && Number(q.get("space")) !== card.spaceId) return false;
  if (q.has("type") && !q.get("type")!.split(",").includes(card.type)) return false;
  const search = q.get("q")?.toLowerCase();
  return !search || [card.title, card.body, JSON.stringify(card.data)].some(s => String(s ?? "").toLowerCase().includes(search));
}

/** Mantém as cópias locais dos módulos coerentes enquanto a fila aguarda. */
async function patchCaches(method: string, path: string, obj: any) {
  const base = baseOf(path);
  const clean = cleanPath(path);
  const idm = clean.match(/\/(-?\d+)$/);
  const targetId = idm ? Number(idm[1]) : obj?.id;
  const keys = (await cacheKeys()).map(String);
  const panelId = rowPath.exec(clean)?.[1];
  const isRow = rowItem.test(clean);
  const isCard = base === "/api/cards";
  const detailKey = isCard && targetId ? "/api/cards/" + targetId : null;
  const oldDetail = detailKey ? await cacheGet<any>(detailKey) : undefined;

  if (method === "POST") {
    if (isCard && detailKey) await cachePut(detailKey, { ...obj, attachments: [], links: [] });
    if (base === "/api/spaces" && obj?.id) {
      await cachePut("/api/cards?space=" + obj.id, []);
      await cachePut("/api/links?space=" + obj.id, []);
    }
    if (base === "/api/panels" && !panelId && obj?.id) await cachePut("/api/panels/" + obj.id + "/rows", []);
  } else if (method === "PATCH" && detailKey && oldDetail) {
    await cachePut(detailKey, { ...oldDetail, ...obj });
  } else if (method === "DELETE" && detailKey) {
    await tx("cache", "readwrite", store => store.delete(detailKey));
  }
  for (const key of keys) {
    const keyBase = cleanPath(key);
    if (panelId ? key !== "/api/panels/" + panelId + "/rows" :
        isRow ? !rowPath.test(keyBase) : keyBase !== base) continue;
    const data = await cacheGet<any>(key);
    if (!Array.isArray(data)) continue;
    let next = data;
    if (method === "POST") {
      if (isCard && !cardMatches(key, obj)) continue;
      const space = new URLSearchParams(key.split("?")[1] ?? "").get("space");
      if (base === "/api/links" && space) {
        const cards = await cacheGet<any[]>("/api/cards?space=" + space);
        if (!cards?.some(c => c.id === obj.fromId || c.id === obj.toId)) continue;
      }
      next = [obj, ...data];
    } else if (method === "PATCH") {
      next = data.map(x => x?.id === targetId ? { ...x, ...obj } : x);
      if (isCard) {
        next = next.filter(c => c.id !== targetId || cardMatches(key, c));
        const card = oldDetail ? { ...oldDetail, ...obj } : undefined;
        if (card && cardMatches(key, card) && !next.some(c => c.id === targetId)) next = [card, ...next];
      }
    } else if (method === "DELETE") next = data.filter(x => x?.id !== targetId);
    await cachePut(key, next);
  }
  // Registros novos, mesmo que o usuário não tenha visitado a respectiva tela.
  if (method === "POST" && panelId && !keys.includes(clean)) await cachePut(clean, [obj]);
}

export async function enqueue(method: string, path: string, body?: unknown) {
  const now = new Date().toISOString();
  let result: any = { ok: true, offline: true };
  let tempId: number | undefined;
  if (method === "POST") {
    tempId = newTempId();
    const cardDefaults = baseOf(path) === "/api/cards" ? { type: "nota", dueAt: null, x: 0, y: 0, pinned: false, status: "aberta" } : {};
    const panel = rowPath.exec(cleanPath(path))?.[1];
    result = { createdAt: now, updatedAt: now, data: {}, body: "", ...cardDefaults, ...(panel ? { panelId: Number(panel) } : {}), ...(body as object), id: tempId, offline: true };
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
