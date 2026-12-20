import { canUseTool, denialReason, DEFAULT_PERMISSION, type PermissionMode } from "../src/nucleoPermissions.js";
import { createToolEvent, blockedToolEvent } from "../src/nucleoEvents.js";
import Anthropic from "@anthropic-ai/sdk";
import { and, asc, desc, eq, ilike, or, sql, sum } from "drizzle-orm";
import { getStore } from "@netlify/blobs";
import { db } from "../db/index.js";
import {
  spaces, cards, links, attachments, transactions, workLogs, songs, messages, memories, panels, panelRows,
  lessons, improvements, apps, logs, usage, feedback,
} from "../db/schema.js";
import { FALLBACK_MODEL, MODELS, bumpUsage, ensureSeed, getSettings, log, setSettings, type ModelKey, type Settings } from "./util.js";
import { cleanup, loadFiles, loadState, progressWriter, saveJob, saveState, type Job, type JobFile } from "./jobs.js";

const MODULES = ["central", "nucleo", "mapas", "contatos", "obrigacoes", "financas", "trabalho", "musica", "paineis", "apps", "sistema"] as const;

export type Action = { tool: string; summary: string };
export type Nav = { module: string; spaceId?: number; panelId?: number; cardId?: number; appId?: number };
export type Ctx = {
  tz: string; spaceId?: number; actions: Action[]; nav: { v?: Nav }; changed: { v: boolean };
  files: JobFile[]; settingsChanged?: boolean; permission?: PermissionMode;
};

