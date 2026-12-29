/* Núcleo local: entende comandos simples em português quando não há internet.
   As alterações entram na fila e sobem para a nuvem quando a conexão voltar. */
import { canUseTool, type PermissionMode } from "./nucleoPermissions";
import { api, type Card, type Overview, type Space } from "./api";
import { cacheGet } from "./offline";
import {parseRecall,formatRecall,type RecallResult} from "./personalRecall";
import { isDesktop, isAndroid } from "./net";
import {parseAndroidMemory,memoryQueryPath,formatAndroidMemory,type MemorySource} from "./androidMemory";
import type { ModuleId, Nav } from "./store";

export type LocalReply = { text: string; actions: Array<{ tool: string; summary: string }>; navigate?: Nav; changed: boolean; undoToken?: string; needsAssistant?: boolean; memorySources?: MemorySource[] };

const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const MODULE_WORDS: Array<[RegExp, ModuleId]> = [
  [/\b(central|inicio|painel principal)\b/, "central"],
  [/\b(captura rapida|captura|caixa de ideias)\b/,"captura"],
  [/\b(autopilot)\b/, "autopilot"],
  [/\b(mamon|investimentos?|patrimonio)\b/, "mamon"],
  [/\b(veiculos?|carros?|seguros?|marketplace)\b/, "veiculos"],
  [/\b(geografia|mapa geografico|google)\b/, "geografia"],
  [/\b(mapas?)\b/, "mapas"],
  [/\b(conversas?|historicos?)\b/, "conversas"],
  [/\b(espiritualidade|diario espiritual)\b/, "espiritualidade"],
  [/\b(contatos?|discador|ligac)/, "contatos"],
  [/\b(obrigac|tarefas|agenda)/, "obrigacoes"],
  [/\b(financ|dinheiro|gastos|contas)/, "financas"],
  [/\b(trabalho|horas)\b/, "trabalho"],
  [/\b(musica|cifras?|violao|acordes?)\b/, "musica"],
  [/\b(studio|paineis|painel)\b/, "paineis"],
  [/\b(apps?|aplicativos?|programas?)\b/, "apps"],
  [/\b(sistema|configurac|launcher|diagnostic)/, "sistema"],
];

