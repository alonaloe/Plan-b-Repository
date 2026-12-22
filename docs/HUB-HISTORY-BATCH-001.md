# Alpha 75 — HUB-HISTORY-BATCH-001
Base: Alpha 74, 1357277979415c6db28f9419642a2277b72f0dd1.

- Hub: seleção separada da fila de triagem, até vinte textos da página, total de até 2 MiB (1 MiB por arquivo). Prévia local sem escrita informa títulos, bytes e cópias existentes sem reenviar texto. Digest da prévia vincula seleção, digest da captura, metadados e presença de cópia.
- A confirmação revalida todo o lote em transação SQLite antes de escrever. Se captura ou existência da cópia mudou, nenhuma nova cópia é criada e uma nova prévia é necessária. Identifica cópias reutilizadas sem duplicar; rejeita seleção repetida, vazia, origem conflitante e texto ausente. A operação individual da Alpha 74 usa a mesma validação.
- Nenhum cartão, avaliação ou áudio original é modificado; nenhuma inferência ou acesso externo. A cópia permanece se o original for removido, com aviso explícito. Indexação ocorre após autorização na Central; não integrada diretamente ao Signal.
- Testes HTTP/SQLite: seleção inválida, prévia sem escrita, consentimento, cópia feita entre prévia e confirmação, alteração de fonte, atomicidade, idempotência, preservação de digest de cartões. Mantém teste individual de busca e exclusão. Modelo real e Windows físico pendentes; main/Netlify intocados.
