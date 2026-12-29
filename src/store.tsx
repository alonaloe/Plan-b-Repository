import { createContext, useContext } from "react";
import type { VisualTheme } from "./tarot";
import type { Settings, Space } from "./api";

export type ModuleId = "central" | "nucleo" | "mapas" | "geografia" | "veiculos" | "mamon" | "autopilot" | "captura" | "contatos" | "obrigacoes" | "financas" | "trabalho" | "conversas" | "espiritualidade" | "musica" | "paineis" | "apps" | "sistema";
export type Nav = { module: ModuleId; spaceId?: number; panelId?: number; cardId?: number; appId?: number; triage?: boolean; voice?: boolean };

export type AppState = {
  nav: Nav;
  go: (n: Nav) => void;
  pulse: number;
  bump: () => void;
  spaces: Space[];
  reloadSpaces: () => void;
  openNucleo: (prefill?: string) => void;
  closeNucleo: () => void;
  openNucleoDraft: (text: string) => void;
  currency: string;
  setCurrency: (c: string) => void;
  settings: Settings;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  reloadSettings: () => void;
  theme: VisualTheme;
  setTheme: (theme: VisualTheme) => void;
};

export const AppCtx = createContext<AppState>(null as unknown as AppState);
export const useApp = () => useContext(AppCtx);

export function parseHash(h: string): Nav {
  const [path, qs] = h.replace(/^#\/?/, "").split("?");
  const module = (path || "central") as ModuleId;
  const q = new URLSearchParams(qs ?? "");
  const num = (k: string) => (q.get(k) ? Number(q.get(k)) : undefined);
  return { module, spaceId: num("mapa"), panelId: num("painel"), cardId: num("cartao"), appId: num("app"), ...(module==="captura"&&q.get("fila")==="1"?{triage:true}:{}), ...(module==="captura"&&q.get("voz")==="1"&&q.get("fila")!=="1"?{voice:true}:{}) };
}
export function toHash(n: Nav) {
  const q = new URLSearchParams();
  if (n.spaceId) q.set("mapa", String(n.spaceId));
  if (n.panelId) q.set("painel", String(n.panelId));
  if (n.cardId) q.set("cartao", String(n.cardId));
  if (n.appId) q.set("app", String(n.appId));
  if (n.module==="captura"&&n.triage) q.set("fila","1");
  else if (n.module==="captura"&&n.voice) q.set("voz","1");
  const s = q.toString();
  return `#/${n.module}${s ? "?" + s : ""}`;
}

export const DEFAULT_SETTINGS: Settings = {
  userName: "Proprietário", assistantName: "Núcleo", accent: "#e0a458", style: "equilibrado", voiceRate: 1.04,
  hiddenModules: [], model: "maximo", webSearch: true, autoEvolve: true,
};
export const MODEL_LABEL: Record<Settings["model"], string> = { maximo: "Opus 5.5", equilibrado: "Sonnet 5.5", rapido: "Haiku 5.5" };
