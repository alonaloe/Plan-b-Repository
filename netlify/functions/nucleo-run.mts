import type { Config } from "@netlify/functions";
import { log } from "../../server/util.js";
import { loadJob, saveJob } from "../../server/jobs.js";
import { runChat } from "../../server/nucleo.js";
import { evolve } from "../../server/evolve.js";

/** Função em segundo plano: o Núcleo pode trabalhar até ~14 minutos num pedido grande. */
export default async (req: Request) => {
  try {
    const { id } = (await req.json()) as { id?: string };
    const job = id ? await loadJob(id) : null;
    if (!job || (job.status !== "queued" && job.status !== "paused")) return;
    if (job.kind === "evolve") {
      job.status = "running";
      job.steps.push({ label: "Estudando conversas, avaliações, erros e uso", at: Date.now() });
      await saveJob(job);
      try {
        job.result = await evolve();
        job.status = "done";
      } catch (e) {
        job.status = "error";
        job.error = (e as Error).message;
        await log("erro", "evolução", job.error, (e as Error).stack ?? "");
      }
      await saveJob(job);
      return;
    }
    await runChat(job, Date.now() + 13 * 60_000);
  } catch (e) {
    await log("erro", "núcleo (segundo plano)", (e as Error).message, (e as Error).stack ?? "");
  }
};

export const config: Config = { path: "/api/nucleo-run", background: true };
