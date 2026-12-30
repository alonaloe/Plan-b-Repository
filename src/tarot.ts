import type { ModuleId } from "./store";
export type VisualTheme = "tarot" | "classic";
export const THEME_KEY = "pb.visual-theme.v1";
export function readTheme(storage: Pick<Storage, "getItem">): VisualTheme {
  try { return storage.getItem(THEME_KEY) === "classic" ? "classic" : "tarot"; }
  catch { return "tarot"; }
}
export function saveTheme(storage: Pick<Storage, "setItem">, theme: VisualTheme): boolean {
  try { storage.setItem(THEME_KEY, theme); return true; } catch { return false; }
}
export type ArcanaCard = { module: ModuleId; arcana: string; label: string; detail: string; tone: string; local?: boolean };
export const ARCANA: readonly ArcanaCard[] = [
  { module: "nucleo", arcana: "O Mago", label: "Núcleo", detail: "IA, ideias e comandos", tone: "gold" },
  { module: "mapas", arcana: "A Estrela", label: "Mapas", detail: "Conhecimentos e conexões", tone: "blue" },
  { module: "obrigacoes", arcana: "A Justiça", label: "Obrigações", detail: "Tarefas e compromissos", tone: "wine" },
  { module: "financas", arcana: "A Roda da Fortuna", label: "Finanças", detail: "Receitas, gastos e contas", tone: "jade" },
  { module: "trabalho", arcana: "O Imperador", label: "Trabalho", detail: "Horas e pagamentos", tone: "gold" },
  { module: "captura", arcana: "O Eremita", label: "Captura rápida", detail: "Anotações e registros", tone: "blue", local: true },
  { module: "contatos", arcana: "Os Enamorados", label: "Contatos", detail: "Pessoas e relações", tone: "wine" },
  { module: "conversas", arcana: "A Força", label: "Conversas", detail: "Históricos e referências", tone: "wine" },
  { module: "espiritualidade", arcana: "A Sacerdotisa", label: "Espiritualidade", detail: "Diário, estudos e referências", tone: "blue" },
  { module: "musica", arcana: "A Temperança", label: "Música", detail: "Ideias e projetos musicais", tone: "jade" },
  { module: "paineis", arcana: "A Imperatriz", label: "Studio", detail: "Painéis e criação", tone: "gold" },
  { module: "geografia", arcana: "O Mundo", label: "Geografia e Google", detail: "Localizações e serviços", tone: "blue", local: true },
  { module: "veiculos", arcana: "O Carro", label: "Veículos", detail: "Veículos e seguros", tone: "wine", local: true },
  { module: "mamon", arcana: "O Sol", label: "Mamon", detail: "Painel financeiro", tone: "jade", local: true },
  { module: "autopilot", arcana: "O Julgamento", label: "Autopilot", detail: "Revisão de pendências", tone: "gold", local: true },
  { module: "apps", arcana: "O Louco", label: "Apps", detail: "Espaço de aplicativos", tone: "blue" },
  { module: "sistema", arcana: "O Hierofante", label: "Sistema", detail: "Configurações e dados", tone: "wine" },
];
export function visibleArcana(local: boolean, hidden: readonly string[]) {
  return ARCANA.filter(c => (!c.local || local) && (c.module === "nucleo" || c.module === "sistema" || !hidden.includes(c.module)));
}

/** Local illustration atlas: six original engravings; the module symbol remains unique. */
export const ARCANA_ART = {
  nucleo: 0, mapas: 2, obrigacoes: 3, financas: 5, trabalho: 0,
  captura: 4, contatos: 4, conversas: 3, espiritualidade: 4, musica: 1,
  paineis: 4, geografia: 2, veiculos: 2, mamon: 5, autopilot: 0, apps: 1, sistema: 3,
} as const;

export function arcanaArt(module: ModuleId | "chatgpt"): number {
  if (module === "chatgpt") return 1;
  return ARCANA_ART[module as keyof typeof ARCANA_ART] ?? 0;
}
