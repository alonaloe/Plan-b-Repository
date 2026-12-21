# CC-18 — Entrada voluntária de memória de outros dispositivos
## Princípio
O Plan-B organiza o material que o proprietário escolheu enviar, preservando autoria e origem, para liberar tempo para leitura e trabalho criativo. Não coleta em segundo plano mensagens privadas de outros aplicativos.
## Signal
A documentação oficial informa que a exportação de dados da conta não contém mensagens ou mídias; o histórico pode ser transferido/restaurado por mecanismos próprios, e a vinculação de um dispositivo Signal pode sincronizar histórico. Isso não constitui uma API oficial de exportação de conversas para Plan-B. Não prometer importação completa, não extrair chaves, não contornar criptografia ou ler o banco Signal automaticamente.
Fontes verificadas em 21/12/2026:
- https://support.signal.org/hc/en-us/articles/5538911756954-Requesting-your-account-data
- https://support.signal.org/hc/en-us/articles/360007059752-Backup-and-Restore-Messages
- https://support.signal.org/hc/en-us/articles/360007320551-Linked-Devices
## Etapas planejadas
1. Captura manual via texto/link, já existe no Desktop e na ponte privada do celular; copiar/colar conteúdo selecionado do Signal é a alternativa inicial. A importação não retira conteúdo do Signal.
2. Compartilhamento voluntário para Plan-B a partir de apps/dispositivos, se houver suporte do dispositivo/navegador; avaliar PWA share target ou aplicativo Android próprio, arquivos TXT/JSON e anexos com prévia. Não afirmar suporte antes de testar.
3. Importação em lote de arquivos disponibilizados pelo proprietário: prévia local, tipos permitidos, limites, origem, seleção, deduplicação, recibo idempotente e opção de cancelar. Dados de terceiros exigem tratamento cuidadoso; nada em GitHub/Netlify.
4. Ponte privada autenticada com pareamento/revogação, envio explícito, fila offline, sincronização e testes reais. Privacidade e controle de acesso antes de dados sensíveis; dados recebidos fora do Signal não herdam automaticamente a criptografia dele.
5. Só avaliar importador específico Signal após comprovar mecanismo legítimo de exportação local compatível e consentimento próprio. Sem monitoramento de notificações, captura furtiva, credenciais ou modificação de Signal. Nenhum acesso à conta nesta Alpha.

## Progresso Alpha 46
Importação manual de TXT e JSON genérico (lista de strings), ou texto colado, com prévia, seleção, origem declarada, dedupe de texto e recibos. Sem ler backup ou exportação proprietária do Signal. Anexos, compartilhamento nativo, importação de estrutura de mensagens e reversão por lote continuam pendentes.
