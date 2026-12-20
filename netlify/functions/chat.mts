import { parsePermission, DEFAULT_PERMISSION } from "../../src/nucleoPermissions.js";
import type { Config } from "@netlify/functions";
import { json, log } from "../../server/util.js";
import { loadJob, newId, saveFiles, saveJob, type Job, type JobFile } from "../../server/jobs.js";
import { createChat, runChat } from "../../server/nucleo.js";
import { evolve } from "../../server/evolve.js";

/*
  O Núcleo trabalha em "execuções":
  POST /api/chat            cria a execução (mensagem + arquivos) e devolve o id
  POST /api/nucleo-run      (função em segundo plano, até 15 min) executa de verdade
  GET  /api/chat/:id        o navegador acompanha o progresso ao vivo
  POST /api/chat/:id/inline plano B: executa aqui mesmo, em partes de ~40 s
  POST /api/chat/evolve     cria uma execução de evolução do sistema
*/

const MAX_FILES_BYTES = 4_300_000;

function publicJob(j: Job) {
  return { id: j.id, kind: j.kind, status: j.status, steps: j.steps, events: j.events ?? [], partial: j.partial, thinking: j.thinking, model: j.model, result: j.result, error: j.error, updatedAt: j.updatedAt };
}

function blank(kind: Job["kind"], input: Job["input"]): Job {
  const now = Date.now();
  return { id: newId(), kind, status: "queued", input, steps: [], partial: "", thinking: "", createdAt: now, updatedAt: now };
}

export default async (req: Request) => {
  const url = new URL(req.url);
  const parts = url.pathname.split("/").filter(Boolean); // api, chat, ...
  try {
    if (req.method === "POST" && parts.length === 2) {
      const b = await req.json().catch(() => null);
      if (!b) return json({ error: "JSON inválido" }, 400);
      const permission = b.permission === undefined ? DEFAULT_PERMISSION : parsePermission(b.permission);
      if (!permission) return json({ error: "Permissão do Núcleo inválida" }, 400);
      const text = String(b.text ?? "").trim();
      const files: JobFile[] = Array.isArray(b.files)
        ? b.files.filter((f: any) => f && typeof f.data === "string").map((f: any) => ({ name: String(f.name ?? "arquivo").slice(0, 120), mime: String(f.mime ?? "application/octet-stream"), data: f.data }))
        : [];
      if (!text && !files.length) return json({ error: "Mensagem vazia" }, 400);
      const total = files.reduce((n, f) => n + f.data.length * 0.75, 0);
      if (total > MAX_FILES_BYTES) return json({ error: "Arquivos grandes demais para o chat (máx. ~4 MB no total). Anexe ao cartão pelo mapa." }, 413);
      const tz = typeof b.tz === "string" && /^[A-Za-z_]+\/[A-Za-z_\/+-]+$|^UTC$/.test(b.tz) ? b.tz : "America/Sao_Paulo";
      const job = blank("chat", {
        permission, text: text || "Analise os arquivos que enviei.", tz, module: b.module, spaceId: Number(b.spaceId) || undefined,
        model: typeof b.model === "string" ? b.model : undefined,
        files: files.map((f) => ({ name: f.name, mime: f.mime, size: Math.round(f.data.length * 0.75) })),
      });
      if (files.length) await saveFiles(job.id, files);
      await createChat(job, files);
      await saveJob(job);
      return json({ id: job.id }, 201);
    }
    if (req.method === "POST" && parts[2] === "evolve" && parts.length === 3) {
      const job = blank("evolve", { text: "evolução", tz: "UTC" });
      await saveJob(job);
      return json({ id: job.id }, 201);
    }
    const id = parts[2];
    if (!id) return json({ error: "Rota não encontrada" }, 404);
    const job = await loadJob(id);
    if (!job) return json({ error: "Execução não encontrada" }, 404);
    if (req.method === "GET" && parts.length === 3) return json(publicJob(job));
    if (req.method === "POST" && parts[3] === "inline") {
      if (job.status !== "queued" && job.status !== "paused") return json(publicJob(job));
      if (job.kind === "evolve") {
        job.status = "running";
        await saveJob(job);
        try {
          job.result = await evolve({ fast: true, signal: AbortSignal.timeout(50_000) });
          job.status = "done";
        } catch (e) {
          job.status = "error";
          job.error = (e as Error).message;
        }
        await saveJob(job);
      } else await runChat(job, Date.now() + 38_000);
      return json(publicJob(job));
    }
    return json({ error: "Rota não encontrada" }, 404);
  } catch (e) {
    const err = e as Error;
    console.error(err);
    await log("erro", "núcleo", err.message, err.stack ?? "");
    return json({ error: `O Núcleo não respondeu: ${err.message}` }, 502);
  }
};

export const config: Config = { path: ["/api/chat", "/api/chat/*"] };