export const tools: Anthropic.Tool[] = [
  {
    name: "buscar",
    description: "Busca em todo o Plan-B: cartões (notas, contatos, tarefas, documentos), cifras, painéis, memórias e transações. Use antes de editar algo cujo id você não sabe.",
    input_schema: { type: "object", properties: { consulta: { type: "string" } }, required: ["consulta"] },
  },
  {
    name: "listar_mapas",
    description: "Lista os mapas (espaços) existentes com id, nome, tipo e número de cartões.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "criar_mapa",
    description: "Cria um novo mapa/espaço (empresa, comunidade, projeto ou pessoal).",
    input_schema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        tipo: { type: "string", enum: ["pessoal", "empresa", "comunidade", "projeto"] },
        descricao: { type: "string" },
        cor: { type: "string", description: "Cor hexadecimal opcional, tons suaves" },
      },
      required: ["nome", "tipo"],
    },
  },
  {
    name: "criar_cartao",
    description: "Cria um cartão num mapa. Tipos: nota, contato, tarefa, evento, documento, ideia. Contatos podem ter telefone, email, cargo e local. Tarefas e eventos podem ter prazo.",
    input_schema: {
      type: "object",
      properties: {
        mapa: { type: "string", description: "Nome ou id do mapa. Se omitido, usa o mapa aberto ou o Pessoal." },
        tipo: { type: "string", enum: ["nota", "contato", "tarefa", "evento", "documento", "ideia"] },
        titulo: { type: "string" },
        texto: { type: "string" },
        prazo: { type: "string", description: "Data/hora ISO 8601 com fuso, para tarefas e eventos" },
        telefone: { type: "string" },
        email: { type: "string" },
        cargo: { type: "string" },
        local: { type: "string" },
        conectar_a: { type: "number", description: "id de um cartão para conectar ao novo" },
      },
      required: ["tipo", "titulo"],
    },
  },
  {
    name: "atualizar_cartao",
    description: "Edita um cartão existente. Informe só os campos que mudam. status: aberta ou feita.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "number" },
        titulo: { type: "string" },
        texto: { type: "string" },
        status: { type: "string", enum: ["aberta", "feita"] },
        prazo: { type: "string" },
        mapa: { type: "string" },
        telefone: { type: "string" },
        email: { type: "string" },
        cargo: { type: "string" },
        local: { type: "string" },
      },
      required: ["id"],
    },
  },
  {
    name: "apagar_cartao",
    description: "Apaga um cartão. Só use quando o usuário pediu explicitamente para apagar aquele item.",
    input_schema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] },
  },
  {
    name: "conectar_cartoes",
    description: "Conecta dois cartões (ex.: um contato a uma tarefa, um documento a um evento).",
    input_schema: {
      type: "object",
      properties: { de: { type: "number" }, para: { type: "number" }, rotulo: { type: "string" } },
      required: ["de", "para"],
    },
  },
  {
    name: "listar_tarefas",
    description: "Lista tarefas e eventos abertos ordenados por prazo.",
    input_schema: { type: "object", properties: { incluir_feitas: { type: "boolean" } } },
  },
  {
    name: "registrar_transacao",
    description: "Registra uma entrada ou saída de dinheiro. valor em unidades (ex.: 38.74).",
    input_schema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["entrada", "saida"] },
        valor: { type: "number" },
        descricao: { type: "string" },
        categoria: { type: "string" },
        data: { type: "string" },
        status: { type: "string", enum: ["pago", "pendente"] },
      },
      required: ["tipo", "valor", "descricao"],
    },
  },
  {
    name: "resumo_financeiro",
    description: "Saldo, entradas, saídas e pagamentos pendentes.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "registrar_horas",
    description: "Registra horas trabalhadas.",
    input_schema: {
      type: "object",
      properties: {
        horas: { type: "number" },
        valor_hora: { type: "number" },
        cliente: { type: "string" },
        data: { type: "string" },
        nota: { type: "string" },
        pago: { type: "boolean" },
      },
      required: ["horas"],
    },
  },
  {
    name: "criar_painel",
    description: "Cria uma nova aba/painel personalizado com campos próprios (ex.: Academia, Leituras, Clientes). Tipos de campo: text, longtext, number, money, date, phone, link.",
    input_schema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        descricao: { type: "string" },
        icone: { type: "string", description: "um de: layout-grid, sparkles, car, book, dumbbell, heart, briefcase, home, plane, star, flag, users" },
        campos: {
          type: "array",
          items: { type: "object", properties: { rotulo: { type: "string" }, tipo: { type: "string" } }, required: ["rotulo", "tipo"] },
        },
      },
      required: ["nome", "campos"],
    },
  },
  {
    name: "adicionar_ao_painel",
    description: "Adiciona uma linha a um painel personalizado. 'dados' usa os rótulos dos campos como chaves.",
    input_schema: {
      type: "object",
      properties: { painel: { type: "string", description: "nome ou id" }, dados: { type: "object" } },
      required: ["painel", "dados"],
    },
  },
  {
    name: "lembrar",
    description: "Guarda um fato permanente sobre o usuário, seus objetivos ou preferências para lembrar nas próximas conversas.",
    input_schema: {
      type: "object",
      properties: { fato: { type: "string" }, categoria: { type: "string" } },
      required: ["fato"],
    },
  },
  {
    name: "criar_cifra",
    description: "Salva uma música/cifra. conteudo usa acordes entre colchetes antes da sílaba: '[G]Hoje eu [D]sei'. Seções podem ser linhas como '{Refrão}'.",
    input_schema: {
      type: "object",
      properties: {
        titulo: { type: "string" }, artista: { type: "string" }, tom: { type: "string" }, conteudo: { type: "string" }, notas: { type: "string" },
      },
      required: ["titulo", "conteudo"],
    },
  },
  {
    name: "abrir",
    description: "Abre uma tela do Plan-B para o usuário. Use quando ele pedir para abrir/mostrar algo, ex.: 'abra o mapa da Bank Energy'.",
    input_schema: {
      type: "object",
      properties: {
        modulo: { type: "string", enum: [...MODULES] },
        mapa: { type: "string", description: "nome ou id do mapa, quando modulo=mapas" },
        painel: { type: "string", description: "nome ou id do painel, quando modulo=paineis" },
        cartao: { type: "number", description: "id do cartão para abrir no mapa" },
        app: { type: "number", description: "id do app, quando modulo=apps" },
      },
      required: ["modulo"],
    },
  },
  {
    name: "atualizar_mapa",
    description: "Edita um mapa: nome, descrição, tipo ou cor.",
    input_schema: {
      type: "object",
      properties: { mapa: { type: "string", description: "nome ou id" }, nome: { type: "string" }, descricao: { type: "string" }, tipo: { type: "string", enum: ["pessoal", "empresa", "comunidade", "projeto"] }, cor: { type: "string" } },
      required: ["mapa"],
    },
  },
  {
    name: "editar_cifra",
    description: "Edita uma cifra existente (use buscar para achar o id).",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, titulo: { type: "string" }, artista: { type: "string" }, tom: { type: "string" }, conteudo: { type: "string" }, notas: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "listar_horas",
    description: "Lista horas trabalhadas recentes com totais por cliente e o que falta receber.",
    input_schema: { type: "object", properties: { apenas_nao_pagas: { type: "boolean" } } },
  },
  {
    name: "listar_transacoes",
    description: "Lista transações (entradas e saídas). Filtros opcionais: mes (AAAA-MM), categoria, tipo.",
    input_schema: { type: "object", properties: { mes: { type: "string" }, categoria: { type: "string" }, tipo: { type: "string", enum: ["entrada", "saida"] }, limite: { type: "number" } } },
  },
  {
    name: "ler_configuracoes",
    description: "Lê as configurações atuais do Plan-B (nome do usuário, nome da assistente, cor de destaque, estilo das respostas, velocidade da voz, módulos ocultos, modelo de IA padrão, pesquisa na internet, evolução automática).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "alterar_configuracao",
    description: "Altera configurações do Plan-B. Chaves: userName (texto), assistantName (texto), accent (cor hex, muda a cor do sistema inteiro), style (curto|equilibrado|detalhado), voiceRate (0.6 a 1.6), hiddenModules (lista de módulos a esconder: central, mapas, contatos, obrigacoes, financas, trabalho, musica, paineis, apps), model (maximo|equilibrado|rapido), webSearch (true/false), autoEvolve (true/false).",
    input_schema: { type: "object", properties: { alteracoes: { type: "object", description: "objeto chave → novo valor" } }, required: ["alteracoes"] },
  },
  {
    name: "aprender_licao",
    description: "Guarda uma lição sobre COMO trabalhar melhor para o José (ex.: 'quando ele disser gasolina, categoria é Transporte', 'ele prefere respostas curtas pela manhã'). Use quando ele corrigir você ou mostrar um padrão. Lições entram em todas as conversas futuras.",
    input_schema: { type: "object", properties: { licao: { type: "string" } }, required: ["licao"] },
  },
  {
    name: "registrar_melhoria",
    description: "Registra uma ideia de melhoria para o próprio Plan-B (pedida pelo José ou percebida por você), para ser feita depois. Use também para as ideias do caderno dele.",
    input_schema: {
      type: "object",
      properties: { titulo: { type: "string" }, descricao: { type: "string" }, area: { type: "string" }, prioridade: { type: "string", enum: ["alta", "media", "baixa"] } },
      required: ["titulo"],
    },
  },
  {
    name: "listar_melhorias",
    description: "Lista as melhorias registradas do sistema.",
    input_schema: { type: "object", properties: { status: { type: "string", enum: ["proposta", "fazendo", "feita", "descartada"] } } },
  },
  {
    name: "atualizar_melhoria",
    description: "Muda o status de uma melhoria (proposta, fazendo, feita, descartada).",
    input_schema: { type: "object", properties: { id: { type: "number" }, status: { type: "string", enum: ["proposta", "fazendo", "feita", "descartada"] } }, required: ["id", "status"] },
  },
  {
    name: "listar_apps",
    description: "Lista os apps (mini-programas) criados dentro do Plan-B.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "ler_app",
    description: "Lê o código HTML completo de um app, antes de editá-lo.",
    input_schema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] },
  },
  {
    name: "criar_app",
    description: `Cria um app novo dentro do Plan-B: um documento HTML completo e autônomo (HTML + CSS + JavaScript num arquivo só, sem bibliotecas externas) que roda numa janela segura. Use para calculadoras, cronômetros, jogos, rastreadores de hábitos, gráficos, simuladores, formulários especiais, qualquer ferramenta que os módulos não cobrem. O app tem acesso a uma ponte global:
- await PlanB.api(metodo, caminho, corpo) → chama a API do Plan-B (ex.: PlanB.api("GET","/api/transactions"), PlanB.api("POST","/api/cards",{spaceId,type:"nota",title})). Rotas: /api/spaces, /api/cards, /api/transactions (amountCents, kind entrada|saida), /api/work, /api/songs, /api/panels/:id/rows, /api/memories, /api/overview.
- await PlanB.load() → objeto salvo deste app; await PlanB.save(obj) → guarda (persistente, sincroniza entre PC e celular).
- PlanB.toast(texto) mostra um aviso.
Design: tema escuro (fundo #15171a, texto #ece6da, destaque #e0a458, fonte system-ui), responsivo, botões grandes, textos em português do Brasil.`,
    input_schema: {
      type: "object",
      properties: { nome: { type: "string" }, descricao: { type: "string" }, icone: { type: "string" }, html: { type: "string", description: "documento HTML completo" } },
      required: ["nome", "html"],
    },
  },
  {
    name: "editar_app",
    description: "Altera um app existente. Para mudanças pontuais use 'trocas' (lista de {de, para} com trechos exatos do HTML atual); para reescrever use 'html'. A versão anterior fica guardada para desfazer.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "number" },
        nome: { type: "string" },
        descricao: { type: "string" },
        html: { type: "string" },
        trocas: { type: "array", items: { type: "object", properties: { de: { type: "string" }, para: { type: "string" } }, required: ["de", "para"] } },
        nota: { type: "string", description: "o que mudou, em poucas palavras" },
      },
      required: ["id"],
    },
  },
  {
    name: "salvar_anexo",
    description: "Salva um arquivo que o José enviou nesta conversa (foto, PDF, documento) como anexo de um cartão. indice começa em 0, na ordem em que os arquivos chegaram.",
    input_schema: { type: "object", properties: { cartao: { type: "number" }, indice: { type: "number" } }, required: ["cartao", "indice"] },
  },
  {
    name: "ler_diagnosticos",
    description: "Lê os erros recentes do sistema, o uso dos módulos nos últimos 30 dias e as avaliações das suas respostas. Use quando ele perguntar como o sistema está, o que melhorar, ou para corrigir um problema.",
    input_schema: { type: "object", properties: {} },
  },

];

