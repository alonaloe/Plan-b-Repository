# GOOGLE-002 — Alpha 10: Agenda Google no Desktop

## Configuração real (no próprio PC)
1. Abra https://console.cloud.google.com/apis/library/calendar-json.googleapis.com e habilite Google Calendar API em um projeto próprio.
2. Configure a tela de consentimento do Google Auth Platform. Se o app estiver em teste, adicione sua própria conta como usuário de teste; respeite as condições de publicação/verificação do Google.
3. Em https://console.cloud.google.com/apis/credentials crie um cliente OAuth 2.0 do tipo **Aplicativo para computador (Desktop app)**. Baixe o JSON; não publique, não cole no chat e não envie ao GitHub/Netlify.
4. Inicie Plan-B Desktop local > Geografia e Google > Google > Google Agenda. Selecione o JSON e clique Preparar conexão, depois Autorizar no Google. O navegador abre o domínio oficial accounts.google.com. Confirme a conta e a permissão de leitura de eventos.
5. Retorne ao Plan-B e consulte os próximos 30 dias. Escolha o mapa e copie um compromisso individualmente; abra o cartão. Desligue a internet e confira o cartão salvo.
6. Desconecte para encerrar a sessão e tentar revogar o token no Google. Se a revogação falhar, use https://myaccount.google.com/connections para remover o acesso.

## Implementação
OAuth 2.0 Authorization Code + PKCE S256, state aleatório de uso único (5 min), loopback 127.0.0.1 no servidor existente. Só a rota exata GET /oauth/google/callback aceita navegação cross-site, protegida pelo state. URLs do JSON não são utilizadas. Scope calendar.events.readonly, sem refresh token; credenciais/token ficam somente na memória do processo, expiram ou são descartados ao desconectar/encerrar. Sem acesso a Gmail/Drive/contatos ou edição de eventos. Apenas calendário principal, janela de 30 dias, primeira página (até 250), sem polling de dados externos. A UI consulta apenas status local. Campos minimizados: título, início, fim, local; identificador hash para dedupe. Sem conteúdo de descrição, convidados ou links externos executáveis. Cópia local explícita e idempotente por identificador do evento; não é sincronização, não altera fonte nem mescla futuras alterações. Eventos de dia inteiro mantêm a data original no cartão; não são transformados em vencimento UTC artificial. Cartões podem conter dados pessoais e entram no backup/exportação local; ainda não há criptografia de banco/autenticação de usuário.

## Evidência
Testes locais Node 24: OAuth com PKCE, estado inválido/expirado/reutilizado, escopo indevido, revogação, expiracão de sessão; servidor HTTP e SQLite reais com Google simulado, proteção cross-site, importação idempotente, data e fuso, exportação sem tokens/segredos e persistência após reinício. Teste com conta Google real e UI Windows física não realizado. CI Windows executa suíte, compilação e validação de pacote.
Docs: https://developers.google.com/identity/protocols/oauth2/native-app e https://developers.google.com/workspace/calendar/api/v3/reference/events/list
