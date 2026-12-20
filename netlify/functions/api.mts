import type { Config, Context } from "@netlify/functions";
import { and, asc, count, desc, eq, ilike, or, sql, sum, inArray } from "drizzle-orm";
import { db } from "../../db/index.js";
import {
  spaces, cards, links, attachments, transactions, workLogs, songs, calls,
  messages, memories, panels, panelRows, logs, chords, lessons, feedback, improvements, apps, usage, settings,
} from "../../db/schema.js";
import { HttpError, VERSION, body, bumpUsage, ensureSeed, getSettings, json, log, pick, setSettings } from "../../server/util.js";
import { getStore } from "@netlify/blobs";

type Handler = (req: Request, p: Record<string, string>, url: URL) => Promise<Response>;
const routes: Array<{ method: string; parts: string[]; handler: Handler }> = [];
const route = (method: string, path: string, handler: Handler) =>
  routes.push({ method, parts: path.split("/").filter(Boolean), handler });
function match(parts: string[], pathname: string) {
  const segs = pathname.split("/").filter(Boolean);
  if (segs.length !== parts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith(":")) params[parts[i].slice(1)] = decodeURIComponent(segs[i]);
    else if (parts[i] !== segs[i]) return null;
  }
  return params;
}

const id = (p: Record<string, string>) => {
  const n = Number(p.id);
  if (!Number.isInteger(n)) throw new HttpError(400, "id inválido");
  return n;
};
const notFound = () => {
  throw new HttpError(404, "Não encontrado");
};

const CARD_FIELDS = ["spaceId", "type", "title", "body", "data", "status", "dueAt", "x", "y", "pinned"];
const TX_FIELDS = ["kind", "amountCents", "description", "category", "status", "date"];
const WORK_FIELDS = ["date", "hours", "rateCents", "client", "note", "paid"];
const SONG_FIELDS = ["title", "artist", "key", "capo", "content", "notes"];

/* ---------- Sistema ---------- */
route("GET", "/api/ping", async () => json({ ok: true, version: VERSION, at: Date.now() }));
route("GET", "/api/status", async () => {
  const t0 = Date.now();
  await ensureSeed();
  const [[c], [s], [m], [e]] = await Promise.all([
    db.select({ n: count() }).from(cards),
    db.select({ n: count() }).from(spaces),
    db.select({ n: count() }).from(memories),
    db.select({ n: count() }).from(logs).where(eq(logs.level, "erro")),
  ]);
  return json({ ok: true, version: VERSION, dbMs: Date.now() - t0, cards: c.n, spaces: s.n, memories: m.n, errors: e.n });
});

route("GET", "/api/overview", async () => {
  await ensureSeed();
  const now = new Date();
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const [tasks, recent, txTotals, pendingTx, work, spaceList] = await Promise.all([
    db.select().from(cards).where(and(eq(cards.type, "tarefa"), eq(cards.status, "aberta")))
      .orderBy(sql`${cards.dueAt} asc nulls last`).limit(8),
    db.select().from(cards).orderBy(desc(cards.updatedAt)).limit(6),
    db.select({ kind: transactions.kind, total: sum(transactions.amountCents) }).from(transactions)
      .where(eq(transactions.status, "pago")).groupBy(transactions.kind),
    db.select().from(transactions).where(eq(transactions.status, "pendente")).orderBy(asc(transactions.date)).limit(5),
    db.select({ hours: sum(workLogs.hours), owed: sum(sql`case when ${workLogs.paid} then 0 else ${workLogs.hours} * ${workLogs.rateCents} end`) }).from(workLogs),
    db.select().from(spaces).orderBy(asc(spaces.id)),
  ]);
  const income = Number(txTotals.find((t) => t.kind === "entrada")?.total ?? 0);
  const expense = Number(txTotals.find((t) => t.kind === "saida")?.total ?? 0);
  return json({
    tasks, recent, pendingTx, spaces: spaceList,
    balanceCents: income - expense, incomeCents: income, expenseCents: expense,
    workHours: Number(work[0]?.hours ?? 0), workOwedCents: Math.round(Number(work[0]?.owed ?? 0)),
    overdue: tasks.filter((t) => t.dueAt && t.dueAt < now).length,
    today: tasks.filter((t) => t.dueAt && t.dueAt <= endOfDay).length,
  });
});

