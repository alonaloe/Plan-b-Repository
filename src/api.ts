export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

import { cacheGet, cachePut, enqueue } from "./offline";
import { isAndroid, isDesktop, isOnline, markOffline, markOnline } from "./net";

/** Erro de rede (sem internet / nuvem fora do ar), diferente de um erro devolvido pelo servidor. */
export class OfflineError extends Error {}

/** Rotas que podem esperar na fila quando não há internet. */
const QUEUEABLE = /^\/api\/(cards|links|spaces|transactions|work|songs|memories|chords|panels|rows|calls|improvements|lessons|apps\/\d+\/state)(\/|$|\?)/;

type AndroidBridge = {request(method:string,path:string,body:string):string; openBrowser():void; openCapture():void};
export function androidBridge(): AndroidBridge | undefined {
  return isAndroid ? (window as unknown as {PlanBLocal?:AndroidBridge}).PlanBLocal : undefined;
}
async function raw<T>(method: string, path: string, data?: unknown): Promise<T> {
  if (isAndroid) {
    const bridge=androidBridge();
    if(!bridge)throw new ApiError(503,"Motor local do Android indisponível");
    if(data instanceof Blob)throw new ApiError(501,"Anexos ainda não estão disponíveis no Android");
    const reply=JSON.parse(bridge.request(method,path,data===undefined?"":JSON.stringify(data)));
    if(reply.status<200||reply.status>=300)throw new ApiError(reply.status,reply.data?.error??"Operação indisponível");
    return reply.data as T;
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: data !== undefined && !(data instanceof Blob) ? { "content-type": "application/json" } : undefined,
      body: data === undefined ? undefined : data instanceof Blob ? data : JSON.stringify(data),
    });
  } catch {
    markOffline("sem-internet");
    throw new OfflineError(isDesktop ? "Servidor local indisponível. Abra o Plan-B.cmd." : "Sem conexão com a nuvem");
  }
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // resposta que não é JSON: geralmente a tela de login do Netlify (sessão expirada)
    if (!res.ok || /<html/i.test(text)) { markOffline("login"); throw new OfflineError("Sessão expirada: entre novamente na sua conta Netlify"); }
  }
  if (!res.ok) throw new ApiError(res.status, parsed?.error ?? `Erro ${res.status}`);
  markOnline();
  return parsed as T;
}

async function request<T>(method: string, path: string, data?: unknown): Promise<T> {
  if (isDesktop) {
    return raw<T>(method, path, data);
  }
  if (method === "GET") {
    if (!isOnline()) {
      const saved = await cacheGet<T>(path);
      if (saved !== undefined) return saved;
      throw new OfflineError("Esta leitura ainda não está guardada neste aparelho. Prepare a cópia com internet.");
    }
    try {
      const r = await raw<T>("GET", path);
      await cachePut(path, r);
      return r;
    } catch (e) {
      if (e instanceof OfflineError) {
        const c = await cacheGet<T>(path);
        if (c !== undefined) return c;
      }
      throw e;
    }
  }
  const canQueue = QUEUEABLE.test(path);
  if (!isOnline() && canQueue) return (await enqueue(method, path, data)) as T;
  try {
    return await raw<T>(method, path, data);
  } catch (e) {
    if (e instanceof OfflineError && canQueue) return (await enqueue(method, path, data)) as T;
    throw e;
  }
}

