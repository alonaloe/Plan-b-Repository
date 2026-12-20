import { pgTable, serial, text, timestamp, integer, real, boolean, jsonb, index, primaryKey } from "drizzle-orm/pg-core";

/** Espaços (mapas): pessoal, empresas, comunidades, projetos. */
export const spaces = pgTable("spaces", {
  id: serial().primaryKey(),
  name: text().notNull(),
  kind: text().notNull().default("projeto"),
  color: text().notNull().default("#e0a458"),
  description: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Cartões: notas, contatos, tarefas, eventos, documentos, ideias. Todos vivem num mapa. */
export const cards = pgTable(
  "cards",
  {
    id: serial().primaryKey(),
    spaceId: integer("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
    type: text().notNull().default("nota"),
    title: text().notNull(),
    body: text().notNull().default(""),
    data: jsonb().$type<Record<string, string>>().notNull().default({}),
    status: text().notNull().default("aberta"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    x: real().notNull().default(80),
    y: real().notNull().default(80),
    pinned: boolean().notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("cards_space_idx").on(t.spaceId), index("cards_type_idx").on(t.type)],
);

/** Conexões entre cartões. */
export const links = pgTable("links", {
  id: serial().primaryKey(),
  fromId: integer("from_id").notNull().references(() => cards.id, { onDelete: "cascade" }),
  toId: integer("to_id").notNull().references(() => cards.id, { onDelete: "cascade" }),
  label: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Anexos (o arquivo fica no Netlify Blobs). */
export const attachments = pgTable("attachments", {
  id: serial().primaryKey(),
  cardId: integer("card_id").notNull().references(() => cards.id, { onDelete: "cascade" }),
  blobKey: text("blob_key").notNull(),
  name: text().notNull(),
  mime: text().notNull().default("application/octet-stream"),
  size: integer().notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Finanças: valores em centavos. */
export const transactions = pgTable("transactions", {
  id: serial().primaryKey(),
  kind: text().notNull().default("saida"),
  amountCents: integer("amount_cents").notNull(),
  description: text().notNull(),
  category: text().notNull().default("Geral"),
  status: text().notNull().default("pago"),
  date: timestamp({ withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Trabalho: horas e pagamentos. */
export const workLogs = pgTable("work_logs", {
  id: serial().primaryKey(),
  date: timestamp({ withTimezone: true }).defaultNow().notNull(),
  hours: real().notNull(),
  rateCents: integer("rate_cents").notNull().default(0),
  client: text().notNull().default(""),
  note: text().notNull().default(""),
  paid: boolean().notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Música: cifras no formato [Acorde]letra. */
export const songs = pgTable("songs", {
  id: serial().primaryKey(),
  title: text().notNull(),
  artist: text().notNull().default(""),
  key: text().notNull().default(""),
  capo: integer().notNull().default(0),
  content: text().notNull().default(""),
  notes: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Registro de ligações. */
export const calls = pgTable("calls", {
  id: serial().primaryKey(),
  cardId: integer("card_id").references(() => cards.id, { onDelete: "set null" }),
  number: text().notNull(),
  name: text().notNull().default(""),
  notes: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Conversa com o Núcleo (IA). */
export const messages = pgTable("messages", {
  id: serial().primaryKey(),
  role: text().notNull(),
  content: text().notNull(),
  actions: jsonb().$type<Array<{ tool: string; summary: string }>>().notNull().default([]),
  /** Extras: anexos enviados, modelo usado, avaliação. */
  meta: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Memória permanente do Núcleo. */
export const memories = pgTable("memories", {
  id: serial().primaryKey(),
  text: text().notNull(),
  category: text().notNull().default("Geral"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Painéis personalizados (Studio): coleções com campos próprios. */
export const panels = pgTable("panels", {
  id: serial().primaryKey(),
  name: text().notNull(),
  icon: text().notNull().default("layout-grid"),
  description: text().notNull().default(""),
  fields: jsonb().$type<Array<{ key: string; label: string; type: string }>>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const panelRows = pgTable("panel_rows", {
  id: serial().primaryKey(),
  panelId: integer("panel_id").notNull().references(() => panels.id, { onDelete: "cascade" }),
  data: jsonb().$type<Record<string, string>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Diário do sistema: atividades e diagnósticos (erros). */
export const logs = pgTable("logs", {
  id: serial().primaryKey(),
  level: text().notNull().default("info"),
  source: text().notNull().default("sistema"),
  message: text().notNull(),
  detail: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Acordes criados pelo usuário. frets: 6 valores do Mi grave ao Mi agudo ("x" = abafada). */
export const chords = pgTable("chords", {
  id: serial().primaryKey(),
  name: text().notNull(),
  frets: text().notNull(),
  notes: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Lições: regras que o Núcleo aprendeu com correções e avaliações. Entram em toda conversa. */
export const lessons = pgTable("lessons", {
  id: serial().primaryKey(),
  text: text().notNull(),
  source: text().notNull().default("conversa"),
  active: boolean().notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Avaliações das respostas do Núcleo (👍 / 👎 + correção). */
export const feedback = pgTable("feedback", {
  id: serial().primaryKey(),
  messageId: integer("message_id").references(() => messages.id, { onDelete: "set null" }),
  rating: integer().notNull(),
  comment: text().notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Melhorias do sistema: ideias do José e sugestões que o Núcleo gera ao analisar o uso. */
export const improvements = pgTable("improvements", {
  id: serial().primaryKey(),
  title: text().notNull(),
  description: text().notNull().default(""),
  area: text().notNull().default("geral"),
  priority: text().notNull().default("media"),
  status: text().notNull().default("proposta"),
  source: text().notNull().default("nucleo"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Configurações do sistema (chave → valor). O Núcleo pode alterá-las. */
export const settings = pgTable("settings", {
  key: text().primaryKey(),
  value: jsonb().$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Apps: mini-programas em HTML criados pelo Núcleo, com histórico de versões. */
export const apps = pgTable("apps", {
  id: serial().primaryKey(),
  name: text().notNull(),
  description: text().notNull().default(""),
  icon: text().notNull().default("layout-grid"),
  html: text().notNull().default(""),
  state: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  versions: jsonb().$type<Array<{ html: string; at: string; note: string }>>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Uso diário por módulo e ferramenta: base para o Núcleo aprimorar o sistema. */
export const usage = pgTable(
  "usage",
  {
    day: text().notNull(),
    key: text().notNull(),
    count: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.key] })],
);
