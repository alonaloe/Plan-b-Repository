// Policy for a single chat execution, supplied by the user interface, never by the model.
export const MODES = ["consulta", "organizar", "administrar"] as const;
export type PermissionMode = typeof MODES[number];
export function parsePermission(value: unknown): PermissionMode | null {
  return typeof value === "string" && (MODES as readonly string[]).includes(value) ? value as PermissionMode : null;
}
export const DEFAULT_PERMISSION: PermissionMode = "consulta";
export const TOOL_GROUPS = {
  consulta: ["buscar","listar_mapas","listar_tarefas","resumo_financeiro","abrir","listar_horas","listar_transacoes","ler_configuracoes","listar_melhorias","listar_apps","ler_app","ler_diagnosticos"],
  organizar: ["criar_mapa","criar_cartao","atualizar_cartao","conectar_cartoes","registrar_transacao","registrar_horas","criar_painel","adicionar_ao_painel","lembrar","criar_cifra","atualizar_mapa","editar_cifra","registrar_melhoria","atualizar_melhoria","salvar_anexo"],
  administrar: ["alterar_configuracao","aprender_licao","criar_app","editar_app"],
} as const;
export function canUseTool(mode: unknown, name: string): boolean {
  const parsed = parsePermission(mode);
  if (!parsed) return false;
  if ((TOOL_GROUPS.consulta as readonly string[]).includes(name)) return true;
  if (parsed !== "consulta" && (TOOL_GROUPS.organizar as readonly string[]).includes(name)) return true;
  return parsed === "administrar" && (TOOL_GROUPS.administrar as readonly string[]).includes(name);
}
export function denialReason(name: string): string {
  return name === "apagar_cartao" ? "Exclusão automática bloqueada. Exclua o cartão manualmente no módulo, após revisar seus anexos." : "Ferramenta não autorizada para esta execução. Solicite que o usuário selecione a permissão necessária em uma nova mensagem; não contorne o bloqueio.";
}
