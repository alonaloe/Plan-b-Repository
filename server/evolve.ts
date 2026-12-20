import Anthropic from "@anthropic-ai/sdk";
import { desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { messages, feedback, logs, usage, lessons, memories, improvements } from "../db/schema.js";
import { MODELS, getSettings, log, setSettings } from "./util.js";

/**
 * Evolução: o Núcleo estuda as conversas, avaliações, erros e o uso do sistema
 * e transforma isso em memórias, lições e propostas de melhoria.
 */
export type EvolveResult = { resumo: string; memorias: number; licoes: number; melhorias: number };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["resumo", "memorias", "licoes", "melhorias"],
  properties: {
    resumo: { type: "string" },
    memorias: { type: "array", items: { type: "object", additionalProperties: false, required: ["texto", "categoria"], properties: { texto: { type: "string" }, categoria: { type: "string" } } } },
    licoes: { type: "array", items: { type: "string" } },
    melhorias: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["titulo", "descricao", "area", "prioridade"],
        properties: { titulo: { type: "string" }, descricao: { type: "string" }, area: { type: "string" }, prioridade: { type: "string", enum: ["alta", "media", "baixa"] } },
      },
    },
  },
};

export async function evolve(opts: { fast?: boolean; signal?: AbortSignal } = {}): Promise<EvolveResult> {
  const since = new Date(Date.now() - 14 * 86400000);
  const sinceDay = since.toISOString().slice(0, 10);
  const [msgs, fb, errs, use, les, mem, imp] = await Promise.all([
    db.select({ id: messages.id, role: messages.role, content: messages.content, actions: messages.actions, at: messages.createdAt })
      .from(messages).where(gte(messages.createdAt, since)).orderBy(desc(messages.id)).limit(160),
    db.select({ rating: feedback.rating, comment: feedback.comment, messageId: feedback.messageId }).from(feedback).where(gte(feedback.createdAt, since)).limit(60),
    db.select({ source: logs.source, message: logs.message }).from(logs).where(eq(logs.level, "erro")).orderBy(desc(logs.id)).limit(30),
    db.select({ key: usage.key, total: sql<number>`sum(${usage.count})::int` }).from(usage).where(gte(usage.day, sinceDay)).groupBy(usage.key).orderBy(sql`2 desc`).limit(40),
    db.select({ text: lessons.text }).from(lessons).where(eq(lessons.active, true)),
    db.select({ text: memories.text }).from(memories),
    db.select({ title: improvements.title, status: improvements.status }).from(improvements),
  ]);
  if (!msgs.length && !errs.length && !use.length) {
    return { resumo: "Ainda não há uso suficiente para analisar.", memorias: 0, licoes: 0, melhorias: 0 };
  }
  const convo = msgs.reverse().map((m) => `#${m.id} ${m.role === "user" ? "José" : "Núcleo"}: ${m.content.slice(0, 600)}${m.actions.length ? ` [ações: ${m.actions.map((a) => a.summary).join("; ")}]` : ""}`).join("\n");
  const prompt = `Você é o módulo de evolução do Plan-B, o sistema pessoal do José. Analise os dados abaixo dos últimos 14 dias e proponha como o sistema e a assistente (o Núcleo) devem melhorar.

Retorne:
- resumo: 2 a 4 frases em português sobre o que você percebeu (padrões de uso, dificuldades, o que ele mais faz).
- memorias: fatos duradouros sobre o José que ainda NÃO estão na memória (objetivos, pessoas, preferências). No máximo 6. Não repita o que já existe.
- licoes: regras de comportamento para o Núcleo responder melhor (baseadas em correções, avaliações negativas, pedidos repetidos, erros). No máximo 5. Não repita lições existentes.
- melhorias: ideias concretas para o próprio Plan-B (novos painéis, apps, atalhos, automações, correções de erros), com prioridade. No máximo 5. Não repita melhorias existentes.
Se não houver nada novo numa lista, devolva a lista vazia.

CONVERSAS:
${convo || "(nenhuma)"}

AVALIAÇÕES (1 = boa, -1 = ruim):
${fb.map((f) => `msg #${f.messageId}: ${f.rating}${f.comment ? ` — "${f.comment}"` : ""}`).join("\n") || "(nenhuma)"}

ERROS DO SISTEMA:
${errs.map((e) => `${e.source}: ${e.message}`).join("\n") || "(nenhum)"}

USO (módulos e ferramentas):
${use.map((u) => `${u.key}: ${u.total}`).join("\n") || "(sem dados)"}

JÁ EXISTE — memórias:
${mem.map((m) => `- ${m.text}`).join("\n") || "(nenhuma)"}
JÁ EXISTE — lições:
${les.map((l) => `- ${l.text}`).join("\n") || "(nenhuma)"}
JÁ EXISTE — melhorias:
${imp.map((i) => `- ${i.title} (${i.status})`).join("\n") || "(nenhuma)"}`;

  const model = opts.fast ? MODELS.equilibrado : MODELS.maximo;
  const anthropic = new Anthropic();
  const res = await anthropic.messages.create(
    {
      model: model.id,
      max_tokens: 8000,
      output_config: { effort: opts.fast ? "low" : "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: prompt }],
    } as any,
    { signal: opts.signal },
  ) as Anthropic.Message;
  const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
  const out = JSON.parse(text) as { resumo: string; memorias: Array<{ texto: string; categoria: string }>; licoes: string[]; melhorias: Array<{ titulo: string; descricao: string; area: string; prioridade: string }> };

  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const memSet = new Set(mem.map((m) => norm(m.text)));
  const lesSet = new Set(les.map((l) => norm(l.text)));
  const impSet = new Set(imp.map((i) => norm(i.title)));
  const newMem = out.memorias.filter((m) => m.texto && !memSet.has(norm(m.texto))).slice(0, 6);
  const newLes = out.licoes.filter((l) => l && !lesSet.has(norm(l))).slice(0, 5);
  const newImp = out.melhorias.filter((i) => i.titulo && !impSet.has(norm(i.titulo))).slice(0, 5);
  if (newMem.length) await db.insert(memories).values(newMem.map((m) => ({ text: m.texto, category: m.categoria || "Geral" })));
  if (newLes.length) await db.insert(lessons).values(newLes.map((text) => ({ text, source: "evolução" })));
  if (newImp.length) await db.insert(improvements).values(newImp.map((i) => ({ title: i.titulo, description: i.descricao, area: i.area || "geral", priority: ["alta", "media", "baixa"].includes(i.prioridade) ? i.prioridade : "media", source: "evolução" })));

  const result = { resumo: out.resumo, memorias: newMem.length, licoes: newLes.length, melhorias: newImp.length };
  await setSettings({ lastEvolution: { at: new Date().toISOString(), summary: out.resumo, counts: result } });
  await log("info", "evolução", `Evolução: ${newMem.length} memórias, ${newLes.length} lições, ${newImp.length} melhorias`, out.resumo);
  return result;
}

/** Só vale rodar a evolução automática quando houve conversa nova desde a última. */
export async function shouldAutoEvolve() {
  const cfg = await getSettings();
  if (!cfg.autoEvolve) return false;
  const last = cfg.lastEvolution?.at ? new Date(cfg.lastEvolution.at) : new Date(0);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(messages).where(gte(messages.createdAt, last));
  return n >= 4;
}
