// Protocol shared by the server and the UI. Events describe completed tools,
// never instructions to run a tool again or arbitrary URLs/code.
import type { Nav, ModuleId } from "./store";

const modules: readonly ModuleId[] = ["central","nucleo","mapas","geografia","veiculos","mamon","contatos","obrigacoes","financas","trabalho","musica","paineis","apps","sistema"];
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const positiveId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

export type ToolEvent = {
  seq: number; tool: string; status: "confirmed" | "failed" | "blocked"; summary: string;
  refresh: boolean; settingsChanged: boolean; navigate?: Nav;
};

export function validatedNav(v: unknown): Nav | undefined {
  if (!object(v) || !modules.includes(v.module as ModuleId)) return;
  const n: Nav = { module: v.module as ModuleId };
  for (const key of ["spaceId", "panelId", "cardId", "appId"] as const) {
    if (v[key] !== undefined && !positiveId(v[key])) return;
    if (positiveId(v[key])) n[key] = v[key];
  }
  return n;
}

export function createToolEvent(seq: number, tool: string, label: string, actions: {summary: string}[], ok: boolean, explicit: unknown, result: unknown, input: unknown): ToolEvent {
  const event: ToolEvent = {seq, tool, status: ok ? "confirmed" : "failed", summary: ok ? actions.map(a=>a.summary).join("; ").slice(0,500) || label + " — concluído" : label + " — falhou", refresh: ok && actions.length > 0 && tool !== "abrir", settingsChanged: ok && tool === "alterar_configuracao"};
  if (!ok) return event;
  const id = object(result) && positiveId(result.id) ? result.id : undefined;
  const type = object(input) ? input.tipo : undefined;
  let nav = validatedNav(explicit);
  // Only infer destinations for successful, recorded mutations; no external URL,
  // side effects, tool calls or IDs supplied solely by model-generated text.
  if (!nav && actions.length) {
    if (tool === "registrar_transacao") nav = {module:"financas"};
    if (tool === "registrar_horas") nav = {module:"trabalho"};
    if (tool === "criar_mapa" && id) nav = {module:"mapas",spaceId:id};
    if (tool === "criar_cartao" && id) {
      if (type === "tarefa" || type === "evento") nav = {module:"obrigacoes"};
      else if (type === "contato") nav = {module:"contatos"};
      // A map's exact parent ID is not returned; don't invent a destination.
    }
  }
  if (nav) event.navigate = nav;
  return event;
}

export function blockedToolEvent(seq: number, tool: string, label: string): ToolEvent {
  return {seq, tool, status:"blocked", summary:label + " — permissão insuficiente", refresh:false, settingsChanged:false};
}

/** Consume server snapshots once, in sequence. Ignore malformed or gapped
 * data; a later full snapshot can fill a missing entry. Failed events cannot
 * request navigation or writes. */
export function consumeToolEvents(raw: unknown, previous: number): {events: ToolEvent[]; cursor: number} {
  const events: ToolEvent[] = [];
  let cursor = previous;
  if (!Array.isArray(raw)) return {events,cursor};
  for (const value of raw) {
    if (!object(value) || !positiveId(value.seq) || value.seq <= cursor) continue;
    if (value.seq !== cursor + 1 || typeof value.tool !== "string" || typeof value.summary !== "string" || !["confirmed","failed","blocked"].includes(String(value.status)) || typeof value.refresh !== "boolean" || typeof value.settingsChanged !== "boolean") break;
    const ok = value.status === "confirmed";
    const event: ToolEvent = {seq:value.seq,tool:value.tool.slice(0,100),summary:value.summary.slice(0,500),status:ok?"confirmed":value.status==="blocked"?"blocked":"failed",refresh:ok&&value.refresh,settingsChanged:ok&&value.settingsChanged};
    const nav = ok ? validatedNav(value.navigate) : undefined;
    if (nav) event.navigate = nav;
    events.push(event); cursor = event.seq;
  }
  return {events,cursor};
}