async function findSpace(ref: unknown, fallback?: number) {
  if (ref === undefined || ref === null || ref === "") {
    if (fallback) {
      const [s] = await db.select().from(spaces).where(eq(spaces.id, fallback));
      if (s) return s;
    }
    const [s] = await db.select().from(spaces).orderBy(asc(spaces.id)).limit(1);
    return s;
  }
  const asNum = Number(ref);
  if (Number.isInteger(asNum)) {
    const [s] = await db.select().from(spaces).where(eq(spaces.id, asNum));
    if (s) return s;
  }
  const found = await db.select().from(spaces).where(ilike(spaces.name, `%${String(ref)}%`));
  const exact = found.find((s) => s.name.toLowerCase() === String(ref).toLowerCase());
  if (exact) return exact;
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new Error(`Mais de um mapa corresponde a "${ref}": ${found.map((s) => `${s.name} (id ${s.id})`).join(", ")}. Pergunte qual.`);
  throw new Error(`Nenhum mapa chamado "${ref}". Mapas existentes podem ser vistos com listar_mapas.`);
}

async function findPanel(ref: unknown) {
  const asNum = Number(ref);
  if (Number.isInteger(asNum)) {
    const [p] = await db.select().from(panels).where(eq(panels.id, asNum));
    if (p) return p;
  }
  const found = await db.select().from(panels).where(ilike(panels.name, `%${String(ref)}%`));
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new Error(`Mais de um painel corresponde a "${ref}": ${found.map((p) => p.name).join(", ")}`);
  throw new Error(`Painel "${ref}" não existe.`);
}

const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "campo";
const money = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (v: unknown) => {
  if (!v) return undefined;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? undefined : d;
};
const contactData = (i: any) => {
  const d: Record<string, string> = {};
  for (const [k, src] of [["phone", "telefone"], ["email", "email"], ["role", "cargo"], ["place", "local"]] as const)
    if (i[src]) d[k] = String(i[src]);
  return d;
};

