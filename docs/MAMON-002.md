# MAMON-002 — Alpha 13: extratos, conciliação e primeiro adaptador Paper
## Extrato local
Crie conta de ativo no Mamon. Em Extratos, importe UTF-8 CSV normalizado com cabeçalho exato id,date,description,amount, por exemplo:
```csv
id,date,description,amount
example-001,2026-12-01,Depósito,100.25
example-002,2026-12-02,Compra,-25.25
```
Use identificadores estáveis por lançamento, inclusive quando dois lançamentos têm descrição e valor iguais. Não coloque números de conta/cartão no CSV. Suporta aspas, vírgulas, BOM e CRLF; não é importador nativo dos formatos SoFi/Bank of America/Nubank. Até 1 MiB e 2 mil linhas por arquivo. ID por hash, prévia com novos/duplicados/conflitos, confirmação e gravação transacional. IDs iguais com conteúdos divergentes bloqueiam todo o lote. Movimentos ficam em tabela lógica própria e não somam automaticamente no saldo manual nem duplicam os lançamentos Finanças. Conciliação de intervalo inclusivo: saldo inicial + entradas - saídas = saldo calculado; compare com saldo final declarado. O histórico persiste em SQLite; JSON exporta e remapeia vínculos da conta. Para correções de importações, preserve backup antes de importar; edição/exclusão direta de movimentos ainda não disponível.
## Alpaca Paper, integração real preparada
API oficial HTTPS fixa https://paper-api.alpaca.markets; GET /v2/account e GET /v2/positions, autenticação por headers APCA-API-KEY-ID / APCA-API-SECRET-KEY. Nenhum endpoint de ordens nem domínio live. No painel oficial Alpaca, crie/obtenha credenciais Paper (chave PK), então no Plan-B Desktop local > Mamon > Conexões > Alpaca Paper informe as chaves, clique Conectar e consultar. A sessão de até 1h fica somente na memória; desconectar não revoga as chaves no provedor, apenas encerra sessão local. Não enviar chaves ao chat, GitHub ou Netlify. Retorno sanitizado: moeda, caixa, patrimônio/poder de compra virtual e posições; não inclui número de conta. Sem sincronização de valores virtuais com patrimônio real. Erros de autorização limpam sessão; redirecionamentos bloqueados. Consulte apenas sob demanda. Documentação: https://docs.alpaca.markets/us/docs/paper-trading e https://docs.alpaca.markets/us/docs/authentication .
## Outras plataformas
SoFi: catálogo + extrato normalizado; sem autenticação ou API de conta. Composer, Plaid, QuantConnect LEAN e Wealthfront: estado pendente/explícito, sem fingir acesso. Coach é referência sem integração direta. Não se conectou à conta do proprietário nem fez chamadas contra API real durante testes. Testes de Alpaca usam servidor simulado, HTTP e SQLite são reais; validar com chaves Paper no PC. Nenhuma contratação, operação ou transferência realizada.

## Compatibilidade Windows
O primeiro CI atingiu o limite de 8 s em duas consultas PowerShell de inventário. O prazo foi aumentado para 25 s, preservando o cancelamento original. Revalidar no CI.
