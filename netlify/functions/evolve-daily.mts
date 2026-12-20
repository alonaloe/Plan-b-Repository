import type { Config } from "@netlify/functions";
import { log } from "../../server/util.js";
import { evolve, shouldAutoEvolve } from "../../server/evolve.js";

/** Toda madrugada o Núcleo estuda o dia e se aprimora (só roda no site publicado). */
export default async () => {
  try {
    if (!(await shouldAutoEvolve())) return;
    await evolve({ fast: true, signal: AbortSignal.timeout(25_000) });
  } catch (e) {
    await log("erro", "evolução automática", (e as Error).message, (e as Error).stack ?? "");
  }
};

export const config: Config = { schedule: "0 6 * * *" };