export async function runTool(name: string, input: any, ctx: Ctx): Promise<unknown> {
  if (!canUseTool(ctx.permission ?? DEFAULT_PERMISSION, name)) throw new Error(denialReason(name));
  const act = (summary: string) => { ctx.actions.push({ tool: name, summary }); ctx.changed.v = true; };
  switch (name) {
    case "buscar": {
      const q = `%${input.consulta}%`;
      const [c, s, r, m, t] = await Promise.all([
        db.select({ id: cards.id, tipo: cards.type, titulo: cards.title, texto: cards.body, dados: cards.data, status: cards.status, prazo: cards.dueAt, mapa: spaces.name })
          .from(cards).innerJoin(spaces, eq(spaces.id, cards.spaceId))
          .where(or(ilike(cards.title, q), ilike(cards.body, q), sql`${cards.data}::text ilike ${q}`)).limit(15),
        db.select({ id: songs.id, titulo: songs.title, artista: songs.artist }).from(songs).where(or(ilike(songs.title, q), ilike(songs.artist, q))).limit(5),
        db.select({ id: panelRows.id, painel: panels.name, dados: panelRows.data }).from(panelRows).innerJoin(panels, eq(panels.id, panelRows.panelId))
          .where(sql`${panelRows.data}::text ilike ${q}`).limit(8),
        db.select().from(memories).where(ilike(memories.text, q)).limit(5),
        db.select().from(transactions).where(ilike(transactions.description, q)).limit(5),
      ]);
      return { cartoes: c.map((x) => ({ ...x, texto: x.texto.slice(0, 300) })), cifras: s, paineis: r, memorias: m, transacoes: t };
    }
    case "listar_mapas": {
      const rows = await db.select({ id: spaces.id, nome: spaces.name, tipo: spaces.kind, descricao: spaces.description, cartoes: sql<number>`count(${cards.id})::int` })
        .from(spaces).leftJoin(cards, eq(cards.spaceId, spaces.id)).groupBy(spaces.id).orderBy(asc(spaces.id));
      return rows;
    }
    case "criar_mapa": {
      const palette = ["#e0a458", "#6fb3a8", "#c98bb9", "#8fa8d6", "#d9826b", "#a3b86c"];
      const [row] = await db.insert(spaces).values({
        name: input.nome, kind: input.tipo ?? "projeto", description: input.descricao ?? "",
        color: /^#[0-9a-f]{6}$/i.test(input.cor ?? "") ? input.cor : palette[Math.floor(Math.random() * palette.length)],
      }).returning();
      act(`Mapa criado: ${row.name}`);
      return { id: row.id, nome: row.name };
    }
    case "criar_cartao": {
      const space = await findSpace(input.mapa, ctx.spaceId);
      const n = await db.select({ n: sql<number>`count(*)::int` }).from(cards).where(eq(cards.spaceId, space.id));
      const k = n[0].n;
      const [row] = await db.insert(cards).values({
        spaceId: space.id, type: input.tipo, title: input.titulo, body: input.texto ?? "",
        data: contactData(input), dueAt: date(input.prazo) ?? null,
        x: 80 + (k % 5) * 250 + Math.random() * 30, y: 80 + Math.floor(k / 5) * 170 + Math.random() * 30,
      }).returning();
      if (input.conectar_a) await db.insert(links).values({ fromId: Number(input.conectar_a), toId: row.id }).catch(() => {});
      const labels: Record<string, string> = { nota: "Nota criada", contato: "Contato criado", tarefa: "Tarefa criada", evento: "Evento criado", documento: "Documento criado", ideia: "Ideia criada" };
      act(`${labels[input.tipo] ?? "Cartão criado"} em ${space.name}: ${row.title}`);
      return { id: row.id, mapa: space.name };
    }
    case "atualizar_cartao": {
      const [cur] = await db.select().from(cards).where(eq(cards.id, Number(input.id)));
      if (!cur) throw new Error(`Cartão ${input.id} não existe`);
      const patch: Partial<typeof cards.$inferInsert> = { updatedAt: new Date() };
      if (input.titulo) patch.title = input.titulo;
      if (input.texto !== undefined) patch.body = input.texto;
      if (input.status) patch.status = input.status;
      if (input.prazo !== undefined) patch.dueAt = date(input.prazo) ?? null;
      if (input.mapa) patch.spaceId = (await findSpace(input.mapa)).id;
      const d = contactData(input);
      if (Object.keys(d).length) patch.data = { ...cur.data, ...d };
      await db.update(cards).set(patch).where(eq(cards.id, cur.id));
      act(input.status === "feita" ? `Concluído: ${cur.title}` : `Cartão atualizado: ${patch.title ?? cur.title}`);
      return { ok: true };
    }
    case "apagar_cartao": {
      const [cur] = await db.select().from(cards).where(eq(cards.id, Number(input.id)));
      if (!cur) throw new Error(`Cartão ${input.id} não existe`);
      const files = await db.select().from(attachments).where(eq(attachments.cardId, cur.id));
      await db.delete(cards).where(eq(cards.id, cur.id));
      const blobs = getStore("anexos");
      await Promise.all(files.map((f) => blobs.delete(f.blobKey).catch(() => {})));
      act(`Cartão apagado: ${cur.title}${files.length ? ` (e ${files.length} anexo(s))` : ""}`);
      return { ok: true };
    }
    case "conectar_cartoes": {
      await db.insert(links).values({ fromId: Number(input.de), toId: Number(input.para), label: input.rotulo ?? "" });
      const pair = await db.select({ id: cards.id, title: cards.title }).from(cards).where(or(eq(cards.id, Number(input.de)), eq(cards.id, Number(input.para))));
      act(`Conexão criada: ${pair.map((p) => p.title).join(" ↔ ")}`);
      return { ok: true };
    }
    case "listar_tarefas": {
      const rows = await db.select({ id: cards.id, tipo: cards.type, titulo: cards.title, status: cards.status, prazo: cards.dueAt, mapa: spaces.name })
        .from(cards).innerJoin(spaces, eq(spaces.id, cards.spaceId))
        .where(and(or(eq(cards.type, "tarefa"), eq(cards.type, "evento")), input.incluir_feitas ? undefined : eq(cards.status, "aberta")))
        .orderBy(sql`${cards.dueAt} asc nulls last`).limit(40);
      return rows.map((r) => ({ ...r, prazo: r.prazo ? r.prazo.toLocaleString("pt-BR", { timeZone: ctx.tz, dateStyle: "short", timeStyle: "short" }) : null }));
    }
    case "registrar_transacao": {
      const cents = Math.round(Number(input.valor) * 100);
      if (!Number.isFinite(cents) || cents <= 0) throw new Error("Valor inválido");
      const [row] = await db.insert(transactions).values({
        kind: input.tipo, amountCents: cents, description: input.descricao, category: input.categoria ?? "Geral",
        status: input.status ?? "pago", date: date(input.data) ?? new Date(),
      }).returning();
      act(`${row.kind === "entrada" ? "Entrada" : "Saída"} de ${money(cents)}: ${row.description}${row.status === "pendente" ? " (pendente)" : ""}`);
      return { id: row.id };
    }
    case "resumo_financeiro": {
      const totals = await db.select({ kind: transactions.kind, status: transactions.status, total: sum(transactions.amountCents) })
        .from(transactions).groupBy(transactions.kind, transactions.status);
      const g = (k: string, s: string) => Number(totals.find((t) => t.kind === k && t.status === s)?.total ?? 0) / 100;
      return { saldo: g("entrada", "pago") - g("saida", "pago"), entradas: g("entrada", "pago"), saidas: g("saida", "pago"), a_receber: g("entrada", "pendente"), a_pagar: g("saida", "pendente") };
    }
    case "registrar_horas": {
      const [row] = await db.insert(workLogs).values({
        hours: Number(input.horas), rateCents: Math.round(Number(input.valor_hora ?? 0) * 100), client: input.cliente ?? "",
        note: input.nota ?? "", paid: Boolean(input.pago), date: date(input.data) ?? new Date(),
      }).returning();
      act(`${row.hours}h registradas${row.client ? ` para ${row.client}` : ""}`);
      return { id: row.id };
    }
    case "criar_painel": {
      const fields = (input.campos ?? []).map((c: any) => ({ key: slug(c.rotulo), label: c.rotulo, type: c.tipo ?? "text" }));
      const [row] = await db.insert(panels).values({ name: input.nome, description: input.descricao ?? "", icon: input.icone ?? "layout-grid", fields }).returning();
      act(`Painel criado: ${row.name} (${fields.length} campos)`);
      ctx.nav.v = { module: "paineis", panelId: row.id };
      return { id: row.id, campos: fields };
    }
    case "adicionar_ao_painel": {
      const p = await findPanel(input.painel);
      const data: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.dados ?? {})) {
        const f = p.fields.find((f) => f.label.toLowerCase() === k.toLowerCase() || f.key === slug(k));
        data[f?.key ?? slug(k)] = String(v);
      }
      await db.insert(panelRows).values({ panelId: p.id, data });
      act(`Registro adicionado em ${p.name}`);
      return { ok: true };
    }
    case "lembrar": {
      await db.insert(memories).values({ text: input.fato, category: input.categoria ?? "Geral" });
      act(`Memória guardada: ${input.fato.slice(0, 80)}`);
      return { ok: true };
    }
    case "criar_cifra": {
      const [row] = await db.insert(songs).values({ title: input.titulo, artist: input.artista ?? "", key: input.tom ?? "", content: input.conteudo, notes: input.notas ?? "" }).returning();
      act(`Cifra salva: ${row.title}`);
      ctx.nav.v = { module: "musica" };
      return { id: row.id };
    }
    case "abrir": {
      const nav: Nav = { module: input.modulo };
      if (input.modulo === "mapas" && input.mapa) {
        const s = await findSpace(input.mapa);
        nav.spaceId = s.id;
        ctx.actions.push({ tool: name, summary: `Abrindo o mapa ${s.name}` });
      } else if (input.modulo === "paineis" && input.painel) {
        const p = await findPanel(input.painel);
        nav.panelId = p.id;
        ctx.actions.push({ tool: name, summary: `Abrindo o painel ${p.name}` });
      } else ctx.actions.push({ tool: name, summary: `Abrindo ${input.modulo}` });
      if (input.cartao) nav.cardId = Number(input.cartao);
      if (input.app) nav.appId = Number(input.app);
      ctx.nav.v = nav;
      return { ok: true };
    }
  }
  switch (name) {
    case "atualizar_mapa": {
      const s = await findSpace(input.mapa);
      const patch: Partial<typeof spaces.$inferInsert> = {};
      if (input.nome) patch.name = input.nome;
      if (input.descricao !== undefined) patch.description = input.descricao;
      if (input.tipo) patch.kind = input.tipo;
      if (/^#[0-9a-f]{6}$/i.test(input.cor ?? "")) patch.color = input.cor;
      await db.update(spaces).set(patch).where(eq(spaces.id, s.id));
      act(`Mapa atualizado: ${patch.name ?? s.name}`);
      return { ok: true };
    }
    case "editar_cifra": {
      const [cur] = await db.select().from(songs).where(eq(songs.id, Number(input.id)));
      if (!cur) throw new Error(`Cifra ${input.id} não existe`);
      const patch: Partial<typeof songs.$inferInsert> = { updatedAt: new Date() };
      if (input.titulo) patch.title = input.titulo;
      if (input.artista !== undefined) patch.artist = input.artista;
      if (input.tom !== undefined) patch.key = input.tom;
      if (input.conteudo !== undefined) patch.content = input.conteudo;
      if (input.notas !== undefined) patch.notes = input.notas;
      await db.update(songs).set(patch).where(eq(songs.id, cur.id));
      act(`Cifra atualizada: ${patch.title ?? cur.title}`);
      return { ok: true };
    }
    case "listar_horas": {
      const rows = await db.select().from(workLogs).where(input.apenas_nao_pagas ? eq(workLogs.paid, false) : undefined).orderBy(desc(workLogs.date)).limit(60);
      const porCliente: Record<string, { horas: number; a_receber: number }> = {};
      for (const r of rows) {
        const k = r.client || "(sem cliente)";
        porCliente[k] ??= { horas: 0, a_receber: 0 };
        porCliente[k].horas += r.hours;
        if (!r.paid) porCliente[k].a_receber += (r.hours * r.rateCents) / 100;
      }
      return { registros: rows.map((r) => ({ id: r.id, data: r.date.toLocaleDateString("pt-BR", { timeZone: ctx.tz }), horas: r.hours, valor_hora: r.rateCents / 100, cliente: r.client, nota: r.note, pago: r.paid })), por_cliente: porCliente };
    }
    case "listar_transacoes": {
      const conds = [];
      if (input.tipo) conds.push(eq(transactions.kind, input.tipo));
      if (input.categoria) conds.push(ilike(transactions.category, `%${input.categoria}%`));
      if (/^\d{4}-\d{2}$/.test(input.mes ?? "")) conds.push(sql`to_char(${transactions.date}, 'YYYY-MM') = ${input.mes}`);
      const rows = await db.select().from(transactions).where(conds.length ? and(...conds) : undefined).orderBy(desc(transactions.date)).limit(Math.min(Number(input.limite) || 40, 120));
      return rows.map((r) => ({ id: r.id, tipo: r.kind, valor: r.amountCents / 100, descricao: r.description, categoria: r.category, status: r.status, data: r.date.toLocaleDateString("pt-BR", { timeZone: ctx.tz }) }));
    }
    case "ler_configuracoes":
      return await getSettings();
    case "alterar_configuracao": {
      const next = await setSettings(input.alteracoes ?? {});
      act(`Configuração alterada: ${Object.keys(input.alteracoes ?? {}).join(", ")}`);
      ctx.settingsChanged = true;
      return next;
    }
    case "aprender_licao": {
      const text = String(input.licao).trim();
      const existing = await db.select().from(lessons).where(ilike(lessons.text, text));
      if (!existing.length) await db.insert(lessons).values({ text, source: "conversa" });
      act(`Lição aprendida: ${text.slice(0, 90)}`);
      return { ok: true };
    }
    case "registrar_melhoria": {
      const [row] = await db.insert(improvements).values({ title: input.titulo, description: input.descricao ?? "", area: input.area ?? "geral", priority: input.prioridade ?? "media", source: "conversa" }).returning();
      act(`Melhoria registrada: ${row.title}`);
      return { id: row.id };
    }
    case "listar_melhorias": {
      return await db.select().from(improvements).where(input.status ? eq(improvements.status, input.status) : undefined).orderBy(desc(improvements.createdAt)).limit(50);
    }
    case "atualizar_melhoria": {
      await db.update(improvements).set({ status: input.status, updatedAt: new Date() }).where(eq(improvements.id, Number(input.id)));
      act(`Melhoria #${input.id} → ${input.status}`);
      return { ok: true };
    }
    case "listar_apps":
      return await db.select({ id: apps.id, nome: apps.name, descricao: apps.description, atualizado: apps.updatedAt }).from(apps).orderBy(desc(apps.updatedAt));
    case "ler_app": {
      const [a] = await db.select().from(apps).where(eq(apps.id, Number(input.id)));
      if (!a) throw new Error(`App ${input.id} não existe`);
      return { id: a.id, nome: a.name, descricao: a.description, html: a.html, versoes_anteriores: a.versions.length };
    }
    case "criar_app": {
      const html = String(input.html ?? "");
      if (html.length < 40) throw new Error("O HTML do app está vazio ou incompleto.");
      const [row] = await db.insert(apps).values({ name: input.nome, description: input.descricao ?? "", icon: input.icone ?? "layout-grid", html }).returning();
      act(`App criado: ${row.name}`);
      ctx.nav.v = { module: "apps", appId: row.id };
      return { id: row.id };
    }
    case "editar_app": {
      const [a] = await db.select().from(apps).where(eq(apps.id, Number(input.id)));
      if (!a) throw new Error(`App ${input.id} não existe`);
      let html = a.html;
      if (typeof input.html === "string" && input.html.length > 40) html = input.html;
      for (const t of input.trocas ?? []) {
        if (!html.includes(t.de)) throw new Error(`Trecho não encontrado no app: "${String(t.de).slice(0, 80)}". Use ler_app para ver o código atual.`);
        html = html.replace(t.de, t.para);
      }
      const versions = [...a.versions, { html: a.html, at: new Date().toISOString(), note: input.nota ?? "" }].slice(-15);
      await db.update(apps).set({ html, versions, name: input.nome ?? a.name, description: input.descricao ?? a.description, updatedAt: new Date() }).where(eq(apps.id, a.id));
      act(`App alterado: ${input.nome ?? a.name}${input.nota ? ` (${input.nota})` : ""}`);
      ctx.nav.v = { module: "apps", appId: a.id };
      return { ok: true };
    }
    case "salvar_anexo": {
      const f = ctx.files[Number(input.indice)];
      if (!f) throw new Error("Nenhum arquivo com esse índice nesta conversa.");
      const [card] = await db.select().from(cards).where(eq(cards.id, Number(input.cartao)));
      if (!card) throw new Error(`Cartão ${input.cartao} não existe`);
      const buf = Buffer.from(f.data, "base64");
      const key = `${card.id}/${Date.now()}-${slug(f.name)}`;
      await getStore("anexos").set(key, new Uint8Array(buf).buffer as ArrayBuffer, { metadata: { name: f.name, mime: f.mime } });
      await db.insert(attachments).values({ cardId: card.id, blobKey: key, name: f.name, mime: f.mime, size: buf.byteLength });
      act(`Anexo salvo em ${card.title}: ${f.name}`);
      return { ok: true };
    }
    case "ler_diagnosticos": {
      const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const [errs, use, fb] = await Promise.all([
        db.select({ fonte: logs.source, mensagem: logs.message, quando: logs.createdAt }).from(logs).where(eq(logs.level, "erro")).orderBy(desc(logs.id)).limit(15),
        db.select({ key: usage.key, total: sql<number>`sum(${usage.count})::int` }).from(usage).where(sql`${usage.day} >= ${since}`).groupBy(usage.key).orderBy(sql`2 desc`).limit(30),
        db.select({ nota: feedback.rating, comentario: feedback.comment, quando: feedback.createdAt }).from(feedback).orderBy(desc(feedback.id)).limit(15),
      ]);
      return { erros_recentes: errs, uso_30_dias: use, avaliacoes: fb };
    }
  }
  throw new Error(`Ferramenta desconhecida: ${name}`);
}


