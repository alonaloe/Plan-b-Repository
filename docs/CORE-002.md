# CORE-002 — permissões por execução e reversão local
Base CORE-001 (9e460e6). Sem publicação na main, alteração de banco cloud ou integração financeira externa.

## Permissões
- **Consultar:** só ferramentas de leitura/navegação; sem criar notas implicitamente quando o Núcleo local não entende. Histórico de conversa, métricas e logs ainda podem ser gravados.
- **Organizar (padrão da interface):** criar/editar registros comuns, registrar despesas/receitas e horas (lançamentos contábeis, não transações bancárias), relacionar cartões, memória e melhorias.
- **Administrar:** também configurar o Plan-B, aprender lições e criar/editar mini-apps. Exige confirmação na interface para aquela mensagem e volta a Organizar no próximo envio. Exclusão automática de cartões permanece bloqueada em todos os modos. A exclusão manual continua disponível.
- O servidor cloud filtra ferramentas oferecidas ao modelo e aplica uma segunda verificação em runTool; ferramentas desconhecidas falham por padrão. Se o cliente antigo omitir a permissão, assume Consulta. O modelo não pode escolher o modo. A política é escopo do Núcleo, não autenticação/RBAC do aplicativo. A API ainda não prova identidade nem a confirmação de interface, e quem tem acesso ao servidor pode formular pedidos. A evolução diária e endpoints manuais não são controlados por esta política.
- Eventos de ferramenta distinguem bloqueio, falha e confirmação. Logs registram ID da execução, ferramenta, modo e resultado, sem incluir argumentos. O envio online com resultado incerto deixa de repetir automaticamente a operação offline; idempotência no backend cloud ainda não está resolvida.

## Desfazer no Desktop
A rota local de criação aceita somente cartões, lançamentos contábeis e registros de trabalho. Usa uma transação SQLite para salvar registro, identificador aleatório de reversão e log. A confirmação humana de desfazer chama uma rota separada. Na transação de reversão, verifica se o registro ainda corresponde ao criado (hash), se o identificador não foi usado e se não há relações formais de cartão (arquivos, links ou chamadas). Não executa exclusão em cascata. O identificador fica ligado à mensagem local, permitindo desfazer após reiniciar; o JSON exportado não contém identificadores. A cópia integral da pasta Dados inclui o histórico de reversões.
- Sem undo cloud ou fila web offline nesta etapa; registros editados ou com dependências exigem revisão manual. Referências livres contidas em texto/mini-apps não podem ser inferidas. Os logs e as mensagens não são trilha inviolável.
- Não é autorização financeira nem reversão de pagamentos externos, nem confirmação granular para toda edição. A autenticação/isolamento de usuário, proteção de jobs, controle de concorrência e outras reversões continuam pendentes.
- Testar com dados fictícios somente; não usar dados pessoais em uma instância pública.

## Testes
Local Node 24: 4 casos novos passaram (política, inventário de ferramentas, evento bloqueado, integração HTTP/SQLite com reinício, conflito, anexos, conexões, chamadas, reversão única e exportação sem token). O CI Windows recompila a solução e executa a suíte completa. Teste físico de interface Windows, IA real e navegador ainda pendentes.
