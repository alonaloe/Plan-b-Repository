# CORE-001 — eventos confirmados, atualização e navegação
Base DESKTOP-001 (cfd49df), sem alteração de banco, migrações, design principal ou produção.
- Eventos sequenciados no job existente após execução de ferramenta; indicação de falhas sem apresentar tentativa como sucesso. Cada snapshot é validado e consumido uma vez; não reexecuta ferramentas.
- Atualização dos módulos durante a execução e navegação para destinos internos conhecidos, incluindo tarefas, contatos, finanças, trabalho e mapas recém-criados; destino explícito validado. Controle Acompanhar telas permite desativar navegação.
- Uma única instância do chat permanece montada ao alternar tela cheia, painel lateral ou módulo, evitando perda da conversa em andamento. No celular o painel sobrepõe o módulo; fechá-lo permite ver a tela sem encerrar o chat.
- .gitignore protege novos arquivos SQLite, pasta Dados, pacotes e variáveis de ambiente contra inclusão acidental (não corrige arquivos já rastreados).
- Testes locais: node --test tests/nucleo-events.test.mjs (4 casos). CI Windows executa typecheck, testes offline/SQLite/eventos, build, diagnóstico e pacote. Não usa chave de IA ou banco da produção.
## Limites
O contrato é de observação, não autorização de ferramentas. Não há undo nem confirmação granular nesta etapa; não se deve transferir dados reais sem controle de acesso. Eventos persistem no job Netlify, mensagens e logs existentes continuam no banco. Não há garantia de execução exatamente uma vez no servidor; deduplicação de eventos é apenas da interface. Automação de pagamentos, controle de Windows e integrações externas não foram adicionados. O fluxo com provedor real e a interface física ainda precisam de validação.