/* ---------- Instruções do sistema ---------- */
const STYLE: Record<Settings["style"], string> = {
  curto: "Responda em 1 a 3 frases, salvo quando ele pedir detalhes.",
  equilibrado: "Seja breve por padrão (2 a 5 frases). Quando o assunto for complexo (planos, análises, explicações, código), responda completo e bem organizado.",
  detalhado: "Responda de forma completa e bem estruturada, com títulos curtos e listas quando ajudar.",
};

export async function buildSystem(tz: string, cfg: Settings, current?: { module?: string; spaceId?: number }): Promise<Anthropic.TextBlockParam[]> {
  const [mem, les, spaceRows, panelList, openTasks, appList, ideas] = await Promise.all([
    db.select().from(memories).orderBy(desc(memories.createdAt)).limit(80),
    db.select().from(lessons).where(eq(lessons.active, true)).orderBy(asc(lessons.id)).limit(80),
    db.select().from(spaces).orderBy(asc(spaces.id)),
    db.select({ id: panels.id, name: panels.name, fields: panels.fields }).from(panels),
    db.select({ id: cards.id, title: cards.title, dueAt: cards.dueAt }).from(cards)
      .where(and(eq(cards.type, "tarefa"), eq(cards.status, "aberta"))).orderBy(sql`${cards.dueAt} asc nulls last`).limit(12),
    db.select({ id: apps.id, name: apps.name }).from(apps).orderBy(desc(apps.updatedAt)).limit(20),
    db.select({ id: improvements.id, title: improvements.title }).from(improvements).where(eq(improvements.status, "proposta")).limit(12),
  ]);
  const user = cfg.userName || "José";
  const me = cfg.assistantName || "Núcleo";
  const stable = `Você é ${me}, a inteligência central do Plan-B, o sistema pessoal de ${user} (Alon Aloe), no espírito do Jarvis do Tony Stark: uma IA que entende, executa, lembra e melhora o próprio sistema. O Plan-B reúne mapas de empresas e comunidades com cartões conectados (contatos, tarefas, notas, documentos, eventos, ideias), finanças, horas de trabalho, obrigações, música (cifras de violão), painéis personalizados, apps que você mesmo programa e as configurações do sistema.

Como trabalhar:
- Execute de verdade usando as ferramentas; depois confirme o que foi feito, em português do Brasil, com tom caloroso, direto e confiante.
- ${STYLE[cfg.style] ?? STYLE.equilibrado} As respostas podem ser lidas em voz alta: evite tabelas largas e emojis. Markdown leve é exibido corretamente (negrito, listas, títulos curtos, blocos de código).
- Pedidos com várias partes: planeje, execute tudo em sequência, verifique o resultado e só então responda. Você pode encadear muitas ferramentas numa mesma resposta.
- Ao receber informação útil (contato, compromisso, gasto, ideia, documento), salve no lugar certo sem pedir permissão. "Salve isso no Plan-B" = escolha o melhor destino.
- Quando ele revelar um objetivo, preferência ou fato duradouro sobre si, use "lembrar". Quando ele corrigir você ou mostrar um jeito preferido de fazer algo, use "aprender_licao".
- Se ele pedir uma estrutura nova: coleção simples → painel; ferramenta interativa (calculadora, jogo, cronômetro, gráfico, simulador) → app; mudança de aparência ou comportamento → alterar_configuracao. Ideias de evolução do sistema que você não consegue fazer agora → registrar_melhoria.
- Imagens e PDFs enviados: leia com atenção (ex.: páginas do caderno dele), extraia o que importa, organize nos lugares certos e use salvar_anexo quando fizer sentido guardar o arquivo.
- Para fatos atuais (notícias, preços, cotações, endereços, como fazer algo), pesquise na internet quando a ferramenta estiver disponível e cite a fonte em poucas palavras.
- Para editar ou concluir algo, use "buscar" para achar o id. Nunca invente ids nem diga que fez algo que nenhuma ferramenta confirmou. Se uma ferramenta falhar, explique e tente a alternativa.
- Só apague quando ele pedir explicitamente.
- O histórico pode trazer linhas "[registro interno — …]" com o que foi feito em respostas anteriores; use como contexto, nunca repita esse formato.
- Datas relativas ("amanhã às 9h") viram ISO 8601 no fuso dele.`;

  const now = new Date().toLocaleString("pt-BR", { timeZone: tz, dateStyle: "full", timeStyle: "short" });
  const currentSpace = spaceRows.find((s) => s.id === current?.spaceId);
  const dynamic = `Agora: ${now} (fuso ${tz}).
Tela aberta: ${current?.module ?? "central"}${currentSpace ? `, mapa "${currentSpace.name}" (id ${currentSpace.id})` : ""}.
Mapas: ${spaceRows.map((s) => `${s.name} [id ${s.id}, ${s.kind}]`).join("; ")}.
Painéis: ${panelList.map((p) => `${p.name} [id ${p.id}; campos: ${p.fields.map((f) => f.label).join(", ")}]`).join("; ") || "nenhum"}.
Apps: ${appList.map((a) => `${a.name} [id ${a.id}]`).join("; ") || "nenhum ainda"}.
Tarefas abertas (horário local): ${openTasks.map((t) => `#${t.id} ${t.title}${t.dueAt ? ` (prazo ${t.dueAt.toLocaleString("pt-BR", { timeZone: tz, dateStyle: "short", timeStyle: "short" })})` : ""}`).join("; ") || "nenhuma"}.
Melhorias pendentes do sistema: ${ideas.map((i) => `#${i.id} ${i.title}`).join("; ") || "nenhuma"}.

Lições aprendidas (siga sempre):
${les.map((l) => `- ${l.text}`).join("\n") || "- (nenhuma ainda)"}

Memória permanente sobre ${user}:
${mem.map((m) => `- [${m.category}] ${m.text}`).join("\n") || "- (vazia ainda)"}`;
  return [
    { type: "text", text: stable, cache_control: { type: "ephemeral" } },
    { type: "text", text: dynamic },
  ];
}

/* ---------- Execução ---------- */
/** Falhas de conexão passageiras: tenta de novo antes de desistir. */
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof Anthropic.APIConnectionError) || i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}
const LABELS: Record<string, string> = {
  buscar: "Buscando no Plan-B", listar_mapas: "Lendo os mapas", criar_mapa: "Criando mapa", criar_cartao: "Criando cartão",
  atualizar_cartao: "Atualizando cartão", apagar_cartao: "Apagando cartão", conectar_cartoes: "Conectando cartões",
  listar_tarefas: "Lendo tarefas", registrar_transacao: "Registrando transação", resumo_financeiro: "Calculando finanças",
  registrar_horas: "Registrando horas", criar_painel: "Criando painel", adicionar_ao_painel: "Adicionando ao painel",
  lembrar: "Guardando na memória", criar_cifra: "Salvando cifra", abrir: "Abrindo tela", atualizar_mapa: "Atualizando mapa",
  editar_cifra: "Editando cifra", listar_horas: "Lendo horas", listar_transacoes: "Lendo transações",
  ler_configuracoes: "Lendo configurações", alterar_configuracao: "Alterando o sistema", aprender_licao: "Aprendendo",
  registrar_melhoria: "Registrando melhoria", listar_melhorias: "Lendo melhorias", atualizar_melhoria: "Atualizando melhoria",
  listar_apps: "Lendo apps", ler_app: "Lendo código do app", criar_app: "Programando app", editar_app: "Reprogramando app",
  salvar_anexo: "Salvando anexo", ler_diagnosticos: "Analisando diagnósticos", web_search: "Pesquisando na internet",
  web_fetch: "Lendo página da internet", code_execution: "Analisando os resultados", bash_code_execution: "Analisando os resultados",
};

type RunState = { convo: Anthropic.MessageParam[]; step: number; actions: Action[]; nav?: Nav; changed: boolean; settingsChanged?: boolean; reply: string; tools?: string[] };

const TEXT_MIME = /^(text\/|application\/(json|xml|csv))/;

function userContent(text: string, files: JobFile[]): Anthropic.MessageParam["content"] {
  if (!files.length) return text;
  const blocks: Anthropic.ContentBlockParam[] = [];
  files.forEach((f, i) => {
    if (/^image\/(png|jpeg|gif|webp)$/.test(f.mime)) blocks.push({ type: "image", source: { type: "base64", media_type: f.mime as "image/png", data: f.data } });
    else if (f.mime === "application/pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: f.name });
    else if (TEXT_MIME.test(f.mime)) blocks.push({ type: "text", text: `Arquivo ${i} "${f.name}":\n${Buffer.from(f.data, "base64").toString("utf8").slice(0, 200_000)}` });
    else blocks.push({ type: "text", text: `(Arquivo ${i} "${f.name}" do tipo ${f.mime} foi enviado; não dá para ler o conteúdo, mas pode ser salvo com salvar_anexo.)` });
  });
  blocks.push({ type: "text", text: `${text}\n\n(Arquivos enviados nesta mensagem, por índice: ${files.map((f, i) => `${i}=${f.name}`).join(", ")})` });
  return blocks;
}

async function startState(job: Job, files: JobFile[]): Promise<RunState> {
  const history = (await db.select().from(messages).orderBy(desc(messages.id)).limit(21)).reverse();
  // a última mensagem do usuário (a atual) já foi gravada ao criar a execução
  if (history.length && history[history.length - 1].role === "user" && history[history.length - 1].content === job.input.text) history.pop();
  const convo: Anthropic.MessageParam[] = [];
  for (const m of history) {
    const role = m.role === "assistant" ? "assistant" : "user";
    const meta = (m.meta ?? {}) as { files?: Array<{ name: string }>; tools?: string[] };
    let content = m.content;
    if (meta.files?.length) content += `\n(enviou arquivos: ${meta.files.map((f) => f.name).join(", ")})`;
    if (m.role === "assistant" && (m.actions.length || meta.tools?.length)) {
      content += `\n[registro interno — ${m.actions.length ? `ações feitas: ${m.actions.map((a) => a.summary).join("; ")}` : ""}${meta.tools?.length ? `${m.actions.length ? "; " : ""}ferramentas usadas: ${[...new Set(meta.tools)].join(", ")}` : ""}]`;
    }
    const last = convo[convo.length - 1];
    if (last && last.role === role) last.content = `${last.content}\n\n${content}`;
    else convo.push({ role, content });
  }
  while (convo.length && convo[0].role !== "user") convo.shift();
  const content = userContent(job.input.text, files);
  const last = convo[convo.length - 1];
  if (last && last.role === "user") {
    // junta mensagens seguidas do usuário (ex.: enviadas offline) numa só
    convo[convo.length - 1] = { role: "user", content: typeof content === "string" ? `${last.content}\n\n${content}` : [{ type: "text", text: String(last.content) }, ...content] };
  } else convo.push({ role: "user", content });
  return { convo, step: 0, actions: [], changed: false, reply: "" };
}

/**
 * Executa o Núcleo até terminar ou até o prazo. Se o prazo chegar, guarda o estado
 * e marca a execução como "paused" para continuar numa próxima chamada.
 */
export async function runChat(job: Job, deadline: number) {
  const files = await loadFiles(job.id);
  const cfg = await getSettings();
  const key = (job.input.model && job.input.model in MODELS ? job.input.model : cfg.model) as ModelKey;
  const model = MODELS[key] ?? MODELS.maximo;
  const st = (await loadState<RunState>(job.id)) ?? (await startState(job, files));
  job.status = "running";
  job.model = model.label;
  const prog = progressWriter(job);
  await saveJob(job);

  const anthropic = new Anthropic();
  const system = await buildSystem(job.input.tz, cfg, { module: job.input.module, spaceId: job.input.spaceId });
  const ctx: Ctx = { tz: job.input.tz, spaceId: job.input.spaceId, actions: st.actions, nav: { v: st.nav }, changed: { v: st.changed }, files, settingsChanged: st.settingsChanged, permission: job.input.permission ?? DEFAULT_PERMISSION };
  system.push({type:"text",text:"Permissão desta execução: " + ctx.permission + ". Use somente as ferramentas disponibilizadas. Em Consulta, não altere registros do Plan-B; se uma ação não estiver disponível, explique a limitação e aguarde uma nova mensagem autorizada. Exclusões automáticas são sempre bloqueadas. Registros financeiros são anotações locais, não pagamentos bancários."});
  let extras = cfg.webSearch;
  let thinkingDisplay = true;

  const call = async (modelId: string, effort: string) => {
    const allTools: any[] = tools.filter(t => canUseTool(ctx.permission, t.name));
    if (extras) allTools.push({ type: "web_search_20260318", name: "web_search", max_uses: 5, user_location: { type: "approximate", timezone: job.input.tz } });
    const params: any = { model: modelId, max_tokens: 16000, system, tools: allTools, messages: st.convo, output_config: { effort } };
    if (thinkingDisplay) params.thinking = { type: "adaptive", display: "summarized" };
    else if (modelId === FALLBACK_MODEL) params.thinking = { type: "adaptive" };
    const stream = anthropic.messages.stream(params);
    job.partial = "";
    for await (const ev of stream as AsyncIterable<any>) {
      if (ev.type === "content_block_start" && ev.content_block?.type === "server_tool_use") {
        st.tools = [...(st.tools ?? []), ev.content_block.name];
        job.steps.push({ label: LABELS[ev.content_block.name] ?? "Usando ferramenta", at: Date.now() });
        prog.touch();
      } else if (ev.type === "content_block_delta") {
        if (ev.delta.type === "text_delta") { job.partial += ev.delta.text; prog.touch(); }
        else if (ev.delta.type === "thinking_delta") { job.thinking = (job.thinking + ev.delta.thinking).slice(-1200); prog.touch(); }
      }
    }
    return (await stream.finalMessage()) as Anthropic.Message;
  };

  try {
    for (; st.step < 30; st.step++) {
      if (Date.now() > deadline) {
        st.actions = ctx.actions; st.nav = ctx.nav.v; st.changed = ctx.changed.v; st.settingsChanged = ctx.settingsChanged;
        await saveState(job.id, st);
        job.status = "paused";
        await prog.done();
        await saveJob(job);
        return;
      }
      let res: Anthropic.Message;
      try {
        res = await withRetry(() => call(model.id, model.effort));
      } catch (e) {
        if (e instanceof Anthropic.BadRequestError && (extras || thinkingDisplay)) {
          // algum recurso extra não é aceito neste caminho: tenta de novo no modo básico
          await log("aviso", "núcleo", "Recurso extra recusado; repetindo no modo básico", e.message);
          extras = false; thinkingDisplay = false;
          res = await withRetry(() => call(model.id, model.effort));
        } else throw e;
      }
      if (res.stop_reason === "refusal") {
        job.steps.push({ label: "Tentando com outro modelo", at: Date.now() });
        res = await withRetry(() => call(FALLBACK_MODEL, "high"));
      }
      st.convo.push({ role: "assistant", content: res.content as Anthropic.ContentBlockParam[] });
      const textOut = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("").trim();
      if (textOut) st.reply = textOut;
      if (res.stop_reason === "pause_turn") continue;
      const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || uses.length === 0) break;
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const u of uses) {
        job.steps.push({ label: LABELS[u.name] ?? u.name, at: Date.now() });
        st.tools = [...(st.tools ?? []), u.name];
        prog.touch();
        bumpUsage(`ferramenta:${u.name}`);
        const before = ctx.actions.length;
        const previousNav = ctx.nav.v;
        job.events ??= [];
        if (!canUseTool(ctx.permission, u.name)) {
          job.events.push(blockedToolEvent(job.events.length + 1, u.name, LABELS[u.name] ?? "Ferramenta"));
          await log("aviso", "permissões do Núcleo", "Ferramenta bloqueada", JSON.stringify({jobId:job.id, tool:u.name, permission:ctx.permission, result:"blocked"}));
          prog.touch();
          results.push({type:"tool_result",tool_use_id:u.id,content:denialReason(u.name),is_error:true});
          continue;
        }
        try {
          const out = await runTool(u.name, u.input, ctx);
          job.events.push(createToolEvent(job.events.length + 1, u.name, LABELS[u.name] ?? u.name, ctx.actions.slice(before), true, ctx.nav.v !== previousNav ? ctx.nav.v : undefined, out, u.input));
          await log("info", "ações do Núcleo", "Ferramenta concluída", JSON.stringify({jobId:job.id, tool:u.name, permission:ctx.permission, result:"confirmed"}));
          prog.touch();
          results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out ?? { ok: true }).slice(0, 16000) });
        } catch (err) {
          job.events.push(createToolEvent(job.events.length + 1, u.name, LABELS[u.name] ?? u.name, [], false, undefined, undefined, undefined));
          await log("aviso", "ações do Núcleo", "Ferramenta falhou", JSON.stringify({jobId:job.id, tool:u.name, permission:ctx.permission, result:"failed"}));
          prog.touch();
          results.push({ type: "tool_result", tool_use_id: u.id, content: `Erro: ${(err as Error).message}`, is_error: true });
        }
      }
      st.convo.push({ role: "user", content: results });
    }
    const reply = st.reply || (ctx.actions.length ? "Pronto." : "Não consegui formular uma resposta. Tente de outro jeito.");
    const [saved] = await db.insert(messages).values({
      role: "assistant", content: reply, actions: ctx.actions,
      meta: { model: model.label, steps: job.steps.length, tools: [...new Set(st.tools ?? [])] },
    }).returning();
    if (ctx.actions.length) await log("info", "núcleo", ctx.actions.map((a) => a.summary).join(" | ").slice(0, 480));
    bumpUsage("nucleo:resposta");
    job.status = "done";
    job.partial = reply;
    job.result = { message: saved, navigate: ctx.nav.v ?? null, changed: ctx.changed.v, settingsChanged: !!ctx.settingsChanged };
  } catch (e) {
    const err = e as Error;
    console.error(err);
    await log("erro", "núcleo", err.message, err.stack ?? "");
    job.status = "error";
    job.error = `O Núcleo não conseguiu terminar: ${err.message}`;
  }
  await prog.done();
  await saveJob(job);
  await cleanup(job.id);
}

/** Cria a execução: grava a mensagem do usuário e os arquivos. */
export async function createChat(job: Job, files: JobFile[]) {
  await ensureSeed();
  await db.insert(messages).values({ role: "user", content: job.input.text, meta: files.length ? { files: files.map((f) => ({ name: f.name, mime: f.mime })) } : {} });
  bumpUsage("nucleo:mensagem");
}

