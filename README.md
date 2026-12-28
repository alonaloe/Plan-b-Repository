# Plan-B

Plan-B é uma central pessoal de vida e trabalho, com o **Núcleo**: uma IA que entende comandos em português (texto ou voz) e executa as ações dentro do sistema. Ela cria mapas, cartões, contatos, tarefas, lançamentos financeiros, horas de trabalho, cifras e apps, e aprende com o uso.

Site publicado: https://plan-b-new.netlify.app

## Funcionalidades

- **Núcleo (IA)**: chat com ferramentas que modificam o sistema, pesquisa na internet, análise de imagens, memória permanente, aprendizado com avaliações e evolução automática diária.
- **Mapas** com cartões conectados e anexos (PDF, Word, imagem, vídeo e áudio).
- **Contatos e discador**, **Obrigações**, **Finanças**, **Trabalho**, **Música** (acordes, cifras e transposição), **Painéis** e **Apps** criados pelo Núcleo.
- **Online e offline**: cópia local dos dados, fila de sincronização e um Núcleo local que entende comandos básicos sem internet.
- **Programa no computador**: pode ser instalado como app (PWA) ou baixado como pasta para Windows em *Sistema → Programa no computador*.

## Tecnologias

- Front-end: React 19 + Vite + TypeScript (`src/`)
- Back-end: Netlify Functions (`netlify/functions/`) com a lógica em `server/`
- Banco de dados: Netlify Database (Postgres) com Drizzle ORM (`db/`, migrações em `netlify/database/migrations/`)
- Arquivos anexados: Netlify Blobs
- IA: Netlify AI Gateway (não precisa de chave de API própria)

## Estrutura

```
src/                     Interface (telas em src/modules/)
server/                  Núcleo, tarefas em segundo plano e evolução
netlify/functions/       Endpoints: api, chat, nucleo-run e evolve-daily (agendada)
db/                      Esquema do banco (Drizzle)
netlify/database/        Migrações do banco
public/                  Ícones, manifesto e service worker
```

## Rodando localmente