/* ---------- Espaços (mapas) ---------- */
route("GET", "/api/spaces", async () => {
  await ensureSeed();
  const rows = await db.select({ space: spaces, n: count(cards.id) }).from(spaces)
    .leftJoin(cards, eq(cards.spaceId, spaces.id)).groupBy(spaces.id).orderBy(asc(spaces.id));
  return json(rows.map((r) => ({ ...r.space, cardCount: r.n })));
});
route("POST", "/api/spaces", async (req) => {
  const b = await body(req);
  if (!b.name) throw new HttpError(400, "Nome obrigatório");
  const [row] = await db.insert(spaces).values(pick(b, ["name", "kind", "color", "description"]) as typeof spaces.$inferInsert).returning();
  await log("info", "mapas", `Mapa criado: ${row.name}`);
  return json(row, 201);
});
route("PATCH", "/api/spaces/:id", async (req, p) => {
  const [row] = await db.update(spaces).set(pick(await body(req), ["name", "kind", "color", "description"])).where(eq(spaces.id, id(p))).returning();
  return row ? json(row) : notFound();
});
route("DELETE", "/api/spaces/:id", async (_r, p) => {
  const [{ n }] = await db.select({ n: count() }).from(spaces);
  if (n <= 1) throw new HttpError(400, "Mantenha pelo menos um mapa");
  await db.delete(spaces).where(eq(spaces.id, id(p)));
  return json({ ok: true });
});

/* ---------- Cartões ---------- */
route("GET", "/api/cards", async (_r, _p, url) => {
  const conds = [];
  const space = url.searchParams.get("space");
  const type = url.searchParams.get("type");
  const q = url.searchParams.get("q");
  if (space) conds.push(eq(cards.spaceId, Number(space)));
  if (type) conds.push(inArray(cards.type, type.split(",")));
  if (q) conds.push(or(ilike(cards.title, `%${q}%`), ilike(cards.body, `%${q}%`), sql`${cards.data}::text ilike ${"%" + q + "%"}`));
  const rows = await db.select().from(cards).where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(cards.pinned), desc(cards.updatedAt)).limit(500);
  return json(rows);
});
route("GET", "/api/cards/:id", async (_r, p) => {
  const cid = id(p);
  const [card] = await db.select().from(cards).where(eq(cards.id, cid));
  if (!card) notFound();
  const [files, linkRows] = await Promise.all([
    db.select().from(attachments).where(eq(attachments.cardId, cid)).orderBy(desc(attachments.createdAt)),
    db.select().from(links).where(or(eq(links.fromId, cid), eq(links.toId, cid))),
  ]);
  const otherIds = linkRows.map((l) => (l.fromId === cid ? l.toId : l.fromId));
  const others = otherIds.length ? await db.select({ id: cards.id, title: cards.title, type: cards.type, spaceId: cards.spaceId }).from(cards).where(inArray(cards.id, otherIds)) : [];
  return json({
    ...card,
    attachments: files,
    links: linkRows.map((l) => ({ ...l, other: others.find((o) => o.id === (l.fromId === cid ? l.toId : l.fromId)) })),
  });
});
route("POST", "/api/cards", async (req) => {
  const b = await body(req);
  if (!b.title) throw new HttpError(400, "Título obrigatório");
  if (!b.spaceId) {
    const [first] = await db.select().from(spaces).orderBy(asc(spaces.id)).limit(1);
    b.spaceId = first?.id;
  }
  const [row] = await db.insert(cards).values(pick(b, CARD_FIELDS, ["dueAt"]) as typeof cards.$inferInsert).returning();
  return json(row, 201);
});
route("PATCH", "/api/cards/:id", async (req, p) => {
  const patch = pick(await body(req), CARD_FIELDS, ["dueAt"]);
  const [row] = await db.update(cards).set({ ...patch, updatedAt: new Date() }).where(eq(cards.id, id(p))).returning();
  return row ? json(row) : notFound();
});
route("DELETE", "/api/cards/:id", async (_r, p) => {
  const cid = id(p);
  const files = await db.select().from(attachments).where(eq(attachments.cardId, cid));
  const store = getStore("anexos");
  await Promise.all(files.map((f) => store.delete(f.blobKey)));
  await db.delete(cards).where(eq(cards.id, cid));
  return json({ ok: true });
});