export const api = {
  get: <T,>(p: string) => request<T>("GET", p),
  post: <T,>(p: string, d?: unknown) => request<T>("POST", p, d ?? {}),
  patch: <T,>(p: string, d: unknown) => request<T>("PATCH", p, d),
  put: <T,>(p: string, d: unknown) => request<T>("PUT", p, d),
  del: <T,>(p: string) => request<T>("DELETE", p),
  upload: async (cardId: number, file: File) => {
    if(isAndroid)throw new ApiError(501,"Anexos ainda não estão disponíveis no Android");
    const res = await fetch(`/api/files?card=${cardId}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": file.type || "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
      body: file,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, j.error ?? `Erro ${res.status}`);
    return j as Attachment;
  },
};

/** Envia erros da interface para os Diagnósticos. */
let lastReport = 0;
export function reportError(source: string, err: unknown) {
  const now = Date.now();
  if (now - lastReport < 1500) return;
  lastReport = now;
  const e = err as Error;
  if(isAndroid){void api.post("/api/logs",{level:"erro",source,message:e?.message??String(err),detail:""}).catch(()=>{});return;}
  fetch("/api/logs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ level: "erro", source, message: e?.message ?? String(err), detail: `${e?.stack ?? ""}\n${navigator.userAgent}` }),
  }).catch(() => {});
}

/* ---------- Tipos ---------- */
export type Space = { id: number; name: string; kind: string; color: string; description: string; cardCount?: number };
export type CardType = "nota" | "contato" | "tarefa" | "evento" | "documento" | "ideia";
export type Card = {
  id: number; spaceId: number; type: CardType; title: string; body: string;
  data: Record<string, string>; status: string; dueAt: string | null; x: number; y: number;
  pinned: boolean; createdAt: string; updatedAt: string;
};
export type Attachment = { id: number; cardId: number; name: string; mime: string; size: number; createdAt: string };
export type Link = { id: number; fromId: number; toId: number; label: string };
export type CardDetail = Card & {
  attachments: Attachment[];
  links: Array<Link & { other?: { id: number; title: string; type: CardType; spaceId: number } }>;
};
export type Tx = { id: number; kind: "entrada" | "saida"; amountCents: number; description: string; category: string; status: "pago" | "pendente"; date: string };
export type WorkLog = { id: number; date: string; hours: number; rateCents: number; client: string; note: string; paid: boolean };
export type Song = { id: number; title: string; artist: string; key: string; capo: number; content: string; notes: string; updatedAt: string };
export type Call = { id: number; cardId: number | null; number: string; name: string; notes: string; createdAt: string };
export type Memory = { id: number; text: string; category: string; createdAt: string };
export type PanelField = { key: string; label: string; type: string };
export type Panel = { id: number; name: string; icon: string; description: string; fields: PanelField[]; rowCount?: number };
export type PanelRow = { id: number; panelId: number; data: Record<string, string>; createdAt: string };
import type { MemorySource } from "./androidMemory";
export type Message = { id: number; role: "user" | "assistant"; content: string; actions: Array<{ tool: string; summary: string }>; meta?: { model?: string; modelConnector?: boolean; cloud?: boolean; cloudUsage?: {inputTokens:number|null;outputTokens:number|null}; steps?: number; rating?: number; offline?: boolean; undoToken?: string; undoDone?: boolean; memorySources?: MemorySource[]; files?: Array<{ name: string; mime: string }> }; createdAt: string };
export type Lesson = { id: number; text: string; source: string; active: boolean; createdAt: string };
export type Improvement = { id: number; title: string; description: string; area: string; priority: string; status: string; source: string; createdAt: string };
export type AppItem = { id: number; name: string; description: string; icon: string; updatedAt: string; versions: number };
export type AppDetail = { id: number; name: string; description: string; icon: string; html: string; state: Record<string, unknown>; versions: Array<{ at: string; note: string }>; updatedAt: string };
export type Settings = {
  userName: string; assistantName: string; accent: string; style: "curto" | "equilibrado" | "detalhado"; voiceRate: number;
  hiddenModules: string[]; model: "maximo" | "equilibrado" | "rapido"; webSearch: boolean; autoEvolve: boolean;
  lastEvolution?: { at: string; summary: string; counts?: Record<string, number> };
};
import type { ToolEvent } from "./nucleoEvents";
export type JobView = {
  id: string; kind: "chat" | "evolve"; status: "queued" | "running" | "paused" | "done" | "error";
  events?: ToolEvent[];
  steps: Array<{ label: string; at: number }>; partial: string; thinking: string; model?: string;
  result?: any; error?: string; updatedAt: number;
};
export type LogEntry = { id: number; level: string; source: string; message: string; detail: string; createdAt: string };
export type Status = { ok: boolean; version: string; dbMs: number; cards: number; spaces: number; memories: number; errors: number };
export type Overview = {
  tasks: Card[]; recent: Card[]; pendingTx: Tx[]; spaces: Space[];
  balanceCents: number; incomeCents: number; expenseCents: number;
  workHours: number; workOwedCents: number; overdue: number; today: number;
};

