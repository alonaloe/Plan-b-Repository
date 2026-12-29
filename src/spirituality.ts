import type { Card } from "./api";
export const SPIRITUAL_MARKER = "pb-spirituality-v1";
export const SPIRITUAL_TOPICS = ["Bhagavad Gītā", "Dharma", "Brihaspati", "Meditação", "Gratidão", "Reflexões", "Outras tradições"] as const;
export type SpiritualTopic = typeof SPIRITUAL_TOPICS[number];
export type SpiritualDraft = { title: string; body: string; topic: SpiritualTopic; reference: string; spaceId: number };
export function isSpiritualCard(card: Pick<Card,"type"|"data">): boolean {
  return card.type === "nota" && card.data?.spirituality === SPIRITUAL_MARKER;
}
export function prepareSpiritualCard(d: SpiritualDraft, previous: Record<string,string> = {}) {
  const title = d.title.trim(), body = d.body.trim(), reference = d.reference.trim();
  if (!title || title.length > 180 || !body || body.length > 20000 || reference.length > 500 ||
      !SPIRITUAL_TOPICS.includes(d.topic) || !Number.isSafeInteger(d.spaceId) || d.spaceId <= 0) {
    throw new Error("Confira título, texto, tema, referência e mapa.");
  }
  return { type: "nota" as const, title, body, spaceId: d.spaceId,
    data: { ...previous, spirituality: SPIRITUAL_MARKER, spiritualTopic: d.topic, spiritualReference: reference } };
}
const normalize = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR");
export function spiritualEntries(cards: readonly Card[], topic: string, query: string) {
  const q = normalize(query.trim());
  return cards.filter(c => isSpiritualCard(c) && (!topic || c.data.spiritualTopic === topic) &&
    (!q || normalize([c.title,c.body,c.data.spiritualReference,c.data.spiritualTopic].join(" ")).includes(q)))
    .sort((a,b) => (b.createdAt || "").localeCompare(a.createdAt || "") || b.id-a.id);
}