/* ---------- Conexões ---------- */
route("GET", "/api/links", async (_r, _p, url) => {
  const space = url.searchParams.get("space");
  if (!space) return json(await db.select().from(links));
  const ids = db.select({ id: cards.id }).from(cards).where(eq(cards.spaceId, Number(space)));
  return json(await db.select().from(links).where(or(inArray(links.fromId, ids), inArray(links.toId, ids))));
});
route("POST", "/api/links", async (req) => {
  const b = await body<{ fromId: number; toId: number; label?: string }>(req);
  if (!b.fromId || !b.toId || b.fromId === b.toId) throw new HttpError(400, "Escolha dois cartões diferentes");
  const exists = await db.select().from(links).where(or(and(eq(links.fromId, b.fromId), eq(links.toId, b.toId)), and(eq(links.fromId, b.toId), eq(links.toId, b.fromId))));
  if (exists.length) return json(exists[0]);
  const [row] = await db.insert(links).values({ fromId: b.fromId, toId: b.toId, label: b.label ?? "" }).returning();
  return json(row, 201);
});
route("DELETE", "/api/links/:id", async (_r, p) => {
  await db.delete(links).where(eq(links.id, id(p)));
  return json({ ok: true });
});

/* ---------- Anexos ---------- */
const MAX_FILE = 5 * 1024 * 1024;
route("POST", "/api/files", async (req, _p, url) => {
  const cardId = Number(url.searchParams.get("card"));
  const [card] = await db.select().from(cards).where(eq(cards.id, cardId));
  if (!card) throw new HttpError(404, "Cartão não encontrado");
  const buf = await req.arrayBuffer();
  if (buf.byteLength === 0) throw new HttpError(400, "Arquivo vazio");
  if (buf.byteLength > MAX_FILE) throw new HttpError(413, "Arquivo maior que 5 MB");
  const name = decodeURIComponent(req.headers.get("x-file-name") || "arquivo");
  const mime = req.headers.get("content-type") || "application/octet-stream";
  const key = `card-${cardId}/${crypto.randomUUID()}`;
  await getStore("anexos").set(key, buf, { metadata: { name, mime } });
  const [row] = await db.insert(attachments).values({ cardId, blobKey: key, name, mime, size: buf.byteLength }).returning();
  await db.update(cards).set({ updatedAt: new Date() }).where(eq(cards.id, cardId));
  return json(row, 201);
});
route("GET", "/api/files/:id", async (_r, p, url) => {
  const [f] = await db.select().from(attachments).where(eq(attachments.id, id(p)));
  if (!f) notFound();
  const blob = await getStore("anexos").get(f.blobKey, { type: "arrayBuffer" });
  if (!blob) notFound();
  const disp = url.searchParams.get("download") ? "attachment" : "inline";
  return new Response(blob, {
    headers: {
      "content-type": f.mime,
      "content-disposition": `${disp}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "cache-control": "private, max-age=3600",
    },
  });
});
route("DELETE", "/api/files/:id", async (_r, p) => {
  const [f] = await db.select().from(attachments).where(eq(attachments.id, id(p)));
  if (!f) notFound();
  await getStore("anexos").delete(f.blobKey);
  await db.delete(attachments).where(eq(attachments.id, f.id));
  return json({ ok: true });
});

/* ---------- CRUD simples ---------- */
function crud(base: string, table: any, fields: string[], dates: string[], order: any) {
  route("GET", base, async () => json(await db.select().from(table).orderBy(order).limit(1000)));
  route("POST", base, async (req) => {
    const [row] = await db.insert(table).values(pick(await body(req), fields, dates)).returning();
    return json(row, 201);
  });
  route("PATCH", `${base}/:id`, async (req, p) => {
    const patch: Record<string, unknown> = pick(await body(req), fields, dates);
    if ("updatedAt" in table) patch.updatedAt = new Date();
    const [row] = await db.update(table).set(patch).where(eq(table.id, id(p))).returning();
    return row ? json(row) : notFound();
  });
  route("DELETE", `${base}/:id`, async (_r, p) => {
    await db.delete(table).where(eq(table.id, id(p)));
    return json({ ok: true });
  });
}
crud("/api/transactions", transactions, TX_FIELDS, ["date"], desc(transactions.date));
crud("/api/work", workLogs, WORK_FIELDS, ["date"], desc(workLogs.date));
crud("/api/songs", songs, SONG_FIELDS, [], desc(songs.updatedAt));
crud("/api/memories", memories, ["text", "category"], [], desc(memories.createdAt));
crud("/api/chords", chords, ["name", "frets", "notes"], [], asc(chords.name));

/* ---------- Ligações ---------- */
route("GET", "/api/calls", async () => json(await db.select().from(calls).orderBy(desc(calls.createdAt)).limit(100)));
route("POST", "/api/calls", async (req) => {
  const b = pick(await body(req), ["cardId", "number", "name", "notes"]);
  if (!b.number) throw new HttpError(400, "Número obrigatório");
  const [row] = await db.insert(calls).values(b as typeof calls.$inferInsert).returning();
  return json(row, 201);
});
route("PATCH", "/api/calls/:id", async (req, p) => {
  const [row] = await db.update(calls).set(pick(await body(req), ["notes"])).where(eq(calls.id, id(p))).returning();
  return row ? json(row) : notFound();
});

/* ---------- Painéis (Studio) ---------- */
route("GET", "/api/panels", async () => {
  await ensureSeed();
  const rows = await db.select({ panel: panels, n: count(panelRows.id) }).from(panels)
    .leftJoin(panelRows, eq(panelRows.panelId, panels.id)).groupBy(panels.id).orderBy(asc(panels.id));
  return json(rows.map((r) => ({ ...r.panel, rowCount: r.n })));
});
route("POST", "/api/panels", async (req) => {
  const b = await body(req);
  if (!b.name) throw new HttpError(400, "Nome obrigatório");
  const [row] = await db.insert(panels).values(pick(b, ["name", "icon", "description", "fields"]) as typeof panels.$inferInsert).returning();
  return json(row, 201);
});
route("PATCH", "/api/panels/:id", async (req, p) => {
  const [row] = await db.update(panels).set(pick(await body(req), ["name", "icon", "description", "fields"])).where(eq(panels.id, id(p))).returning();
  return row ? json(row) : notFound();
});
route("DELETE", "/api/panels/:id", async (_r, p) => {
  await db.delete(panels).where(eq(panels.id, id(p)));
  return json({ ok: true });
});
route("GET", "/api/panels/:id/rows", async (_r, p) =>
  json(await db.select().from(panelRows).where(eq(panelRows.panelId, id(p))).orderBy(desc(panelRows.createdAt))));
route("POST", "/api/panels/:id/rows", async (req, p) => {
  const b = await body<{ data: Record<string, string> }>(req);
  const [row] = await db.insert(panelRows).values({ panelId: id(p), data: b.data ?? {} }).returning();
  return json(row, 201);
});
route("PATCH", "/api/rows/:id", async (req, p) => {
  const b = await body<{ data: Record<string, string> }>(req);
  const [row] = await db.update(panelRows).set({ data: b.data ?? {} }).where(eq(panelRows.id, id(p))).returning();
  return row ? json(row) : notFound();
});
route("DELETE", "/api/rows/:id", async (_r, p) => {
  await db.delete(panelRows).where(eq(panelRows.id, id(p)));
  return json({ ok: true });
});

/* ---------- Núcleo: histórico ---------- */
route("GET", "/api/messages", async () => {
  const rows = await db.select().from(messages).orderBy(desc(messages.id)).limit(80);
  return json(rows.reverse());
});
route("DELETE", "/api/messages", async () => {
  await db.delete(messages);
  return json({ ok: true });
});
/** Sincroniza conversas feitas sem internet (modo local do Núcleo). */
route("POST", "/api/messages", async (req) => {
  const b = await body<{ items?: Array<{ role: string; content: string; createdAt?: string; actions?: Array<{ tool: string; summary: string }> }> }>(req);
  const rows = (b.items ?? []).filter((m) => m && typeof m.content === "string" && m.content.trim()).slice(0, 200).map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: m.content.slice(0, 20000),
    actions: Array.isArray(m.actions) ? m.actions.slice(0, 20) : [],
    meta: { offline: true },
    createdAt: m.createdAt && !isNaN(Date.parse(m.createdAt)) ? new Date(m.createdAt) : new Date(),
  }));
  if (rows.length) await db.insert(messages).values(rows);
  return json({ ok: true, saved: rows.length }, 201);
});

/* ---------- Aprendizado ---------- */
route("POST", "/api/feedback", async (req) => {
  const b = await body<{ messageId?: number; rating?: number; comment?: string }>(req);
  const rating = Number(b.rating) > 0 ? 1 : -1;
  const comment = String(b.comment ?? "").trim().slice(0, 2000);
  const messageId = Number(b.messageId) > 0 ? Number(b.messageId) : null;
  const [row] = await db.insert(feedback).values({ messageId, rating, comment }).returning();
  if (messageId) {
    const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
    if (m) await db.update(messages).set({ meta: { ...m.meta, rating } }).where(eq(messages.id, messageId));
  }
  let lesson = null;
  if (rating < 0 && comment) {
    [lesson] = await db.insert(lessons).values({ text: comment, source: "avaliação" }).returning();
  }
  bumpUsage(rating > 0 ? "avaliacao:boa" : "avaliacao:ruim");
  return json({ ok: true, feedback: row, lesson }, 201);
});
route("GET", "/api/lessons", async () => json(await db.select().from(lessons).orderBy(desc(lessons.id))));
route("POST", "/api/lessons", async (req) => {
  const b = await body<{ text?: string }>(req);
  if (!String(b.text ?? "").trim()) throw new HttpError(400, "Lição vazia");
  const [row] = await db.insert(lessons).values({ text: String(b.text).trim(), source: "manual" }).returning();
  return json(row, 201);
});
route("PATCH", "/api/lessons/:id", async (req, p) => {
  const b = await body(req);
  const [row] = await db.update(lessons).set(pick(b, ["text", "active"]) as any).where(eq(lessons.id, id(p))).returning();
  return row ? json(row) : notFound();
});
route("DELETE", "/api/lessons/:id", async (_r, p) => {
  await db.delete(lessons).where(eq(lessons.id, id(p)));
  return json({ ok: true });
});
route("GET", "/api/improvements", async () => json(await db.select().from(improvements).orderBy(desc(improvements.id))));
route("POST", "/api/improvements", async (req) => {
  const b = await body(req);
  if (!String(b.title ?? "").trim()) throw new HttpError(400, "Título obrigatório");
  const [row] = await db.insert(improvements).values({ ...(pick(b, ["title", "description", "area", "priority"]) as any), source: "jose" }).returning();
  return json(row, 201);
});
route("PATCH", "/api/improvements/:id", async (req, p) => {
  const b = await body(req);
  const [row] = await db.update(improvements).set({ ...(pick(b, ["title", "description", "area", "priority", "status"]) as any), updatedAt: new Date() }).where(eq(improvements.id, id(p))).returning();
  return row ? json(row) : notFound();
});
route("DELETE", "/api/improvements/:id", async (_r, p) => {
  await db.delete(improvements).where(eq(improvements.id, id(p)));
  return json({ ok: true });
});
route("GET", "/api/settings", async () => json(await getSettings()));
route("PATCH", "/api/settings", async (req) => {
  const b = await body(req);
  delete (b as any).lastEvolution;
  return json(await setSettings(b));
});
route("POST", "/api/usage", async (req) => {
  const b = await body<{ key?: string }>(req);
  if (typeof b.key === "string" && /^[a-z]+:[\w-]{1,60}$/.test(b.key)) await bumpUsage(b.key);
  return json({ ok: true });
});
route("GET", "/api/usage", async () => {
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  return json(await db.select({ key: usage.key, total: sql<number>`sum(${usage.count})::int` }).from(usage)
    .where(sql`${usage.day} >= ${since}`).groupBy(usage.key).orderBy(sql`2 desc`).limit(60));
});

/* ---------- Apps criados pelo Núcleo ---------- */
route("GET", "/api/apps", async () => json(await db.select({ id: apps.id, name: apps.name, description: apps.description, icon: apps.icon, updatedAt: apps.updatedAt, versions: sql<number>`jsonb_array_length(${apps.versions})::int` }).from(apps).orderBy(desc(apps.updatedAt))));
route("GET", "/api/apps/:id", async (_r, p) => {
  const [a] = await db.select().from(apps).where(eq(apps.id, id(p)));
  if (!a) notFound();
  return json({ ...a, versions: a.versions.map((v) => ({ at: v.at, note: v.note })) });
});
route("POST", "/api/apps", async (req) => {
  const b = await body(req);
  if (!String(b.name ?? "").trim()) throw new HttpError(400, "Nome obrigatório");
  const [row] = await db.insert(apps).values(pick(b, ["name", "description", "icon", "html"]) as any).returning();
  return json(row, 201);
});
route("PATCH", "/api/apps/:id", async (req, p) => {
  const b = await body(req);
  const [a] = await db.select().from(apps).where(eq(apps.id, id(p)));
  if (!a) notFound();
  const patch: any = { ...pick(b, ["name", "description", "icon"]), updatedAt: new Date() };
  if (typeof b.html === "string" && b.html !== a.html) {
    patch.html = b.html;
    patch.versions = [...a.versions, { html: a.html, at: new Date().toISOString(), note: "edição manual" }].slice(-15);
  }
  const [row] = await db.update(apps).set(patch).where(eq(apps.id, a.id)).returning();
  return json(row);
});
route("POST", "/api/apps/:id/undo", async (_r, p) => {
  const [a] = await db.select().from(apps).where(eq(apps.id, id(p)));
  if (!a) notFound();
  const prev = a.versions[a.versions.length - 1];
  if (!prev) throw new HttpError(400, "Não há versão anterior");
  const [row] = await db.update(apps).set({ html: prev.html, versions: a.versions.slice(0, -1), updatedAt: new Date() }).where(eq(apps.id, a.id)).returning();
  return json(row);
});
route("PUT", "/api/apps/:id/state", async (req, p) => {
  const b = await body(req);
  const raw = JSON.stringify(b);
  if (raw.length > 900_000) throw new HttpError(413, "Dados do app grandes demais");
  await db.update(apps).set({ state: b }).where(eq(apps.id, id(p)));
  return json({ ok: true });
});
route("DELETE", "/api/apps/:id", async (_r, p) => {
  await db.delete(apps).where(eq(apps.id, id(p)));
  return json({ ok: true });
});

/* ---------- Diário / Diagnósticos ---------- */
route("GET", "/api/logs", async (_r, _p, url) => {
  const level = url.searchParams.get("level");
  return json(await db.select().from(logs).where(level ? eq(logs.level, level) : undefined).orderBy(desc(logs.createdAt)).limit(200));
});
route("POST", "/api/logs", async (req) => {
  const b = await body<{ level?: string; source?: string; message?: string; detail?: string }>(req);
  await log((b.level as "erro") ?? "erro", b.source ?? "interface", String(b.message ?? "Erro"), String(b.detail ?? ""));
  return json({ ok: true }, 201);
});
route("DELETE", "/api/logs", async () => {
  await db.delete(logs);
  return json({ ok: true });
});

/* ---------- Backup completo ---------- */
route("GET", "/api/export", async () => {
  const [a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, q] = await Promise.all([
    db.select().from(spaces), db.select().from(cards), db.select().from(links), db.select().from(attachments),
    db.select().from(transactions), db.select().from(workLogs), db.select().from(songs), db.select().from(calls),
    db.select().from(memories), db.select().from(panels), db.select().from(panelRows), db.select().from(chords),
    db.select().from(lessons), db.select().from(improvements), db.select().from(apps), db.select().from(settings),
  ]);
  await log("info", "backup", "Backup exportado");
  return new Response(JSON.stringify({
    formato: "plan-b-backup-v2", versao: VERSION, exportadoEm: new Date().toISOString(),
    spaces: a, cards: b, links: c, attachments: d, transactions: e, workLogs: f, songs: g, calls: h,
    memories: i, panels: j, panelRows: k, chords: l, lessons: m, improvements: n, apps: o, settings: q,
  }, null, 1), {
    headers: {
      "content-type": "application/json",
      "content-disposition": `attachment; filename="plan-b-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
});

/** Importa um backup, criando registros novos (não apaga nada do que já existe). */
route("POST", "/api/import", async (req) => {
  const b = await body<any>(req);
  if (b?.formato !== "plan-b-backup-v2") throw new HttpError(400, "Arquivo não é um backup do Plan-B 2");
  const spaceMap = new Map<number, number>();
  const cardMap = new Map<number, number>();
  const panelMap = new Map<number, number>();
  const strip = (r: any) => { const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = r; return rest; };
  const dates = (r: any, keys: string[]) => { for (const k of keys) if (r[k]) r[k] = new Date(r[k]); return r; };
  const existingSpaces = await db.select().from(spaces);
  for (const s of b.spaces ?? []) {
    const same = existingSpaces.find((e) => e.name.toLowerCase() === String(s.name).toLowerCase());
    if (same) { spaceMap.set(s.id, same.id); continue; }
    const [row] = await db.insert(spaces).values(strip(s)).returning();
    spaceMap.set(s.id, row.id);
  }
  for (const c of b.cards ?? []) {
    const sid = spaceMap.get(c.spaceId);
    if (!sid) continue;
    const [row] = await db.insert(cards).values(dates({ ...strip(c), spaceId: sid }, ["dueAt"])).returning();
    cardMap.set(c.id, row.id);
  }
  const linkRows = (b.links ?? []).filter((l: any) => cardMap.has(l.fromId) && cardMap.has(l.toId))
    .map((l: any) => ({ fromId: cardMap.get(l.fromId)!, toId: cardMap.get(l.toId)!, label: l.label ?? "" }));
  if (linkRows.length) await db.insert(links).values(linkRows);
  const atts = (b.attachments ?? []).filter((x: any) => cardMap.has(x.cardId)).map((x: any) => ({ ...strip(x), cardId: cardMap.get(x.cardId)! }));
  if (atts.length) await db.insert(attachments).values(atts);
  const bulk = async (table: any, rows: any[], d: string[] = []) => { if (rows?.length) await db.insert(table).values(rows.map((r) => dates(strip(r), d))); };
  await bulk(transactions, b.transactions, ["date"]);
  await bulk(workLogs, b.workLogs, ["date"]);
  await bulk(songs, b.songs);
  await bulk(memories, b.memories);
  await bulk(chords, b.chords);
  await bulk(lessons, b.lessons);
  await bulk(improvements, b.improvements);
  await bulk(apps, b.apps);
  for (const st of b.settings ?? []) {
    if (st?.key) await db.insert(settings).values({ key: st.key, value: st.value }).onConflictDoNothing();
  }
  await bulk(calls, (b.calls ?? []).map((c: any) => ({ ...c, cardId: cardMap.get(c.cardId) ?? null })));
  const existingPanels = await db.select().from(panels);
  for (const p of b.panels ?? []) {
    const same = existingPanels.find((e) => e.name.toLowerCase() === String(p.name).toLowerCase());
    if (same) { panelMap.set(p.id, same.id); continue; }
    const [row] = await db.insert(panels).values(strip(p)).returning();
    panelMap.set(p.id, row.id);
  }
  const pr = (b.panelRows ?? []).filter((r: any) => panelMap.has(r.panelId)).map((r: any) => ({ ...strip(r), panelId: panelMap.get(r.panelId)! }));
  if (pr.length) await db.insert(panelRows).values(pr);
  await log("info", "backup", `Backup importado: ${cardMap.size} cartões em ${spaceMap.size} mapas`);
  return json({ ok: true, spaces: spaceMap.size, cards: cardMap.size });
});

export default async (req: Request, _ctx: Context) => {
  const url = new URL(req.url);
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = match(r.parts, url.pathname);
    if (!m) continue;
    try {
      return await r.handler(req, m, url);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      const e = err as Error;
      console.error(e);
      await log("erro", `api ${req.method} ${url.pathname}`, e.message, e.stack ?? "");
      return json({ error: "Erro interno: " + e.message }, 500);
    }
  }
  return json({ error: "Rota não encontrada" }, 404);
};

export const config: Config = {
  path: "/api/*",
  excludedPath: ["/api/chat", "/api/chat/*", "/api/nucleo-run"],
};
