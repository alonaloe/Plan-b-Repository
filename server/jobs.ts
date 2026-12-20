import type { PermissionMode } from "../src/nucleoPermissions.js";
import type { ToolEvent } from "../src/nucleoEvents.js";
import { getStore } from "@netlify/blobs";

/** Uma execução do Núcleo (conversa ou evolução). Fica no Netlify Blobs para o navegador acompanhar ao vivo. */
export type JobFile = { name: string; mime: string; data: string };
export type Step = { label: string; at: number };
export type Job = {
  id: string;
  kind: "chat" | "evolve";
  status: "queued" | "running" | "paused" | "done" | "error";
  input: { permission?: PermissionMode; text: string; tz: string; module?: string; spaceId?: number; model?: string; files?: Array<{ name: string; mime: string; size: number }> };
  steps: Step[];
  events?: ToolEvent[];
  partial: string;
  thinking: string;
  model?: string;
  result?: unknown;
  error?: string;
  createdAt: number;
  updatedAt: number;
};

const store = () => getStore({ name: "nucleo-jobs", consistency: "strong" });

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export async function saveJob(job: Job) {
  job.updatedAt = Date.now();
  await store().setJSON(job.id, job);
}
export async function loadJob(id: string) {
  if (!/^[a-z0-9-]{6,40}$/.test(id)) return null;
  return (await store().get(id, { type: "json" })) as Job | null;
}
export async function saveFiles(id: string, files: JobFile[]) {
  await store().setJSON(`${id}.files`, files);
}
export async function loadFiles(id: string) {
  try {
    return ((await store().get(`${id}.files`, { type: "json" })) as JobFile[] | null) ?? [];
  } catch {
    return [];
  }
}
/** Estado intermediário da conversa (quando a execução precisa continuar em outra chamada). */
export async function saveState(id: string, state: unknown) {
  await store().setJSON(`${id}.state`, state);
}
export async function loadState<T>(id: string) {
  try {
    return (await store().get(`${id}.state`, { type: "json" })) as T | null;
  } catch {
    return null;
  }
}
export async function cleanup(id: string) {
  const s = store();
  await Promise.all([s.delete(`${id}.files`), s.delete(`${id}.state`)]).catch(() => {});
}

/** Atualizações de progresso com limite de frequência para não sobrecarregar o armazenamento. */
export function progressWriter(job: Job, everyMs = 650) {
  let last = 0;
  let pending: Promise<void> | null = null;
  let dirty = false;
  const flush = async () => {
    dirty = false;
    last = Date.now();
    await saveJob(job).catch(() => {});
  };
  return {
    touch() {
      dirty = true;
      if (Date.now() - last >= everyMs && !pending) {
        pending = flush().finally(() => { pending = null; });
      }
    },
    async done() {
      if (pending) await pending;
      if (dirty) await flush();
    },
  };
}

