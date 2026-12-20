import { cachePut, outboxSize } from "./offline";

/** Preparação explícita: guarda as leituras principais antes de sair da rede. */
export async function prepareOfflineData(progress: (done: number, total: number) => void) {
  if (await outboxSize()) throw new Error("Sincronize as alterações pendentes antes de preparar a cópia.");
  const paths = [
    "/api/status", "/api/spaces", "/api/overview", "/api/settings",
    "/api/cards?type=tarefa", "/api/cards?type=contato", "/api/transactions",
    "/api/work", "/api/songs", "/api/chords", "/api/calls", "/api/panels",
    "/api/apps", "/api/messages", "/api/memories", "/api/lessons", "/api/improvements",
    "/api/usage", "/api/logs", "/api/logs?level=erro", "/api/logs?level=info",
  ];
  let done = 0;
  const failures: string[] = [];
  const ids = (value: unknown): number[] => Array.isArray(value)
    ? value.map(item => Number(item?.id)).filter(id => Number.isSafeInteger(id) && id > 0)
    : [];
  const extra = new Set<string>();
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    try {
      const r = await fetch(path, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(12000) });
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) throw new Error("Leitura indisponível");
      const data: unknown = await r.json();
      if (await outboxSize()) throw new Error("Alterações pendentes");
      if (await cachePut(path, data) === undefined) throw new Error("Não foi possível salvar no dispositivo");
      if (path === "/api/spaces") for (const id of ids(data)) { extra.add("/api/cards?space=" + id); extra.add("/api/links?space=" + id); }
      if (path === "/api/panels") for (const id of ids(data)) extra.add("/api/panels/" + id + "/rows");
      if (path === "/api/apps") for (const id of ids(data)) extra.add("/api/apps/" + id);
      if (path.startsWith("/api/cards?space=")) for (const id of ids(data)) extra.add("/api/cards/" + id);
      for (const p of extra) if (!paths.includes(p)) paths.push(p);
      done++;
    } catch { failures.push(path); }
    progress(i + 1, paths.length);
    // Se ficamos offline ou o usuário alterou registros, não sobrescrever mais dados locais.
    if (!navigator.onLine || await outboxSize()) break;
  }
  return { done, total: paths.length, failures };
}