/** "38,74" · "R$ 1.234,56" · "112.90" · "50" → centavos */
export function parseAmount(s: string): number | null {
  const m = s.match(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
  if (!m) return null;
  let v = m[1];
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
  const n = Math.round(parseFloat(v) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Entende "amanhã às 9h", "hoje 14:30", "dia 20", "segunda". */
export function parseWhen(s: string): Date | null {
  const t = strip(s);
  const now = new Date();
  let d: Date | null = null;
  if (/\bdepois de amanha\b/.test(t)) d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
  else if (/\bamanha\b/.test(t)) d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  else if (/\bhoje\b/.test(t)) d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dia = t.match(/\bdia (\d{1,2})(?:\/(\d{1,2}))?\b/);
  if (dia) {
    const month = dia[2] ? Number(dia[2]) - 1 : now.getMonth();
    d = new Date(now.getFullYear(), month, Number(dia[1]));
    if (d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d.setMonth(d.getMonth() + (dia[2] ? 12 : 1));
  }
  const dias = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
  const wd = dias.findIndex((w) => new RegExp(`\\b${w}\\b`).test(t));
  if (!d && wd >= 0) {
    const diff = (wd - now.getDay() + 7) % 7 || 7;
    d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  }
  const h = t.match(/\b(?:as|a|ate)?\s*(\d{1,2})(?:h|:)(\d{2})?\b/) ?? t.match(/\bas (\d{1,2})\b/);
  if (h) {
    d ??= new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setHours(Number(h[1]), Number(h[2] ?? 0), 0, 0);
    if (d < now && !/\bhoje\b/.test(t) && !dia && wd < 0 && !/amanha/.test(t)) d.setDate(d.getDate() + 1);
  } else if (d) d.setHours(9, 0, 0, 0);
  return d;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function guessCategory(t: string) {
  const c: Array<[RegExp, string]> = [
    [/mercado|supermercado|padaria|comida|lanche|restaurante|ifood|almoco|jantar/, "Alimentação"],
    [/gasolina|combustivel|uber|onibus|estacionamento|pedagio|carro|oficina/, "Transporte"],
    [/aluguel|luz|agua|internet|condominio|gas\b/, "Casa"],
    [/farmacia|remedio|medico|consulta|dentista/, "Saúde"],
    [/salario|pagamento|cliente|servico/, "Trabalho"],
  ];
  return c.find(([r]) => r.test(t))?.[1] ?? "Geral";
}

export async function localNucleo(text: string, spaces: Space[], permission: PermissionMode = "consulta"): Promise<LocalReply> {
  let undoToken: string | undefined;
  const blocked = Symbol("permission-blocked");
  const create = async (kind: "cards" | "transactions" | "work", data: unknown) => {
    const tool = kind === "cards" ? "criar_cartao" : kind === "transactions" ? "registrar_transacao" : "registrar_horas";
    if (!canUseTool(permission, tool)) throw blocked;
    if (isDesktop) {
      const r = await api.post<{undoToken:string}>("/api/nucleo-local/record",{kind,data,permission});
      undoToken = r.undoToken;
    } else {
      await api.post("/api/" + kind, data);
    }
  };
  try {
  const raw = text.trim();
  const t = strip(raw);
  const actions: LocalReply["actions"] = [];
  const firstSpace = spaces[0]?.id;

  if(isAndroid){
    const query=parseAndroidMemory(raw);
    if(query){
      if(!query.query.trim()||query.query.length>160)return {text:"Informe um assunto de até 160 caracteres. Por exemplo: buscar memória energia solar.",actions,changed:false,memorySources:[]};
      const found=formatAndroidMemory(await api.get<unknown>(memoryQueryPath(query)));
      return {text:found.text,actions:[{tool:"buscar",summary:"Memória do telefone consultada (somente leitura)"}],changed:false,memorySources:found.sources};
    }
  }
  if (/^(?:status|estado|resumo) (?:do )?(?:computador|pc|servidor local)[?.!]*$/.test(t)) {
    if(!isDesktop||isAndroid)return {text:"A saúde do servidor local está disponível no Desktop.",actions,changed:false};
    const h=await api.get<{host:{cores:number;cpuPercent:number|null;memoryFreeMiB:number;memoryTotalMiB:number;diskFreeMiB:number|null;serverRssMiB:number;pressure:string[]};networkMode:string;localAiBusy:boolean;autocontrol:{history:string;recent:{completed:number;blockedOrFailed:number;cancelled:number}}}>("/api/desktop-health");
    return {text:`Servidor local em modo ${h.networkMode}: ${h.host.cores} núcleos lógicos, CPU ${h.host.cpuPercent??"a medir"}%, RAM livre ${h.host.memoryFreeMiB} MiB de ${h.host.memoryTotalMiB} MiB, disco livre ${h.host.diskFreeMiB??"indisponível"} MiB. Processo Plan-B: ${h.host.serverRssMiB} MiB. IA local ${h.localAiBusy?"em consulta":"sem consulta em andamento"}. AutoControl: ${h.autocontrol.history==="available"?h.autocontrol.recent.completed+" operações concluídas no trecho recente":"sem histórico disponível"}. Abra o Autopilot para detalhes.`,actions:[{tool:"ler_diagnosticos",summary:"Saúde do servidor local consultada"}],changed:false};
  }
  if (/^(?:status|estado|resumo) (?:do )?autopilot[?.!]*$/.test(t)) {
    if (!isDesktop||isAndroid) return {text:"Autopilot está disponível no Desktop.",actions,changed:false};
    const [r,m]=await Promise.all([api.get<{enabled:boolean;nextAt:string|null;history:{at:string;counts:{overdue:number;pendingTransactions:number;vehiclesExpired:number}}[]}>("/api/autopilot/status"),api.get<{mode:string}>("/api/desktop-mode")]);
    const last=r.history[0];return {text:`Autopilot ${r.enabled?"ativo":"pausado"}; modo ${m.mode}. ${last?`Última verificação: ${last.counts.overdue} prazos vencidos, ${last.counts.pendingTransactions} lançamentos pendentes e ${last.counts.vehiclesExpired} registros de veículos vencidos.`:"Ainda não há verificação."} Abra Autopilot para controlar a rotina.`,actions:[{tool:"ler_diagnosticos",summary:"Resumo local do Autopilot consultado"}],changed:false};
  }
  // A leitura do resumo é uma consulta local, nunca um comando no Windows.
  if (/^(?:status|estado|diagnostico|resumo|como esta) (?:do )?autocontrol(?: ai)?[?.!]*$/.test(t) || /^autocontrol(?: ai)?[?.!]*$/.test(t)) {
    if (!isDesktop||isAndroid) return { text: "O AutoControl está disponível somente no Plan-B Desktop. Não consultei seu computador.", actions, changed: false };
    const r = await api.get<{history: string; windowsInventory: boolean; recent: {completed: number; blockedOrFailed: number; cancelled: number}}>( "/api/autocontrol/status");
    const history = r.history === "available" ? `No trecho recente do histórico: ${r.recent.completed} operações concluídas, ${r.recent.blockedOrFailed} bloqueadas ou com falha e ${r.recent.cancelled} canceladas.` : r.history === "empty" ? "Ainda não há histórico de operações." : "Histórico indisponível.";
    return { text: `AutoControl local — somente leitura. ${history} ${r.windowsInventory ? "Para consultar contagens de processos/janelas ou capturar o monitor principal, use o painel AutoControl e confirme a operação. A imagem fica no navegador local e pode ser analisada sob demanda por modelo Ollama com visão instalado." : "Inventário disponível somente no Windows."} O console AutoControl.cmd também oferece controle local de mouse, teclado e abertura de programas após ativação da sessão. Não posso confirmar se o console está aberto.`, actions: [{tool:"ler_diagnosticos", summary:"Resumo local do AutoControl consultado"}], changed:false };
  }

  const recall = parseRecall(raw);
  if(recall && isAndroid&&!recall.query&&(recall.kind!=="task"||recall.period!=="all"||recall.category!=="all"))return {text:"Este filtro por período ou categoria ainda não está disponível no telefone. Diga: buscar memória seguido de um assunto, ou consulte os módulos.",actions,changed:false};
  if(recall && isDesktop&&!isAndroid){
    const r=await api.post<RecallResult>("/api/personal-recall",recall);
    return {text:formatRecall(r),actions:[{tool:"buscar",summary:"Memória pessoal consultada localmente"}],changed:false};
  }
  const voiceQuery=raw.match(/^buscar transcri[cç][aã]o(?:es|ões)?\s*:\s*(.+)$/i)||raw.match(/^buscar transcri[cç][oõ]es\s*:\s*(.+)$/i);
  if(voiceQuery){
    if(!isDesktop||isAndroid)return {text:"Transcrições locais estão disponíveis no Desktop.",actions,changed:false};
    const rows=await api.get<Array<{title:string;preview:string;reviewed:boolean}>>("/api/voice/search?q="+encodeURIComponent(voiceQuery[1].slice(0,200)));
    return {text:rows.length?"Transcrições encontradas (texto automático pode conter erros):\n"+rows.map(r=>r.title+" — "+r.preview+(r.reviewed?" (revisada)":" (automática)")).join("\n"):"Nenhuma transcrição corresponde à pesquisa.",actions:[{tool:"buscar",summary:"Transcrições locais consultadas"}],changed:false};
  }
  if(/^(?:status|estado|resumo) (?:da )?transcricao[?.!]*$/.test(t)){
    if(!isDesktop||isAndroid)return {text:"Transcrição local está disponível no Desktop.",actions,changed:false};
    const r=await api.get<{engine:{ready:boolean};counts:Record<string,number>;config:{paused:boolean;automatic:boolean};deferred:string|null}>("/api/voice/status");
    return {text:`Motor local ${r.engine.ready?"encontrado":"não instalado"}. ${r.counts.queued??0} na fila, ${r.counts.running??0} em processamento, ${r.counts.done??0} concluídas. ${r.config.paused?"Fila pausada.":""} ${r.deferred??""} Abra Captura rápida para revisar e controlar.`,actions:[{tool:"ler_diagnosticos",summary:"Fila local de voz consultada"}],changed:false};
  }
  const archiveQuery = raw.match(/^buscar conversa(?:s)?\s*:\s*(.+)$/i);
  if (archiveQuery) {
    if (!isDesktop||isAndroid) return { text: "A memória de conversas importadas está disponível no Desktop local.", actions, changed:false };
    const items=await api.get<Array<{title:string;source:string}>>("/api/conversationArchives?q="+encodeURIComponent(archiveQuery[1].slice(0,200)));
    return {text:items.length? "Conversas encontradas (abra Memória central para consultar o conteúdo):\n"+items.map(i=>i.title+" — "+i.source).join("\n"):"Nenhuma conversa importada corresponde à pesquisa.",actions:[{tool:"buscar",summary:"Arquivo de conversas consultado localmente"}],changed:false};
  }

  // abrir telas e mapas
  const open = t.match(/^(?:abr[aei]r?|mostr[ae]r?|ir para|va para|vai para|entr[ae] n[oa])\s+(?:o |a |os |as )?(.+)$/);
  if (open) {
    const target = open[1];
    const sp = spaces.find((s) => target.includes(strip(s.name)));
    if (sp) return { text: `Abrindo o mapa ${sp.name}.`, actions: [{ tool: "abrir", summary: `Abrindo o mapa ${sp.name}` }], navigate: { module: "mapas", spaceId: sp.id }, changed: false };
    const mod = MODULE_WORDS.find(([r]) => r.test(target));
    const LABEL: Record<string, string> = { central: "a Central", mapas: "os Mapas", geografia: "Geografia e Google", veiculos: "Veículos e seguros", mamon: "Mamon", autopilot:"Autopilot", captura:"Captura rápida", conversas:"as Conversas", espiritualidade:"a Espiritualidade", contatos: "os Contatos", obrigacoes: "as Obrigações", financas: "as Finanças", trabalho: "o Trabalho", musica: "a Música", paineis: "o Studio", apps: "os Apps", sistema: "o Sistema" };
    if ((mod?.[1]==="geografia"||mod?.[1]==="veiculos"||mod?.[1]==="mamon"||mod?.[1]==="autopilot"||mod?.[1]==="captura")&&!isDesktop) return {text:"Este módulo está disponível no Desktop local.",actions,changed:false};
    if (mod) return { text: `Abrindo ${LABEL[mod[1]] ?? mod[1]}.`, actions: [{ tool: "abrir", summary: `Abrindo ${LABEL[mod[1]] ?? mod[1]}` }], navigate: { module: mod[1] }, changed: false };
  }

  // finanças
  const spent = t.match(/^(?:gastei|paguei|comprei|saiu)\b/);
  const got = t.match(/^(?:recebi|ganhei|entrou|caiu)\b/);
  if (spent || got) {
    const cents = parseAmount(raw);
    if (cents) {
      const desc = raw.replace(/^\S+\s*/, "").replace(/(r\$\s*)?\d[\d.,]*\s*(reais|real|dolares)?/i, "").replace(/^\s*(de|em|no|na|com|do|da|pelo|pela)\s+/i, "").replace(/\s+hoje\s*$/i, "").trim() || (got ? "Entrada" : "Gasto");
      const kind = got ? "entrada" : "saida";
      await create("transactions", { kind, amountCents: cents, description: cap(desc), category: guessCategory(strip(desc)), status: "pago", date: new Date().toISOString() });
      const s = `${kind === "entrada" ? "Entrada" : "Saída"} de ${brl(cents)}: ${cap(desc)}`;
      actions.push({ tool: "registrar_transacao", summary: s });
      return { text: `Registrado: ${s}.`, actions, changed: true, undoToken };
    }
  }

  // horas de trabalho
  const work = t.match(/^trabalhei\s+(\d+(?:[.,]\d+)?)\s*(?:h|horas?)/);
  if (work) {
    const hours = parseFloat(work[1].replace(",", "."));
    const rate = t.match(/(?:a|por)\s+(\d+(?:[.,]\d{1,2})?)\s*(?:reais|por hora|\/h|a hora)?/);
    const client = raw.match(/\b(?:para|pra|na|no)\s+(?:a |o )?([A-ZÀ-Ú][\wÀ-ú ]+)$/)?.[1]?.trim() ?? "";
    await create("work", { hours, rateCents: rate ? Math.round(parseFloat(rate[1].replace(",", ".")) * 100) : 0, client, note: "", paid: false, date: new Date().toISOString() });
    const s = `${hours}h registradas${client ? ` para ${client}` : ""}`;
    actions.push({ tool: "registrar_horas", summary: s });
    return { text: `${s}.`, actions, changed: true, undoToken };
  }

  // contatos
  const contact = raw.match(/^(?:salv[ae]r?|adicion[ae]r?|cri[ae]r?)\s+(?:o\s+)?contato\s+(?:d[eo]a?\s+)?(.+?)(?:,?\s*(?:telefone|tel|numero|número|cel)\s*:?\s*([+\d][\d\s().-]{6,}))?$/i);
  if (contact) {
    const name = contact[1].replace(/[,.]$/, "").trim();
    const phone = contact[2]?.trim();
    await create("cards", { spaceId: firstSpace, type: "contato", title: cap(name), body: "", data: phone ? { phone } : {} });
    const s = `Contato criado: ${cap(name)}${phone ? ` (${phone})` : ""}`;
    actions.push({ tool: "criar_cartao", summary: s });
    return { text: `${s}.`, actions, changed: true, undoToken };
  }

  // tarefas e lembretes
  const remind = raw.match(/^(?:me\s+)?(?:lembr[ae](?:-me)?(?:\s+de|\s+que)?|lembrete:?|tarefa:?|preciso|tenho que)\s+(.+)$/i);
  if (remind) {
    const when = parseWhen(remind[1]);
    const title = cap(remind[1]
      .replace(/(^|\s)(depois de amanh[ãa]|amanh[ãa]|hoje)(?=\s|$|[,.])/gi, " ")
      .replace(/(^|\s)(?:[àa]s?|at[ée])\s*\d{1,2}(?:h\d{0,2}|:\d{2})?(?=\s|$|[,.])/gi, " ")
      .replace(/(^|\s)\d{1,2}(?:h\d{0,2}|:\d{2})(?=\s|$|[,.])/gi, " ")
      .replace(/(^|\s)dia \d{1,2}(\/\d{1,2})?(?=\s|$|[,.])/gi, " ")
      .replace(/(^|\s)(n[ao] |na próxima |nesta )?(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)(-feira)?(?=\s|$|[,.])/gi, " ")
      .replace(/\s{2,}/g, " ").trim().replace(/[,.]$/, "")) || "Lembrete";
    await create("cards", { spaceId: firstSpace, type: "tarefa", title, body: "", dueAt: when?.toISOString() ?? null });
    const s = `Tarefa criada: ${title}${when ? ` (${when.toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })})` : ""}`;
    actions.push({ tool: "criar_cartao", summary: s });
    return { text: `${s}.`, actions, changed: true, undoToken };
  }

  // notas e ideias
  const note = raw.match(/^(anot[ae]r?|nota|ideia|anotação)\s*:?\s+(.+)$/i);
  if (note) {
    const type = /^ideia/i.test(note[1]) ? "ideia" : "nota";
    const body = note[2].trim();
    await create("cards", { spaceId: firstSpace, type, title: cap(body.slice(0, 70)), body });
    const s = `${type === "ideia" ? "Ideia" : "Nota"} guardada: ${cap(body.slice(0, 60))}`;
    actions.push({ tool: "criar_cartao", summary: s });
    return { text: `${s}.`, actions, changed: true, undoToken };
  }

  // consultas a partir do que está guardado no aparelho
  if (isDesktop ? /^(?:(?:quais (?:sao )?|mostre |liste |ver )?(?:as |meus |minhas )?(?:tarefas|agenda|compromissos)(?: (?:abertos?|abertas?|pendentes|de hoje|de amanha))?|o que tenho(?: (?:para fazer|hoje|amanha))?)[?.!]*$/.test(t) : /\b(tarefas|o que tenho|agenda|compromissos)\b/.test(t)) {
    const ov = isDesktop ? await api.get<Overview>("/api/overview") : await cacheGet<Overview>("/api/overview");
    const tasks = (ov?.tasks ?? []) as Card[];
    if (!tasks.length) return { text: "Não encontrei tarefas abertas na cópia guardada neste aparelho.", actions, changed: false };
    return { text: `Suas próximas tarefas (cópia local):\n${tasks.slice(0, 6).map((x) => `- ${x.title}${x.dueAt ? ` — ${new Date(x.dueAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}`).join("\n")}`, actions, changed: false };
  }
  if (isDesktop ? /^(?:(?:qual (?:e )?|mostre |ver )?(?:o |meu )?saldo(?: atual)?|quanto (?:eu )?tenho(?: (?:de saldo|na conta))?)[?.!]*$/.test(t) : /\b(saldo|quanto (eu )?tenho)\b/.test(t)) {
    const ov = isDesktop ? await api.get<Overview>("/api/overview") : await cacheGet<Overview>("/api/overview");
    if (ov) return { text: `${isDesktop ? "No banco local, seu saldo é" : "Pela última sincronização, seu saldo é"} ${brl(ov.balanceCents)} (entradas ${brl(ov.incomeCents)}, saídas ${brl(ov.expenseCents)}).`, actions, changed: false };
  }

  // Desktop: perguntas comuns vão para IA generativa, nunca viram notas automaticamente.
  if (isDesktop) return {text:"",actions,changed:false,needsAssistant:true};

  // PWA legada: guarda para não perder
  await create("cards", { spaceId: firstSpace, type: "nota", title: cap(raw.slice(0, 70)), body: `${raw}\n\n(anotado pelo Núcleo sem internet)` });
  actions.push({ tool: "criar_cartao", summary: `Nota guardada: ${cap(raw.slice(0, 60))}` });
  return {
    text: "Estou sem internet, então trabalho no modo local. Guardei sua mensagem como nota para não perder. Sem conexão eu entendo: gastei/recebi valores, lembre de…, anote…, ideia…, trabalhei N horas, salve o contato…, abra (tela ou mapa), tarefas e saldo.",
    actions, changed: true, undoToken,
  };
  } catch (e) {
    if (e !== blocked) throw e;
    return {text:"Modo Consulta: nenhuma alteração foi feita nos registros. Se quiser criar uma tarefa, nota, contato ou lançamento, selecione Organizar antes de enviar uma nova mensagem.",actions:[],changed:false};
  }
}
