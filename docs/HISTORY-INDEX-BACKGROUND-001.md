# Alpha 68 — HISTORY-INDEX-BACKGROUND-001

Base: Alpha 67, 77271e2bc1498551b3be872845c6e34947dac3c0.

- A Central autoriza explicitamente a execução da fila existente em segundo plano; o servidor local despacha um lote a cada oportunidade (intervalo de cinco segundos, sem sobreposição). Não depende de requisições da tela. Estado e motivo genérico de espera exibidos no painel.
- Espera durante pressão de recursos, trabalho concorrente de voz ou IA; dá oportunidade à voz antes de iniciar o próximo lote. Uma consulta iniciada durante lote ativo pode receber conflito de ocupação, então use Pausar se precisar. Não há interrupção automática do lote por aumento de pressão no meio da inferência.
- Pausa desabilita novos lotes e solicita cancelamento do lote em curso; revisão e cursor confirmados permanecem. Falhas de modelo ou fonte desabilitam execução; nenhum retry infinito. Encerramento do servidor cancela e aguarda trabalho de fundo antes de fechar SQLite. Consentimento de execução é apenas da sessão do servidor; reiniciar exige autorização novamente. A fila permanece no SQLite.
- Teste HTTP/SQLite com Ollama simulado: pressão, prevenção de execução dupla, pausa ativa, falha, encerramento, ausência de execução sem consentimento após reinício, alteração de modelo, conclusão independente da tela. Mantém o endpoint manual da Alpha 67 quando execução em segundo plano desabilitada.
- Limites: fila previamente selecionada, não indexação global; cache 4096 vetores, lotes de duas páginas, sem operação com servidor desligado/PC suspenso. Modelo real e hardware físico pendentes. Sem alteração de schema, main, Netlify, nem dados pessoais.
