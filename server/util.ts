import { db } from "../db/index.js";
import { logs, spaces, panels, settings, usage } from "../db/schema.js";
import { count, sql } from "drizzle-orm";

export const VERSION = "2.1.0";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "JSON inválido");
  }
}

/** Mantém só os campos permitidos e converte datas. */
export function pick(input: Record<string, unknown>, allowed: string[], dates: string[] = []) {
  const out: Record<string, unknown> = {};
  for (const k of allowed) {
    if (!(k in input)) continue;
    const v = input[k];
    if (dates.includes(k)) {
      out[k] = v ? new Date(String(v)) : null;
      if (out[k] instanceof Date && isNaN((out[k] as Date).getTime())) out[k] = null;
    } else out[k] = v;
  }
  return out;
}

export async function log(level: "info" | "erro" | "aviso", source: string, message: string, detail = "") {
  try {
    await db.insert(logs).values({ level, source, message: message.slice(0, 500), detail: detail.slice(0, 8000) });
  } catch {
    /* o diário nunca derruba a requisição */
  }
}

/** Garante a estrutura inicial: mapa pessoal e painéis padrão. */
export async function ensureSeed() {
  const [{ n }] = await db.select({ n: count() }).from(spaces);
  if (n > 0) return;
  await db.insert(spaces).values([
    { name: "Pessoal", kind: "pessoal", color: "#e0a458", description: "Sua vida, seus planos, suas ideias." },
    { name: "Trabalho", kind: "empresa", color: "#6fb3a8", description: "Empresa onde você trabalha: pessoas, cargos e tarefas." },
    { name: "Comunidades", kind: "comunidade", color: "#c98bb9", description: "Redes de contatos por comunidade e segmento." },
  ]);
  const [{ p }] = await db.select({ p: count() }).from(panels);
  if (p === 0) {
    await db.insert(panels).values([
      {
        name: "Espiritualidade",
        icon: "sparkles",
        description: "Práticas, leituras, reflexões e compromissos espirituais.",
        fields: [
          { key: "titulo", label: "Título", type: "text" },
          { key: "pratica", label: "Prática / Leitura", type: "text" },
          { key: "data", label: "Data", type: "date" },
          { key: "reflexao", label: "Reflexão", type: "longtext" },
        ],
      },
      {
        name: "Veículos e RMV",
        icon: "car",
        description: "Veículos, registros, manutenções, vencimentos e documentos.",
        fields: [
          { key: "veiculo", label: "Veículo", type: "text" },
          { key: "placa", label: "Placa", type: "text" },
          { key: "servico", label: "Serviço / Documento", type: "text" },
          { key: "vencimento", label: "Vencimento", type: "date" },
          { key: "valor", label: "Valor", type: "money" },
        ],
      },
    ]);
  }
  await log("info", "sistema", "Plan-B inicializado pela primeira vez");
}

/* ---------- Configurações ---------- */
export const DEFAULT_SETTINGS = {
  userName: "José",
  assistantName: "Núcleo",
  accent: "#e0a458",
  style: "equilibrado" as "curto" | "equilibrado" | "detalhado",
  voiceRate: 1.04,
  hiddenModules: [] as string[],
  model: "maximo" as "maximo" | "equilibrado" | "rapido",
  webSearch: true,
  autoEvolve: true,
};
export type Settings = typeof DEFAULT_SETTINGS & { lastEvolution?: { at: string; summary: string; counts?: Record<string, number> } };
export const SETTING_KEYS = [...Object.keys(DEFAULT_SETTINGS), "lastEvolution"];

export async function getSettings(): Promise<Settings> {
  const rows = await db.select().from(settings);
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = r.value;
  return out as Settings;
}

/** Valida e grava configurações. Lança erro com mensagem clara quando o valor não serve. */
export async function setSettings(patch: Record<string, unknown>) {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!SETTING_KEYS.includes(k)) throw new HttpError(400, `Configuração desconhecida: ${k}`);
    switch (k) {
      case "accent":
        if (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v)) throw new HttpError(400, "accent precisa ser uma cor hexadecimal, ex.: #e0a458");
        break;
      case "style":
        if (!["curto", "equilibrado", "detalhado"].includes(String(v))) throw new HttpError(400, "style: curto, equilibrado ou detalhado");
        break;
      case "model":
        if (!["maximo", "equilibrado", "rapido"].includes(String(v))) throw new HttpError(400, "model: maximo, equilibrado ou rapido");
        break;
      case "voiceRate":
        if (typeof v !== "number" || v < 0.6 || v > 1.6) throw new HttpError(400, "voiceRate entre 0.6 e 1.6");
        break;
      case "hiddenModules":
        if (!Array.isArray(v)) throw new HttpError(400, "hiddenModules precisa ser uma lista");
        break;
      case "webSearch":
      case "autoEvolve":
        if (typeof v !== "boolean") throw new HttpError(400, `${k} precisa ser verdadeiro ou falso`);
        break;
      case "userName":
      case "assistantName":
        if (typeof v !== "string" || !v.trim() || v.length > 40) throw new HttpError(400, `${k} precisa ser um nome curto`);
        break;
    }
    clean[k] = v;
  }
  for (const [key, value] of Object.entries(clean)) {
    await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  }
  return getSettings();
}

/* ---------- Uso (para o Núcleo aprender o que importa) ---------- */
export async function bumpUsage(key: string, n = 1) {
  try {
    const day = new Date().toISOString().slice(0, 10);
    await db.insert(usage).values({ day, key: key.slice(0, 80), count: n })
      .onConflictDoUpdate({ target: [usage.day, usage.key], set: { count: sql`${usage.count} + ${n}` } });
  } catch {
    /* métricas nunca derrubam a requisição */
  }
}

/* ---------- Modelos ---------- */
export const MODELS = {
  maximo: { id: "claude-opus-5-5", effort: "high", label: "Opus 5.5" },
  equilibrado: { id: "claude-sonnet-5-5", effort: "medium", label: "Sonnet 5.5" },
  rapido: { id: "claude-haiku-5-5", effort: "low", label: "Haiku 5.5" },
} as const;
export type ModelKey = keyof typeof MODELS;
export const FALLBACK_MODEL = "claude-opus-4-8";