Requisitos: Node.js 20 ou mais novo e a [Netlify CLI](https://docs.netlify.com/cli/get-started/).

```bash
npm install
netlify link          # liga a pasta ao projeto plan-b-new
netlify dev           # abre em http://localhost:8889
```

O `netlify dev` emula as Functions, o banco, os Blobs e o AI Gateway localmente.

## Publicação

Cada alteração na branch `main` é publicada automaticamente pelo Netlify (`npm run build`, pasta `dist`). As migrações do banco são aplicadas no deploy.

### Desktop Alpha 109 (branch de desenvolvimento)
Mamon: busca local paginada por descrição, período e direção em extratos importados; totais em centavos e exportação JSON confirmada. Não envia dados financeiros a terceiros.

### Desktop Alpha 110 (branch de desenvolvimento)
Mamon: categorias dos movimentos por regras locais de palavras-chave, revisão e confirmação por página, totais por categoria e persistência. Sem alterar extratos ou realizar operações financeiras.

### Desktop Alpha 111 (branch de desenvolvimento)
Três módulos locais: raio e roteiro GPX em Geografia, custos registrados/vencimentos e seguros por duração em Veículos, comparação mensal categorizada em Mamon. Sem novas conexões externas.

### Desktop Alpha 112 (branch de desenvolvimento)
Portabilidade de pontos GPX/KML, duração/franquia/cobertura nos seguros e sugestões Mamon aprendidas de exemplos confirmados da mesma conta. Sem novas chamadas externas.

### Desktop Alpha 113 (branch de desenvolvimento)
- Geografia: caminho mínimo sobre rede JSON fornecida pelo proprietário, respeitando ligações de sentido único; rede fictícia de exemplo, exportação GPX de até 21 nós, sem mapa rodoviário externo.
- Marketplace: histórico de preços observados manualmente por anúncio, data e moeda, comparação por moeda, sem atualizar o preço original; persistência em backup.
- Mamon: revisão de possíveis transferências entre contas de ativo na mesma moeda (valores opostos, até 3 dias, dentro do recorte escolhido), apenas pares exclusivos; confirmação transacional, desvinculação, backup com novos identificadores. Sem movimentações bancárias.

### Desktop Alpha 114 (branch de desenvolvimento)
- Geografia: redes GeoJSON LineString WGS84 com `properties.oneWay` booleano, prévia de vértices e ligações, seleção de nós e esquema local do caminho. Conecta apenas vértices de coordenadas iguais, sem deduzir cruzamentos, sem mapas ou tráfego externos.
- Marketplace: atualização em lote de observações de preço com URL HTTPS exata, prévia e confirmação, rejeição de conflitos/ambiguidades. Metas de preço persistentes por anúncio e moeda; relatório local distingue observação recente, antiga e ausente. Não compra nem consulta lojas.
- Mamon: extrato bancário OFX 2.x XML UTF-8, uma conta de ativo e moeda compatível, revisão/deduplicação, sem armazenar número de conta do arquivo ou alterar saldos. OFX 1.x SGML e extratos de cartão/investimento ainda não são suportados.

### Desktop Alpha 115 (branch de desenvolvimento)
- Geografia: recortes OSM XML 0.6 fornecidos pelo proprietário (até 1 MiB), subconjunto conservador de vias, sentido único/inverso, restrições e acessos não modelados omitidos, sem inferir cruzamentos por coordenada. Até seis redes normalizadas salvas no banco e backup local, origem e integridade preservadas. Dados OSM © OpenStreetMap contributors (ODbL); não é navegador de trânsito.
- Marketplace/Autopilot: verificação manual e a cada ciclo ativo das metas de preços locais; contagens no histórico, alertas de meta atingida/preço antigo/sem dados, paginação, adiamento e reativação, revisão obsoleta recusada. Fluxo separado das prioridades/alertas móveis existentes. Nenhuma consulta a lojas ou compra.

### Desktop Alpha 116 (branch de desenvolvimento)
- Núcleo: pergunta comum no chat principal segue para modelo Ollama GGUF instalado com capacidade conversacional. Histórico recente limitado ao próprio chat local; comandos explícitos preservados. Sem criação de nota automática no Desktop.
- Detecção do modelo, seletor e alternância de conectores online/offline no Núcleo. Atalho separado para o Plan-B Netlify, sem sincronizar dados locais.
- Preparar-IA-Offline.cmd orienta instalação oficial do motor e oferece download inicial do modelo leve qwen2.5:1.5b. Funciona sem baixar pesos a cada uso. Requer validação física de inferência com internet desligada; o pacote não contém pesos.

### Desktop Alpha 117 (branch de desenvolvimento)
- Chat principal do Núcleo: alternância explícita IA local / Claude online, três modelos Claude 5.5 quando disponibilizados pela conta e verificados pela API oficial. Use chave própria de API Anthropic; não suponha inclusão de créditos na assinatura Netlify.
- A chave fica na memória do servidor, nunca no SQLite, histórico ou exportação. A consulta online exige modo online permitido e confirmação de cada pergunta; nenhum arquivo, perfil, cartão ou memória local é enviado automaticamente. Pode incluir, por escolha explícita, até três pares de mensagens Claude anteriores, limitados a 800 caracteres por mensagem. Sem ferramentas ou ações remotas; comandos determinísticos locais continuam no computador. A resposta permanece no histórico local.
- Desligar online cancela requisições Claude e bloqueia novas; a credencial permanece em memória para retomar na mesma sessão. Desconectar, bloquear acesso local ou fechar o servidor elimina a chave da sessão. Não há reenvio automático ou fallback silencioso. Cancelamento não garante estorno do provedor.
- Acesso real com chave e inferência Ollama no Windows físico continuam pendentes. Testes de Claude usam HTTP simulado, não geram cobrança.

### Desktop Alpha 118 (branch de desenvolvimento)
- Captura → Ponte celular → Verificar Tailscale neste PC: consulta somente o daemon local, sem instalar, ligar ou modificar a VPN. Detecta conexão, Serve HTTPS privado dedicado à porta 4190, conflito ou Funnel. Configurações desconhecidas ficam sem verificação.
- Se o Serve estiver vazio, pode copiar o comando oficial de configuração; execute no terminal do computador e verifique novamente. Não use Funnel nem encaminhe a porta 4187.
- Com modo Online habilitado, a ação Ativar ponte verificada usa a origem detectada e revalida a configuração periodicamente. Em caso de mudança, falha ou Funnel detectado, fecha a ponte e revoga as sessões. A análise ocorre no PC, não certifica as regras de acesso da tailnet, o alcance real do telefone ou a segurança contínua entre verificações. O modo manual permanece explicitamente não verificado.
- Tailscale no PC e no celular, mesma tailnet e HTTPS habilitado são requisitos externos. Teste com dados fictícios primeiro. O telefone mantém o pareamento e a consulta Ollama com as permissões já existentes; não usa a credencial Claude do Desktop nem expõe a API principal.

### Desktop Alpha 119 (branch de desenvolvimento)
- Núcleo: Iniciar IA local inicia a instalação padrão do Ollama no Windows quando o serviço não responde e a porta local está livre. Somente `ollama.exe serve`, sem shell, com host 127.0.0.1:11434 e OLLAMA_NO_CLOUD=1; não baixa modelos nem altera configurações persistentes do Ollama. Se ele já estiver aberto, o Plan-B apenas usa o serviço existente e não o encerra.
- Preparar Ollama ao abrir o Plan-B: ativado por padrão na abertura real do Desktop Windows quando nenhuma preferência anterior existe; uma escolha explícita de desativar é preservada no banco. Antes do sinal de prontidão, o servidor aguarda uma tentativa de até 15 segundos (incluindo a consulta inicial); se o motor falhar, o restante da interface abre normalmente. Não instala nem baixa modelos automaticamente e não altera a configuração de serviços externos. O Plan-B solicita o encerramento somente do processo que ele mesmo iniciou ao fechar; não gerencia serviço externo. Se houver falha, não há ciclo ilimitado de reinício.
- A interface verifica novamente a disponibilidade periodicamente, mantém o modelo selecionado se a lista estiver temporariamente vazia e distingue ausência de motor, ausência de modelo e motor em inicialização. A configuração de um serviço externo não é verificada. Teste físico com Wi-Fi desligado continua necessário; não é isolamento de rede via firewall.

### Desktop Alpha 120 (branch de desenvolvimento)
- Núcleo → Recuperar Ollama após queda: preferência independente e desativada por padrão, persistida localmente. Recupera somente processo Ollama iniciado pelo próprio Plan-B que já respondeu antes de encerrar. Não relança serviço externo, não reenvia perguntas e não alterna para nuvem.
- Duas tentativas automáticas por sessão do Desktop, com espera de 5 e 10 segundos (além da espera de operação ativa). A opção pode ser desativada para cancelar a tentativa pendente; fechar o Desktop cancela recuperação. Se uma tentativa de inicialização falha, não cria outro ciclo automático. O limite não impede partida manual.
- Consulta a pressão do host antes de tentar recuperar: RAM livre abaixo do maior entre 256 MiB e 3% da RAM total, CPU >=95% ou disco livre abaixo de 128 MiB. Se algum limite estiver sinalizado, a tentativa automática é suspensa e requer ação manual; sem encerramento forçado de outros programas.
- Recursos do computador no Núcleo: RAM livre/total e percentual de uso, CPU total, disco dos dados, RAM do processo Plan-B e horário da amostra. Não representa RAM do Ollama/GPU nem medição individual de aplicativos. A amostra do host é atualizada a cada 10 segundos; a interface consulta junto ao estado da IA.

### Desktop Alpha 121 (branch de desenvolvimento)
- Núcleo → Desempenho da IA local: mede o tempo da consulta no servidor, incluindo seleção/validação do modelo, e exibe tempos/tokens informados por Ollama, conversão de nanossegundos e tokens/s de geração (não é velocidade de entrada nem tempo até o primeiro token). Métrica ausente ou inválida fica indisponível; não há pergunta extra para medir.
- Atualizar modelos em memória consulta GET local /api/ps, somente leitura, informa nome GGUF local confirmado, tamanho carregado, VRAM declarada e tamanho de contexto quando disponível. VRAM zero é distinto de desconhecida; não é leitura direta de GPU, nem RAM de todos os processos.
- Últimas 12 respostas bem-sucedidas do chat principal local armazenam apenas horário, modelo e números de desempenho na memória do servidor, apagados no reinício. Não guarda texto, anexos ou credenciais no diagnóstico; não envia à nuvem. Claude, comandos simples, memória e ponte móvel não são medidos nesse painel. A lista carregada é uma amostra sob demanda; não baixa, carrega, descarrega ou altera modelos.

### Desktop Alpha 122 (branch de desenvolvimento)
- Núcleo → Comparar modelos locais: selecione de um a três modelos conversacionais GGUF já instalados e confirme um exercício fictício fixo de cinco verificações objetivas. O teste usa somente Ollama local, sem histórico, ferramentas, dados pessoais ou download; não altera a seleção do chat.
- Exibe acertos de 0 a 5, formato JSON, tempo medido e tokens/s quando informados. A execução sequencial pode ser cancelada e suspende os próximos modelos sob pressão do host. Cada geração tem limite de 45 segundos, além das consultas preparatórias; solicita keep-alive de 30 segundos. Resultados não são persistidos.
- Este exercício não mede inteligência geral, segurança ou qualidade de respostas abertas; cache, modelos carregados e hardware podem influenciar os números. Faça a comparação no próprio Windows, inclusive com internet desligada.

### Desktop Alpha 123 (branch de desenvolvimento)
- Núcleo volta a priorizar a conversa: as configurações ficam fechadas na abertura, em uma área própria, acessível sempre pelo botão **Configurações do Núcleo** tanto na janela lateral quanto em tela cheia.
- IA local e online, inicialização e recuperação, recursos, desempenho, comparação, preparação, AutoControl, memória e preferências continuam no Núcleo. Cada grupo técnico tem sua área recolhível. A alternância Online/Offline continua acessível no cabeçalho.
- A caixa de escrever, enviar, falar, anexar e a permissão ficam no rodapé, sem depender da altura dos diagnósticos. O botão Voltar à conversa (ou Esc dentro das configurações) preserva o rascunho. Uma mensagem enviada retorna ao chat. Cancelamentos ficam ao alcance no rodapé; fechar a área não interrompe a comparação. Nenhuma mudança de banco ou da publicação web.

### Desktop Alpha 124 (branch de desenvolvimento)
- No telefone vinculado: **Diagnóstico da conexão com o PC → Testar conexão com o PC**. Até três confirmações autenticadas /check (corpo vazio, limite cinco segundos cada), com tempo de ida e volta monotônico, menor/mediana/maior em ms, confirmações recebidas e horário. Diagnóstico recolhido por padrão; nenhuma pergunta à IA, captura, leitura de memória ou alteração da fila.
- O botão permite cancelar; mudança de vínculo, saída da página ou início de operação concorrente encerra a sequência. Falhas parciais, indisponibilidade, sessão revogada, resposta de outro computador e limite de solicitações são diferenciados. Não altera a política de reconexão ou a sessão; resultados efêmeros no celular. A seção Ponte celular no Desktop indica onde executar; Último contato continua sendo atualizado pelo /check.
- O tempo inclui navegador, transporte e processamento da confirmação; não é ping ICMP, latência exclusiva de rede, velocidade de inferência ou teste de privacidade. Compare com Wi-Fi e rede móvel no telefone físico. Cache da PWA atualizado; feche e reabra todas as abas da ponte para receber a nova interface.


### Alpha 125 — janela própria do Windows

O pacote Windows x64 inclui `Plan-B.exe`, uma janela WinForms com WebView2, e inicia/encerra seu próprio servidor local. Não precisa abrir o navegador padrão para usar o sistema. A interface React original e o banco em `Dados` são mantidos. O runtime Microsoft Edge WebView2 precisa estar instalado; .NET e Node vão no pacote. Extraia em pasta nova, feche ambas as versões e copie `Dados` após backup. O launcher de manutenção segue disponível; não execute simultaneamente o servidor avulso na mesma porta. Links HTTPS externos pedem confirmação e abrem no navegador padrão. Não é Opera embutido, nem acesso à sessão do ChatGPT ou sincronização automática. A janela é ainda experimental e não assinada.


### Alpha 126 — área de navegação

Na janela nativa, menu Navegação abre uma área web separada no próprio Plan-B. Tem atalhos ChatGPT, Google, Claude e Gemini, endereço HTTPS público, voltar/avançar e copiar link revisado (sem query/fragmento) para Captura rápida. Voltar ao Plan-B encerra a visualização web e preserva a tela local; o perfil independente fica em Dados/Navegacao-Web. Navegação requer internet e é independente do seletor local/nuvem da IA. Sem ponte web-host, envio automático ao Hub, importação de sessão Opera, downloads ou pop-ups. A política de URL não é isolamento de rede completo; nenhum login ou site externo real foi validado. Use o navegador padrão quando o site exigir recursos incompatíveis. Não compartilhar a pasta de perfil do navegador nem copiar cookies entre instalações.


### Alpha 127 — enviar ao Hub durante a navegação

Na área Navegação, selecione um trecho na página e clique **Enviar ao Hub**. A prévia nativa contém o endereço sem query/fragmento e apenas o texto selecionado (até 5.000 caracteres); sem seleção, oferece somente o link. Revise e altere o texto (até 8.000 caracteres) antes de confirmar. O Plan-B local usa a sessão existente e a importação revisada do Hub, preserva origem Navegação Plan-B e evita duplicatas idênticas. A página externa não recebe acesso ao banco ou ao resultado, nem há análise automática pela IA. Volte ao Plan-B > Captura rápida > Atualizar hub, se já estiver na tela. A captura não lê formulários, campos editáveis, histórico, cookies ou páginas inteiras; seleção principal apenas. Se o login local estiver bloqueado, desbloqueie e tente novamente com o mesmo texto. A navegação exige internet; o salvamento é local. A extensão Opera ainda não está integrada.


### Alpha 128 — extensão Opera experimental

No pacote Windows, abra Plan-B.exe e no Opera acesse `opera:extensions`, ative o modo de desenvolvedor e carregue a pasta `Plan-B/dist/opera-extension` (extensão MV3 descompactada, não publicada). Na página desejada, clique no ícone da extensão, **Ler seleção da página**, revise e clique **Revisar no Plan-B local**. A extensão abre uma aba de revisão local em 127.0.0.1:4187 sem dados no URL; confirme **Salvar no Hub**. Se o login local estiver habilitado, desbloqueie no Opera, que usa uma sessão diferente da janela nativa. O Hub mantém origem Extensão Opera · Plan-B, estado pendente e prevenção de duplicatas. Não há leitura automática de histórico, cookies, credenciais ou páginas inteiras. Apenas a seleção principal fora de campos editáveis ou texto escrito voluntariamente. A extensão não faz requisições de escrita diretamente: a tela local usa a sessão existente e a API de importação revisada. O servidor deve estar na porta padrão e rodando; não alterar a instalação sem verificar a origem. O acesso a 127.0.0.1 vale para todas as portas no padrão de permissão MV3, mas o código usa somente 4187 e a página exata. Não é prova de identidade criptográfica do serviço local. Não sincroniza sessões do Opera e do WebView2 do Plan-B. Não publicada na loja; compatibilidade física do Opera ainda pendente.

### Alpha 129 — configurar a ponte privada sem terminal
Em Captura rápida > Ponte celular, ative o modo Online e clique Verificar Tailscale neste PC. Se Serve estiver vazio, o botão Configurar Serve privado executa somente o comando fixo para o loopback dedicado 4190, sem shell. Reinspeciona antes e depois; a ponte permanece fechada até Ativar ponte verificada. Nenhum Funnel, reset, instalação, login ou substituição de rotas detectadas. Se a inspeção falhar, houver conflito, ou HTTPS precisar de habilitação no painel Tailscale, siga a alternativa manual. Não modifique Serve em outro processo durante a operação (a inspeção e a CLI não são atômicas). Ao desligar o Plan-B, as sessões e o servidor da ponte encerram; o mapeamento Serve persiste no Tailscale. Referência: https://tailscale.com/docs/reference/tailscale-cli/serve. Teste de conectividade no celular ainda necessário.

### Alpha 130 — link temporário e continuidade da fila
Em Captura rápida > Ponte celular, gere o link e código de pareamento. Copie o link por um meio privado e cole na barra de endereço do mesmo navegador do telefone. Ele preenche o código sem efetuar vínculo automático; confirme nome e Vincular. O código continua válido por 10 minutos e um uso, sem aparecer na requisição GET ou no status. Nunca compartilhe o link publicamente. Depois de perder ou esquecer a sessão, o telefone mantém o identificador (não o token) do último PC para novas capturas e documentos offline. Parear novamente a mesma instalação permite recuperar a fila; outro PC não recebe pendências com destino anterior. A fila continua vinculada à origem e ao armazenamento do navegador; se mudar URL/navegador, exporte previamente as capturas e mantenha os documentos originais. A atualização da interface offline pode exigir fechar todas as abas da ponte e reabrir. Não limpa dados do site. Testes em rede real Tailscale/celular físico permanecem pendentes.

### Alpha 132 — preparação integrada local
A abertura do Desktop Windows cria somente as pastas fixas de dependências (Voz, Documentos/Poppler/bin e Documentos/Tesseract) sem sobrescrever arquivos ou seguir redirecionamentos. O painel de preparação do Núcleo reúne Ollama, voz, PDF e OCR com estado das pastas e ação explícita de preparação. Poppler/Tesseract portáteis são redetectados na próxima consulta/operação; variáveis de ambiente alteradas externamente ainda requerem reinício. A detecção por presença de arquivos não comprova funcionamento ou autenticidade; não instala componentes automaticamente.

### Alpha 133 — instalação universal
O menu Sistema destaca instalar a interface web no aparelho pelo navegador, com confirmação real do evento de instalação, instruções de fallback e preparação offline explícita. O ZIP legado é apenas um atalho web e fica em opção secundária; não instala o servidor/IA. No Desktop, o mesmo menu aponta para a ponte privada. O módulo de instalação é compartilhado com o aplicativo de captura da ponte e o cache offline inclui seu arquivo. O acesso privado permanece limitado a operações autorizadas; as origens de nuvem e PC continuam separadas, sem conta comum ou sincronização bidirecional completa.

### Alpha 134 — recursos autorizados no Plan-B Universal
A ponte privada confirma os recursos do dispositivo em cada reconexão pelo POST /check com versão de capacidades explícita: captura, documentos, consulta à IA local, memória, transcrição, conversas arquivadas e pendências. A interface do telefone mostra atalhos e condições de acesso com o mesmo catálogo usado no Desktop. As permissões transitórias são reconstruídas do token autenticado, não dos campos salvos pelo navegador. O modo antigo de /check continua compatível; com servidor anterior, o cliente novo confirma apenas o vínculo básico e envia a fila, sem liberar operações opcionais não verificadas. A verificação não executa serviços, não comprova motores em funcionamento e não expõe dados pessoais ou outras APIs. Sem PC, a fila local pode continuar; cada operação continua autorizada no servidor.

### Alpha 135 — retomada privada de vínculo
Opção explícita de vínculo por sete dias somente para captura/documentos, exclusivamente na ponte HTTPS Serve verificada. O PC guarda hash do token e prazo fixo no arquivo local Dados/mobile-links-v1.json, fora do export/snapshot SQLite. O token continua no navegador; não libera IA, memória, voz, arquivos privados ou alertas. Após reiniciar, o servidor fica offline; o proprietário ativa Online, verifica a mesma rota e confirma “Ativar e retomar vínculos salvos”. Não inicia a ponte automaticamente. Vínculos temporários terminam como antes. Desligar ponte, bloquear acesso, mudar para Offline ou detectar rota alterada revoga os vínculos; revogação individual também funciona com ponte desligada. Falha de gravação fica explícita e bloqueia o uso durável neste processo; se houver falha, revise o armazenamento antes de retomar. Guarda de sete dias não se renova por uso. Uma cópia integral de Dados pode levar os hashes; mantenha o arquivo privado e revogue o vínculo antes de clonar a instalação. Não comprova a ACL real do Tailscale; teste físico é obrigatório.

### Alpha 136 — preparação sob demanda no chat local
Se a abertura automática estiver habilitada e a consulta inicial de modelos falhar, o Núcleo tenta preparar o serviço Ollama antes da pergunta, usando a mesma CLI local e porta loopback. Até duas tentativas adicionais por sessão, com intervalo de 30 s, sem reiniciar serviço vivo, sob pressão de recursos ou quando a opção estiver desativada. Só reconsulta a lista após o motor responder; nunca repete uma inferência falha, troca o modelo escolhido, baixa modelos ou encaminha a pergunta à nuvem. Diagnóstico GET permanece somente leitura; cancelamento, desativação da preferência ou bloqueio local interrompem a preparação pendente. A opção manual permanece disponível. A primeira instalação de Ollama e um modelo conversacional continua necessária; teste físico no Windows ainda pendente.

### Alpha 137 — obter o primeiro modelo local pelo Núcleo

Em Núcleo > Configurações > Preparação local, escolha **Preparar primeiro modelo local**. Com o Ollama oficial instalado, permita o modo online do Desktop e confirme separadamente a aquisição de Qwen 2.5 1.5B (~986 MB) ou 3B (~1,9 GB). O Plan-B pode preparar o serviço existente e solicita `/api/pull` apenas no loopback, com TLS do registro solicitado (`insecure:false`). Não aceita URLs/tags arbitrárias, não atualiza tags existentes, não apaga arquivos e não envia perguntas ao motor. Ao terminar, consulta o catálogo e a capacidade conversacional declarada; isso não prova inferência física. A barra representa o progresso informado pelo serviço (uma camada ou agregado), não necessariamente o modelo completo. Uma tarefa por sessão, sem repetição automática; cancelar, bloquear sessão, fechar Desktop ou voltar ao offline interrompe a solicitação. O Ollama pode manter arquivos parciais ou compartilhados ou continuar operações externas. A recomendação de espaço é orientativa: a unidade de modelos pode ser distinta da do Plan-B. O modo online também habilita outros conectores autorizados; o retorno ao offline é explícito. A instalação do Ollama e motores de voz/documentos permanece separada. Referências: https://docs.ollama.com/api/pull e https://ollama.com/library/qwen2.5.

### Alpha 138 — prontidão do motor e proteção de armazenamento

No mesmo painel de preparação, **Preparar motor local** verifica ou inicia o Ollama oficial já instalado sem depender de um arquivo CMD e sem solicitar modelo. É utilizável em modo Offline; se o motor não estiver instalado, o painel oferece a página oficial. A opção **Verificar espaço dos modelos** mede, quando possível, a unidade do destino esperado do processo Ollama iniciado pelo Plan-B no Windows: variável OLLAMA_MODELS efetivamente herdada pelo processo ou pasta padrão do perfil Windows. Nenhum caminho recebido pela API, nenhuma mudança de variável, nenhuma criação de pasta, nenhuma exposição de caminho pessoal no resultado. Se o destino ainda não existir, consulta o ancestral existente; links/redirecionamentos detectados, destinos incertos e falhas produzem resultado desconhecido. A API local do Ollama não confirma a unidade de um processo externo; nesse caso o proprietário precisa verificar espaço por conta própria e marcar a autorização para esta tentativa, sem persistência. Antes do primeiro `/api/pull`, a medida é reavaliada: se disponível e abaixo de 3 GiB (1.5B) ou 5 GiB (3B), bloqueia a transferência mesmo que a opção de espaço desconhecido esteja marcada. Se já houver tag GGUF conversacional compatível, verifica sem download nem exigência de espaço. Medição pontual, não reserva; concorrência, volume montado, configuração externa e alterações futuras podem mudar o resultado. Não instala nem executa o instalador automaticamente. Fonte: https://docs.ollama.com/faq (localização e OLLAMA_MODELS).

### Alpha 139 — instalação assistida do motor Ollama no Windows

No Núcleo → Configurações do Núcleo → Preparação local, permita a rede e consulte o instalador oficial. São três ações independentes: consulta da versão estável, download do `OllamaSetup.exe` oficial com tamanho/SHA-256 declarados no GitHub, e abertura gráfica após nova verificação Authenticode do Windows (publicador Ollama Inc.). Não há execução automática de scripts remotos, instalação silenciosa, atualização de motores existentes ou elevação solicitada pelo Plan-B. A transferência exige espaço medido; se o registro ou a assinatura não forem verificáveis, use a [instalação oficial](https://ollama.com/download/windows).

Após abrir o instalador, conclua ou cancele na janela do Windows, confirme o encerramento no Plan-B e prepare o motor local. O zip não inclui o Ollama nem modelos. Preparação em andamento é cancelada ao voltar offline/bloquear/fechar; uma janela já aberta não é encerrada pelo Plan-B. O arquivo do instalador aberto permanece na pasta temporária do Windows. O fluxo é Windows-only; dispositivos móveis continuam usando a mesma interface e o núcleo do computador.

### Alpha 140 — modelo de voz e idiomas OCR verificados
Em Núcleo > Configurações do Núcleo > Preparação local, o catálogo Windows prepara `ggml-base.bin` multilíngue e os dados `por.traineddata` / `eng.traineddata` do Tesseract portátil. São revisões fixas dos projetos Whisper.cpp e tessdata_fast 4.1.0, com tamanho e SHA-256 fixados. Ative Online para baixar cada arquivo mediante confirmação; a verificação de arquivo existente funciona Offline. Não substitui arquivos existentes, não executa instaladores e não baixa executáveis. A publicação final usa link local sem sobrescrita; se o volume não suportar esse recurso ou não houver espaço comprovado, o Plan-B recusa a preparação. Os arquivos ficam em Dados/Voz e Dados/Documentos/Tesseract/tessdata, sem alterar Tesseract externo ou TESSDATA_PREFIX. Whisper/FFmpeg, Tesseract e Poppler executáveis completos ainda precisam estar instalados; presença de dados não significa funcionamento comprovado. As fontes fixadas são [Whisper base](https://huggingface.co/ggerganov/whisper.cpp/blob/0b364b566045a405be7225ee1e415a073e04da77/ggml-base.bin) e [tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/tree/65727574dfcd264acbb0c3e07860e4e9e9b22185).


### Diagnóstico funcional dos motores locais (Alpha 141)

No Núcleo > Configurações do Núcleo > Preparação local, o painel **Testar motores portáteis** verifica o funcionamento dos executáveis instalados nos destinos fixos do Plan-B. Após confirmação do proprietário, executa testes offline sequenciais de conversão FFmpeg, extração e renderização PDF Poppler, OCR Tesseract em inglês/português e resposta da CLI Whisper (sem inferência). Usa somente áudio, texto e imagem fictícios; não baixa, instala ou executa motores automaticamente. Arquivos ausentes, caminhos bloqueados, idiomas ausentes, execução interrompida e falhas são distintos de um teste aprovado. Os binários devem vir de fontes confiáveis: o teste não é autenticação de editor, sandbox nem garantia de funcionamento futuro.


### Preparação de dados em lote (Alpha 142)

Em **Núcleo > Configurações do Núcleo > Preparação local > Dados de voz e idiomas OCR**, use **Preparar todos os dados ausentes** no modo online. Confirme uma vez a lista e o total de bytes: o Plan-B valida o espaço agregado, prepara os arquivos fixados em sequência e verifica cada SHA-256 antes de publicar sem sobrescrita. Uma falha ou interrupção preserva os arquivos já publicados e não inicia os restantes; retome com nova confirmação dos ausentes. Uma publicação atômica já iniciada pode terminar antes da interrupção. **Verificar todos os dados presentes** funciona offline, sem alterar arquivos; divergências são informadas e preservadas. Destinos bloqueados não entram no lote. Não instala executáveis ou DLLs nem inicia downloads automaticamente.
