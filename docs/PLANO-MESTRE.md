# Plan-B — auditoria e roteiro mestre
Data: 20/12/2026. Base examinada: main 6331267 (produção), OFF-001 752c8c4 (PR #4) e DESKTOP-001 cfd49df (PR #5), ambos ainda experimentais. A base cumulativa de desenvolvimento é DESKTOP-001. A auditoria leu todos os módulos React, funções Netlify, lógica Núcleo, persistência/schema e scripts/testes de instalação; não usou dados reais nem credenciais. Os estados abaixo descrevem código, não garantem integrações externas em produção.

## Matriz de requisitos
| ID / especificação | Encontrado no código | Lacunas e próximo incremento |
|---|---|---|
| R01 Inteligência central | server/nucleo.ts: ferramentas de CRUD, contexto, memória, lições; src/voice.ts: Web Speech; src/localNucleo.ts: comandos locais. | Permissões por ferramenta, relacionamento entre todos os módulos, memória pesquisável com origem, IA local generativa, voz local, recuperação/idempotência. |
| R02 Atualização em tempo real (prioritário) | server/jobs.ts, chat.mts, Nucleo.tsx: polling 700 ms, progresso de execução e respostas parciais; App.tsx atualiza módulos no fim. | CORE-001 adiciona eventos após retorno confirmado, cursor de deduplicação, atualização durante execução, destinos internos validados e conversa persistente entre telas; falta confirmação específica de ações sensíveis, undo seguro, testes de sessão real, eventos de visualização de tabelas/gráficos/mapas geográficos. |
| R03 IAs externas | server/util.ts: seleção de três modelos Claude via gateway e fallback; Sistema/Núcleo mostram modelos. | Não há OpenAI/Gemini/Copilot/Perplexity/local, OAuth, registro de custos/limites por modelo nem conectores bidirecionais. Criar catálogo de capacidades, sem fingir conexões. |
| R04 AutoControl | Desktop server localhost; scripts de abertura do navegador, sem agente Windows. | AUTO-001 implementa agente local independente de rede: escopo de pasta, prévia textual, inventário Windows, confirmação, parada e auditoria minimizada. AUTO-002 liga o Núcleo local ao resumo do histórico e a contagens de inventário com confirmação explícita; AUTO-003 inicia controle de entrada Windows por sessão no console: mouse, teclado e abertura de executáveis; VISION-001 adiciona captura local do monitor principal e coordenadas aproximadas; sem OCR ou IA visual. Teste físico e automação autônoma permanecem pendentes. |
| R05 Financeiro | Financas.tsx, transactions/work, cartões/anexos e overview; Núcleo registra despesas/receitas. | Contas, moeda por transação, recorrência, vencimentos, importação, conciliação, SoFi e outras instituições não integradas. Pagamentos reais/Zelle somente via recursos oficiais e autorização específica, nenhuma ordem automática. |
| R06 Mamon | Não há módulo dedicado nem schema de investimentos. | Simulador offline de carteiras com dados fictícios/entrada manual, risco/câmbio/ativos, depois dados licenciados e leitura autorizada; mapa econômico e catálogo de mercadorias/reciclagem posteriormente. Sem negociações reais. |
| R07 Mapa geográfico | Mapas.tsx é quadro espacial de cartões conectados, não mapa geográfico. CardDrawer tem campos de contato/local e anexos. | Entidade local/latitude/longitude, camadas, rotas e contatos/tarefas ligados; provedor e licenças de tiles offline, todos os tipos de locais descritos no prompt; preservar quadro de mapas existente. |
| R08 Veículos | server/util.ts semeia painel genérico Veículos e RMV (nuvem); Studio/painéis, anexos. | Cadastro específico VIN, preço, odômetro, fotos, vendedor, seguros, comparações, mapa e links de anúncios/importação manual; sem integração Facebook Marketplace confirmada. |
| R09 Conversas e memória | messages, memories, lessons, feedback, exportação JSON; Nucleo.tsx chat local/cloud. | Arquivo imutável de conversas de outras IAs, datas, mídias, origem, importação de export/MD/TXT/PDF, dedupe, busca, relações, exclusão e exportação completa; não há acesso privado automático. |
| R10 Google | Não há conectores, OAuth ou schema de contas externas. | Catálogo Gmail/Drive/Calendar/Contacts/Maps/Docs/Sheets/Tasks/Photos/Gemini/YouTube; OAuth granular, múltiplas contas, revogação e tokens protegidos. |
| R11 Híbrido offline | OFF-001 SW/versionamento, IndexedDB cache/outbox; DESKTOP-001 SQLite, servidor local e pacote Windows/diagnóstico; JSON manual parcial. | Sincronização Desktop/celular com conflito e idempotência, backup integral, recuperação, atualizador sem perda, voz/modelo offline, teste físico sem rede. Não usar banco real antes de autenticação. |
| R12 Launcher | App.tsx Boot, Sistema.tsx versões/diagnóstico, desktop.ts wrapper web; desktop/package script e CMD/diagnostic. | Launcher independente com instalador/runtime, estado/ponte, versões/restauração, backups, interrupção, atualizações verificadas. Java legado não está no repositório atual. |
| R13 Autopilot | evolve-daily.mts agenda evolução diária, server/evolve.ts usa lições/melhorias/diagnósticos; tarefas e vencimentos em cartões. | Orquestrador persistente com níveis 1–4, regras, pausas, limites e notificações; auditoria/revisão e nenhum pagamento/ordem real sem confirmação específica. |
| R14 Segurança | validações parciais e localhost restrito no Desktop, CSP; sandbox de miniapps e algumas validações. | Nuvem sem autenticação de usuário verificada; isolamento, RBAC, proteção dos jobs, credenciais, mitigação prompt injection, criptografia, auditoria, backups integrais, proteção de duplicatas e segregação. Prioridade antes de uso real. |
| R15 Desenvolvimento | GitHub e CI, docs/OFF-001.md, DESKTOP-001.md, testes de cache, fila e SQLite. | Matriz de testes por requisito, CI por incremento, documentação de instalação/migração/rollback, evidência de testes reais. |
| R16 Ordem | Fase 1 local parcialmente realizada; fase 2 iniciada com CORE-001. | Não avançar a operações externas sensíveis até autenticação/permissões mínimas. |
| R17 Arquitetura | React + Netlify/Postgres + Blobs/IA, SQLite opcional e ferramentas existentes. | Contrato de capacidades, barramento eventos, gateway de conectores, memória, AutoControl, orquestrador Autopilot, sincronização. Manter adaptadores cloud/local e evoluir em incrementos. |

## Dependências / fila de trabalho
1. CORE-001: eventos de ferramenta e interface persistente (este PR); depois CORE-002: modos por mensagem, auditoria por ferramenta, reversão de criações locais e bloqueio de repetição automática após envio online incerto. Continuam pendentes autenticação, autorização por usuário, idempotência transacional no servidor cloud, aprovação granular e undo de outras mutações.
2. DESKTOP-002: launcher portátil com runtime Windows incluído, snapshots SQLite e instalação manual de versões verificadas com rollback do programa. Pendentes atualização autenticada automática, instalador EXE, teste físico e estratégia de migrações futuras. DEP-001: teste Windows físico desligando rede e mantendo dados.
3. SEC-001: autenticação, autorização e isolamento antes de dados reais/integrações; SYNC-001: protocolo autenticado, IDs estáveis, tombstones, conflitos e idempotência.
4. AUTO-001: implementado agente Windows mínimo, somente leitura, com autorização de pasta, parada e relatório (ver AUTO-001.md). AUTO-002: painel e consulta do Núcleo local com dados minimizados, ver AUTO-002.md. Ampliar após validação física e consentimento.
5. MEM-001: arquivo local de conversas em texto com origem, dedupe, busca e backup; MEM-002 adiciona parsing de exportações ChatGPT (ramo ativo) e mensagens genéricas, prévia de omissões e dedupe. Faltam arquivos maiores, anexos, relações e integração de IA externa; AI-001: catálogo e conectores reais, modelo local escolhido conforme hardware.
6. GEO-001: cadastro, marcadores, filtro, vínculo com cartão e mapa mundial offline; GOOGLE-001: hub de 12 serviços e Maps URLs oficiais; OAuth e sincronização pendentes; VEH-001: cadastros/seguro/listings manuais.
7. FIN-001: importação/conciliação; MAMON-001: simulador e dados de mercado licenciados; nenhum pagamento ou operação real nesta fase.
8. PILOT-001: rotinas persistentes com níveis de autonomia, aprovação, limites e botão de parada.

## AI-001 / MEM-003 — Alpha 8
Adaptador consultivo Ollama local (loopback fixo), detecção de modelo GGUF, contexto lexical selecionado e análise opcional de imagem com modelos visuais. Testes de protocolo com inferência simulada; validação real de modelo no PC e avaliação de hardware pendentes. Não há ações automáticas, download automático, conexão a contas externas ou garantia de segurança de serviço Ollama mal configurado.

## GOOGLE-002 — Alpha 10
Integração Google Agenda Desktop por OAuth com PKCE e escopo calendar.events.readonly, credenciais e tokens temporários apenas na memória do processo, consulta sob demanda da agenda principal e cópia seletiva idempotente de eventos em cartões offline. Não é sincronização bidirecional; conta real, múltiplas contas, demais serviços, armazenamento seguro durável e integração direta com Núcleo permanecem pendentes. Ver GOOGLE-002.md.

## VEH-001 — Alpha 11
Garagem, manutenção, documentos, apólices e anúncios manuais com comparação por moeda e vencimentos, vínculos com cartões/anexos, mapa geográfico e lançamentos existentes. Persistência e restauração SQLite/JSON com referências remapeadas. Sem integração direta com Marketplace/seguradoras, cotações ou transações automáticas; teste físico pendente. Ver VEH-001.md.

## MAMON-001 — Alpha 12
Leitura integral do relatório SoFi de 18/12/2026 e conversa compartilhada; requisitos consolidados em MAMON-001.md. Mamon Desktop: patrimônio manual por moeda, catálogo 40 itens, observações de taxas datadas com elegibilidade, simulador de cenários, fonte e validade, exemplos históricos separados; não executa operações. Pendentes extratos, conciliação, cotações, risco e integração autorizada. Teste físico pendente.

## MAMON-002 — Alpha 13
Importação CSV normalizada de extratos, confirmação, hash de IDs, deduplicação/conflitos, histórico por conta, conciliação de intervalo e backup. Adaptador de leitura Alpaca Paper usa API oficial fixa com chaves fornecidas pelo titular temporariamente; testes de protocolo simulados. Sem conexão efetiva ao titular, ordens, cotação/monitoramento automático ou outros conectores. Ver MAMON-002.md.

## PILOT-001 — Alpha 14
Seletor Desktop Offline/Permitir online por sessão, mantendo SQLite e bloqueando os conectores Google Agenda/Alpaca Paper em offline, cancelando requisições e sessões locais. Autopilot de monitoramento local com rotina durável, pausa, verificação manual, relatórios de contagens, consulta pelo Núcleo. Não executa comandos externos, pagamentos, ordens ou sincronização, nem roda após encerrar o servidor. Ver PILOT-001.md. Teste físico e conexões reais pendentes.

## PILOT-002 / CAPTURE-001 — Alpha 15
Servidor local sem navegador, painel de CPU/RAM/disco/uptime, integração de resumo AutoControl e Núcleo, adiamento de rotinas sob pressão. Captura rápida local de texto/áudio com categorias, gravação atômica e histórico, priorizando necessidade de registrar ideias em trânsito. Próximos: fila durável e acesso autenticado pelo telefone, sincronização e transcrição local opcional. Ver PILOT-002-CAPTURE-001.md. Sem acesso remoto ou teste físico de microfone.

## CAPTURE-002 — Alpha 16
Página móvel isolada via ponte localhost 4190 (desativada por padrão), pareamento temporário com token revogável, PWA e fila IndexedDB de texto/áudio com exportação/importação manual e recibo idempotente por instalação. Planejada rede privada HTTPS via Tailscale Serve, não configurada nem exposta automaticamente. Acesso ao chat completo e transcrição local ainda pendentes. Ver CAPTURE-002-MOBILE.md.

## VOICE-001 — Alpha 17
Adaptador Whisper.cpp CPU/FFmpeg local, fila de transcrição SQLite opcional, revisão sem substituir original, busca literal no Núcleo, prioridade de recursos compartilhada com Autopilot/Ollama. Instalação manual de binários/modelo ainda exigida; FFmpeg real comprovado, Whisper simulado em testes. Próximos: instalação verificável do motor, avaliação no Windows real, organização sugerida em tarefas/ideias e chat móvel autenticado. Ver VOICE-001.md.

## CAPTURE-003 — Alpha 18
Organizador offline de capturas e transcrições. Regras determinísticas, prévia sem escrita, confirmação por cartão, trecho literal e vínculo para mapa de origem, deduplicação e validação de versão da fonte. Sem datas/alertas presumidos, sem IA generativa, sem execução de comandos do texto. Ver docs/CAPTURE-003.md.

## RECALL-001 — Alpha 19
Memória pessoal offline: pesquisa de cartões, capturas e transcrições revisadas, filtros por assunto, categoria, período e prazos; atalhos de consulta no Núcleo e painel em Captura rápida. Ver docs/RECALL-001.md.

## RECALL-002 — Alpha 20
Síntese contextual opcional com Ollama local: seleção de até cinco fontes, digest e revalidação, consentimento explícito, fontes identificadas e resposta consultiva sem gravar ou executar. Mantém a pesquisa literal Alpha 19. Ver docs/RECALL-002.md.

## SETUP-001 — Alpha 21
Preparação no Launcher e Núcleo: diagnóstico por componente de hardware, Ollama, arquivos Whisper/FFmpeg/modelo; instruções oficiais, criação de pasta e testes explícitos com pergunta fictícia ou WAV de amostra. Sem instalar ou baixar automaticamente. Ver docs/SETUP-001.md.

## UPTIME-001 — Alpha 22
Servidor supervisionado opcional com IPC de atividade, fechamento gracioso, retentativas limitadas quando não existe lock e atalho de inicialização no usuário Windows explícito e removível. Ponte celular não reativa sozinha. Ver docs/UPTIME-001.md.

## BRIDGE-001 — Alpha 23
Continuidade de captura móvel: prova autenticada de contato e identidade, retentativas graduais na página visível, último contato no painel e endereço privado lembrado apenas no navegador do PC. Sem reativação/clique automático, sem exposição pública. Ver BRIDGE-001.md.

## MOBILE-AI-001 — Alpha 24
Consulta textual ao Ollama do PC pelo celular com permissão específica por pareamento; modelo fixo e sem acesso à memória do usuário, exclusão compartilhada com IA/voz do Desktop e opção de encaminhar resposta ao rascunho de captura. Ver MOBILE-AI-001.md.

## MOBILE-MEMORY-001 — Alpha 25
Memória pessoal disponível no celular de confiança por permissão específica: busca de prévias, seleção de fontes e resolução de digest no servidor antes de inferência. Consulta isolada e fila offline preservadas. Ver MOBILE-MEMORY-001.md.

## MOBILE-VOICE-001 — Alpha 26
Permissão específica de transcrição interativa, áudio original preservado no rascunho, Whisper local, revisão e envio explícito à IA. Captura offline, memória e chat textual preservados. Ver MOBILE-VOICE-001.md.

## MOBILE-SPEECH-001 — Alpha 27
Resposta falada no celular mediante voz declarada local, leitura explícita, controle de ritmo, pausa e parada. Preserva o texto e não chama API de TTS. Ver MOBILE-SPEECH-001.md.

## MOBILE-HISTORY-001 — Alpha 28
Histórico opcional no celular por instalação do PC, reabertura e leitura local, exportação e contexto explícito dos últimos três diálogos do mesmo modelo; encaminhamento à captura revisável, sem gravação automática no PC. Ver MOBILE-HISTORY-001.md.

## MOBILE-SYNC-001 — Alpha 29
Arquivo de diálogos completo na Memória central do PC, opt-in separado, lotes de até cinco, confirmação SHA-256 e deduplicação no SQLite. Limpeza seletiva do histórico já confirmado. Fluxo celular → PC, sem restauração inversa automática. Ver MOBILE-SYNC-001.md.

## MOBILE-READ-001 — Alpha 30
Pesquisa e abertura integral de conversas centrais no celular com autorização própria no pareamento, referências por aparelho e digest. Recuperação explícita de diálogos móveis no histórico local, sem novo upload. Ver MOBILE-READ-001.md.

## UNIFIED-MEMORY-001 — Alpha 31
Memória pessoal unificada: busca literal opcional em arquivos de conversas, cartões e transcrições; referências distintas e consulta local com até cinco trechos escolhidos, incluindo no celular com dupla autorização. Nenhum vínculo ou tarefa é criado automaticamente. Ver UNIFIED-MEMORY-001.md.

## MEMORY-LINKS-001 — Alpha 32
Sugestão textual de pares em até cinco fontes escolhidas, evidências por palavras comuns, confirmação explícita e vínculo simétrico persistente no SQLite, sinalização de alterações e exclusões. Sem semântica, sem vinculação automática, sem exportação JSON ou experiência móvel de vínculos. Ver MEMORY-LINKS-001.md.

## SEMANTIC-MEMORY-001 — Alpha 33
Hipóteses de relação pelo significado dos trechos selecionados, inferência Ollama local, referências e citações literais conferidas, ticket temporário e confirmação persistente; migração preserva vínculos textuais. Sem busca vetorial global. Ver SEMANTIC-MEMORY-001.md.

## MEMORY-GRAPH-001 — Alpha 34
Exploração local de vínculos confirmados a partir de cada resultado de memória, com conexões diretas e segundo nível, deduplicação, fontes fora da pesquisa e filtro explícito de arquivos. Não atravessa fontes alteradas ou excluídas, não infere relações transitivas. Ver MEMORY-GRAPH-001.md.

## PERSONAL-PROFILE-001 — Alpha 35
Perfil particular editável, importável e exportável em JSON, persistência no SQLite e seleção explícita em consultas Ollama Desktop. Validação por digest e isolamento de autorizações, sem histórico da conta embutido no código. Ver PERSONAL-PROFILE-001.md.

## SEMANTIC-RECALL-001 — Alpha 36
Pesquisa por significado com embeddings Ollama local, comparação por cosseno de até 60 prévias no escopo escolhido, dez fontes ranqueadas, revalidação, cancelamento, sem índice persistente ou ações automáticas. Ver SEMANTIC-RECALL-001.md.

## SEMANTIC-DEPTH-001 — Alpha 37
Pesquisa ampliada por trechos distribuídos, paginação do escopo de memória, melhor passagem por fonte e indicação da cobertura. Preferência de profundidade por navegador local; confirmação explícita por escopo. Ver SEMANTIC-DEPTH-001.md.

## SEMANTIC-CACHE-001 — Alpha 38
Cache local de vetores opt-in, identificado pelo modelo e pela fonte, persistência SQLite, invalidação por edição/exclusão, limpeza explícita, limite de tamanho e métricas de reaproveitamento. Ver SEMANTIC-CACHE-001.md.

## SEMANTIC-CONTINUOUS-001 — Alpha 39
Busca contínua por páginas de trechos sobrepostos, cobertura navegável de conversas extensas sem lacunas, métricas de páginas e fontes, cache local reutilizável. Ver SEMANTIC-CONTINUOUS-001.md.

## SEMANTIC-BATCH-001 — Alpha 40
Pesquisa semântica em lote de até quatro combinações de páginas (fontes × trechos), um vetor da pergunta, ranking conjunto, cancelamento e revalidação antes da gravação opcional do cache. Ver SEMANTIC-BATCH-001.md.

## SEMANTIC-ANSWER-001 — Alpha 41
Consulta do Núcleo com resultados semânticos escolhidos, ticket volátil, até cinco trechos revalidados antes e depois da inferência, referências independentes da IA e confirmação explícita local. Ver SEMANTIC-ANSWER-001.md.

## SEMANTIC-ARCHIVE-001 — Alpha 42
Arquivamento explícito de consultas semânticas concluídas no histórico central, com pergunta, resposta e fontes selecionadas revalidadas; consulta posterior no arquivo de conversas e nos backups existentes. Ver SEMANTIC-ARCHIVE-001.md.

## SEMANTIC-RESUME-001 — Alpha 43
Retomada de uma consulta semântica arquivada, com prévia local conferida, consentimento, pergunta nova e resposta arquivável com referência ao histórico anterior. Sem nova busca de embeddings, sem cópia recursiva de arquivos. Ver SEMANTIC-RESUME-001.md. Pendências acumuladas: PENDENCIAS-CENTRAL.md.

## CAPTURE-HUB-001 — Alpha 44
Hub universal de triagem de informações, ligado às capturas existentes de texto, link e áudio, inclusive importadas do celular. Estado, assunto e avaliação persistentes, paginação, busca e encaminhamento explícito do mesmo cartão ao mapa escolhido. Ver CAPTURE-HUB-001.md. Próxima fase: análise assistida de utilidade, duplicatas e fontes, sem execução automática de conteúdo recebido.

## HUB-ANALYSIS-001 — Alpha 45
Triagem assistida por Ollama local, uma captura explicitamente autorizada; resumo, usos, questões de verificação, tema e reflexão do usuário. Indício determinístico de duplicatas textuais; sugestão não executa ações, não verifica fontes e pode ser acrescentada à avaliação mediante revisão humana. Ver HUB-ANALYSIS-001.md e IMPORTACAO-DISPOSITIVOS.md.

## HUB-IMPORT-001 — Alpha 46
Entrada voluntária em lote de texto colado ou TXT/JSON genérico, prévia e seleção de até 100 entradas, origem, transação e deduplicação idempotente. Mantém o Hub e a memória existentes. Ver HUB-IMPORT-001.md.

## HUB-TRIAGE-BATCH-001 — Alpha 47
Fila voluntária de até vinte capturas por página, inferência local sequencial, progresso e cancelamento, falhas independentes, sugestões consultivas e relações lexicais com outros registros. Revisão explícita com digest; originais preservados. Resultados temporários, sem execução automática em segundo plano. Ver HUB-TRIAGE-BATCH-001.md e CC-17.

## HUB-TRIAGE-RESUME-001 — Alpha 48
Fila consultiva persistente em SQLite, uma por banco, com revisão otimista, pontos por item, cancelamento e retomada voluntária após reinício. Erros repetíveis e fontes obsoletas bloqueadas; exclusão explícita da fila sem excluir cartões. Sem disparo em segundo plano. Ver HUB-TRIAGE-RESUME-001.md e CC-17.

## CENTRAL-TRIAGE-001 — Alpha 49
Painel Desktop de trabalhos do Núcleo, resumo privado da fila, ocupação IA/voz, Autopilot e retomada/pausa explícitas pelo mesmo executor do Hub. Navegação direta à fila para revisão, sem novo banco ou cópia das sugestões. Ver CENTRAL-TRIAGE-001.md, CC-04 e CC-17.

## CENTRAL-VOICE-001 — Alpha 50
Central Desktop exibe contadores privados da fila de voz, pendências de revisão e prontidão do motor. Pausa e retomada persistentes e direcionadas, sem sobrescrever idioma/modo automático; atalho para as transcrições. O worker existente continua no servidor, não há execução com PC suspenso/desligado. Ver CENTRAL-VOICE-001.md, CC-04 e CC-10.

### Alpha 51 — Voz → Hub
- Envio explícito de revisão persistida ao Hub, nota vinculada à captura original, sem duplicação de áudio e com deduplicação por origem/conteúdo. Revisões novas criam snapshots independentes; originais preservados. Ver VOICE-HUB-001.md.

### Alpha 52 — Hub → memória semântica
- Pesquisa local por significado com base na captura, modelo de embeddings, escopo de cartões/voz e arquivos opcionais, exclusão da própria origem, paginação e fontes consultáveis. Não escreve vínculos automaticamente. Ver HUB-MEMORY-001.md.

### Alpha 53 — Hub → rede de conhecimento
- Confirmação de relações por embeddings no Hub, tickets temporários, validação de versões e persistência na rede existente. Originais preservados; relações consultáveis e removíveis. Ver HUB-LINKS-001.md.

### Alpha 54 — Portabilidade da rede
- Capacidade de 2.000 vínculos, lista paginada e consulta por adjacência. Backup JSON com IDs remapeados e hashes revalidados; relatório de vínculos de voz/alterados/ausentes não restaurados. Ver MEMORY-PORTABLE-001.md.

### Alpha 55 — Perfil pessoal portátil
Perfil opcional em backup local, validação de integridade e consentimento, preservação do perfil existente, revisão do perfil de backup sem importar novamente registros. Ver PROFILE-PORTABLE-001.md.

### Alpha 56 — Backup físico verificável
Launcher opção 13 verifica snapshot sem restaurar, com inventário de registros, anexos, áudio, voz, conversas, perfil e rede. Teste ponta a ponta de restauração e cópia de segurança anterior; ver BACKUP-VERIFY-001.md.

### Alpha 57 — Backups na Central de Comando
Catálogo de snapshots da própria instalação, verificação em worker e resumo sem conteúdo pessoal. Operações de criação e restauração continuam no Launcher com servidor encerrado. Ver CENTRAL-BACKUP-001.md.

### Alpha 58 — Personalização da pesquisa e retomada
Perfil local opcional em consultas sobre fontes e retomadas de arquivo. Consentimento separado por consulta, revisão de digest antes e depois da inferência, sem incorporação do perfil aos embeddings. Ver SEMANTIC-PROFILE-001.md.

### Alpha 59 — Memória contextual múltipla
Selecionar, revisar e comparar até três consultas arquivadas com referências individuais H1–H3, perfil opcional, revalidação antes/depois da inferência e no salvamento. A resposta salva referencia os registros anteriores sem duplicar suas prévias. Ver SEMANTIC-HISTORY-001.md.

### Alpha 60 — Descoberta de consultas relacionadas
Busca por similaridade de embeddings local a partir de consultas escolhidas, com amostragem, páginas, referências revisáveis, validação de concorrência e ausência de gravação automática. Ver HISTORY-DISCOVERY-001.md.

### Alpha 61 — Relações permanentes entre consultas
Confirmação de sugestões semânticas entre duas consultas arquivadas na rede já existente, recuperação de relações diretas sem IA, integração ao backup e revisão das fontes. Ver HISTORY-LINKS-001.md.

### Alpha 62 — Caminhos da rede de memória
Explorar até três níveis de vínculos atuais entre consultas, com menor caminho a partir de até três origens, distinção entre relações diretas e indiretas, revisão individual e ausência de inferência ou escrita. Ver HISTORY-PATHS-001.md.

### Alpha 63 — Contexto integral de caminhos
Revisar e enviar um caminho de 2–4 consultas ao Núcleo local com referências H1–H4, vínculos explícitos, perfil opcional e revalidação antes/depois da resposta e no salvamento. Ver HISTORY-PATH-CONTEXT-001.md.

### Alpha 64 — Trechos históricos profundos
Pesquisa por significado em páginas das consultas escolhidas (inclusive além da prévia inicial), revisão até quatro trechos com posições e digest, contexto local e arquivamento por referência. Ver HISTORY-PASSAGE-001.md.

### Alpha 65 — Cache persistente de trechos históricos
Reutilização opt-in dos vetores locais entre consultas e reinícios, chaves por versão de janela, digest da fonte e modelo, limpeza e revalidação concorrente. Ver HISTORY-PASSAGE-CACHE-001.md.

### Alpha 66 — Preparação incremental do índice histórico
Preparação sem pergunta das consultas escolhidas, lotes de até duas páginas (72 janelas), reaproveitamento persistente e próximo lote explícito, com cancelamento e validação atômica. Ver HISTORY-INDEX-001.md.

### Alpha 67 — Fila persistente de indexação histórica
Até 32 páginas de 1–3 consultas escolhidas; cursor, revisão e identidade do modelo persistentes, execução manual por lotes, pausa/retomada e descarte na Central. Ver HISTORY-INDEX-QUEUE-001.md.

### Alpha 68 — Indexação em segundo plano
A fila selecionada e autorizada roda no servidor local sem depender da tela, com pressão de recursos, prioridade de voz, pausa e falha que desabilita novos lotes. Após reinício, cursor preservado e nova autorização exigida. Ver HISTORY-INDEX-BACKGROUND-001.md.

### Alpha 69 — Pesquisa global no índice histórico
Ranking dos trechos registrados para o modelo local, entre diferentes arquivos e páginas, com seleção de até quatro trechos verificáveis para nova consulta. Repreparar páginas antigas registra vetores válidos sem recalculá-los. Ver HISTORY-INDEX-GLOBAL-001.md.

### Alpha 70 — Cobertura do índice histórico na Central
Consulta somente local e paginada, por modelo e fonte, distingue registros pesquisáveis, vetores antigos reutilizáveis e ausências; prepara a próxima faixa contígua pendente de até 32 páginas mediante confirmação, aproveitando a fila durável existente. A execução continua exigindo retomada explícita. Ver HISTORY-INDEX-COVERAGE-001.md.

### Alpha 71 — Descoberta do próximo lote histórico
A Central encontra a primeira faixa pendente entre até 50 fontes, em ordem de recência, com cursor de continuação, previsão de vetores novos/reutilizáveis e aviso de capacidade do cache. Não cria nem executa filas sem confirmação. Ver HISTORY-INDEX-DISCOVERY-002.md.

### Alpha 72 — Indexação contínua local
O servidor autorizado na sessão local procura e processa lotes sucessivos de consultas arquivadas, com pressão de recursos, prioridade de voz, pausa, espera de novas fontes e proteção transacional contra expulsão de vetores. Fila em curso preservada ao pausar/reiniciar; autorização não persistida. Ver HISTORY-INDEX-CONTINUOUS-001.md.

### Alpha 73 — Capacidade persistente e retomada contínua
Cache local configurável de 4.096 a 32.768 vetores, sem redução destrutiva; ranking global e cobertura respeitam o limite escolhido. A própria fila contínua preserva origem e permite nova autorização de retomada após reinício, sem adotar a fila manual. Ver HISTORY-INDEX-CAPACITY-001.md.

### Alpha 74 — Hub integrado ao índice histórico
Incorporação explícita de uma cópia textual com origem, data e referência histórica da captura, deduplicada, pesquisável globalmente pelo índice local e disponível para o fluxo de indexação contínua. O cartão original e o áudio são preservados; exclusões são independentes. Ver HUB-HISTORY-001.md.

### Alpha 75 — Incorporação em lote do Hub
Seleção independente de triagem, prévia sem escrita, confirmação vinculada ao digest da revisão e cópias históricas atômicas de até 20 textos (2 MiB). Duplicatas reconhecidas; alterações concorrentes invalidam a prévia. Ver HUB-HISTORY-BATCH-001.md.

### Alpha 76 — Arquivos importados no índice histórico sem duplicação
Seleção por arquivo original, digest e autorização revogável, persistente no SQLite; pesquisa histórica e indexação contínua reconhecem o arquivo incluído, com sua origem. Revogação limpa somente vetores históricos, não o original. Ver ARCHIVE-INDEX-OPTIN-001.md.

### Alpha 77 — Pendências acionáveis do Autopilot
Central exibe sete condições atuais, ordenadas e paginadas. Adiamento explícito persistente, expiração e reativação sem alteração dos registros, mudança de revisão invalida o adiamento. Ver PILOT-ALERTS-001.md.

### Alpha 78 — Inclusão e revogação em lote
Seleção de até 20 arquivos originais por página, confirmação explícita, validação do digest e estado da inclusão em transação única. Nenhuma cópia adicional. Ver ARCHIVE-INDEX-BATCH-001.md.

### Alpha 79 — Pendências do Autopilot no telefone
Leitura paginada na ponte privada autenticada, permissão explícita independente, sem digest nem corpo do registro, sem cache dos resultados. Revogação no PC. Ver MOBILE-PILOT-001.md.

### Alpha 80 — Prioridades pessoais do Autopilot
Sete condições configuráveis e janela de 1–30 dias. Persistência SQLite, digest da configuração, conflitos detectados; consulta Desktop e telefone e relatórios futuros seguem as regras. Ver PILOT-RULES-001.md.

### Alpha 81 — Janela alvo do AutoControl
Console lista e seleciona janela, tenta colocar em primeiro plano e revalida identidade/foco antes de digitar ou enviar atalho, com contagem F12 e auditoria sanitizada. Ver AUTO-TARGET-001.md.

### Alpha 82 — Validação física versionada
Roteiro de doze testes de aceitação, observações automáticas separadas, marcação explícita pelo proprietário, persistência por versão e relatório JSON privado sem dados de conteúdo. Ver PHYSICAL-ACCEPTANCE-001.md.

### Alpha 83 — Importação revisada de documentos e conversas
TXT/MD em lote e exportação estruturada JSON, prévia sem escrita de duplicatas, seleção, digest e confirmação atômica. Sem IA ou publicação; indexação histórica exige autorização separada. Ver ARCHIVE-IMPORT-REVIEW-001.md.

### Alpha 84 — Sequências locais do AutoControl
Pré-validação integral, confirmação explícita de até dez ações de teclado, mesma janela alvo revalidada por ação, interrupção em erro ou cancelamento. Ver AUTO-SEQUENCE-001.md.

### Alpha 85 — Mamon: consolidação local por moeda
Relatório por conta e moeda, saldos cadastrados com datas distintas, entradas/saídas importadas por período, sem somar moedas ou duplicar lançamentos manuais. Exportação local JSON. Ver MAMON-REPORT-001.md.

### Alpha 86 — Planejamento geográfico e comparação veicular locais
Locais cadastrados com coordenadas, distância geodésica, seleção ordenada ou vizinho mais próximo, retorno opcional. Veículos/anúncios selecionados com odômetro normalizado e valores associados por moeda/tipo/status. Ver GEO-VEH-PLAN-001.md.

### Alpha 87 — Importação de agenda offline
Arquivo ICS, subconjunto UTC/dia inteiro, prévia sem gravação, UID deduplicado, conflito e seleção atômica. Não altera agenda externa. Ver CALENDAR-FILE-001.md.

### Alpha 88 — Proteção opcional do proprietário no Desktop
Senha com hash scrypt e salt, sessão efêmera, API bloqueada sem sessão e portão de interface, bloqueio/reinício, desativação mediante senha. Desligada por padrão. Não é login web nem criptografia. Ver OWNER-ACCESS-001.md.

### Alpha 89 — Autopilot e obrigações recorrentes
Rotinas locais confirmadas, 1/7/14/30 dias, geração atômica de tarefas, retomada limitada após desligamento, pausa e remoção que preservam histórico. Alertas de dia inteiro. Ver PILOT-RECURRING-001.md.

### Alpha 90 — Arquivo portátil protegido
Exportação JSON dos registros com AES-256-GCM, chave derivada por scrypt com salt aleatório, prévia autenticada e importação confirmada. Perfil opcional. Ver PORTABLE-ENCRYPTED-001.md.

### Alpha 91 — Recepção de documentos no Hub
Recebe um arquivo PDF, PNG, JPEG, TXT ou MD por captura local, conserva os bytes originais, permite descrição, extrai trecho UTF-8 somente de TXT/MD, rejeita duplicata pelo conteúdo ainda presente. Sem OCR/extração PDF nem acesso automático a dispositivos. Ver DOCUMENT-HUB-001.md.

### Alpha 92 — Documentos do telefone para o Hub
Dispositivo pareado envia PDF, PNG, JPEG, TXT ou MD ao PC acessível, com confirmação por instância e recibo mínimo. Sem consulta a anexos, fila offline de documentos ainda pendente. Ver MOBILE-DOCUMENT-001.md.

### Alpha 93 — Fila offline de documentos no telefone
Após pareamento, guardar documento no aparelho mesmo com PC indisponível, enviar manualmente quando conectado. Fila IndexedDB independente, limitada, vinculada à instância; recibo exato antes de remover. Ver MOBILE-DOCUMENT-QUEUE-001.md.

### Alpha 94 — Visão de imagens recebidas
Modelo multimodal Ollama local analisa exclusivamente a imagem original selecionada; resposta consultiva e editável, incorporação explícita e protegida contra concorrência. Ver DOCUMENT-VISION-001.md.

### Alpha 95 — Leitura local de PDFs
Extração de texto por páginas, motor Poppler instalado, prévia e incorporação explícita por página ao arquivo pesquisável. Sem OCR ou envio externo. Ver DOCUMENT-PDF-001.md.

### Alpha 96 — OCR local
Reconhecimento de texto em imagens e páginas PDF por Tesseract e Poppler, motores opcionais instalados; revisão explícita e incorporação à memória com origem por página. Ver DOCUMENT-OCR-001.md.

### Alpha 97 — Preparação dos motores locais
Launcher opção 14 cria pastas dos motores sob Dados, mostra disponibilidade e compartilha descoberta entre servidor normal e supervisionado, sem alterar variáveis. Ver DOCUMENT-ENGINE-SETUP-001.md.

### Alpha 98 — Proveniência de documentos
Vínculo de origem local escrito na mesma transação que o arquivo PDF/OCR confirmado, página, hash e original revalidados na consulta. Ver DOCUMENT-PROVENANCE-001.md.
