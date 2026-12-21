# Alpha 28 — Continuidade de conversa no celular

- Após vincular com permissão de IA, marque Guardar novos diálogos neste aparelho. Desmarcar interrompe novas gravações; dados antigos permanecem até limpar.
- Até 30 turnos completos por instalação. Após o limite ou erro de quota, a resposta fica na tela e não se afirma que foi salva. Exporte texto e limpe para continuar.
- Reabra diálogos armazenados, inclusive com o PC temporariamente indisponível se o vínculo estiver salvo. A leitura local e o botão de captura anterior continuam disponíveis. O histórico não aparece depois de remover o vínculo; ainda pode ser apagado no aparelho.
- Marque o contexto antes de cada consulta: até três turnos do mesmo modelo, primeiros 1.000 caracteres de cada pergunta e resposta. O contexto segue somente para o modelo local autorizado, como dados não verificados, não como fontes de memória. Não confere acesso extra.
- Use Levar pergunta e resposta para captura e Guardar no aparelho para enviar à memória do PC pelo fluxo existente. Não sobrescreve rascunhos; textos acima de 8.000 caracteres precisam ser reduzidos manualmente. Não há sincronização automática de conversas.
- LocalStorage não é criptografado pelo Plan-B. Use apenas dispositivo de confiança; o navegador pode apagar os dados. Exportação contém conversas privadas. O histórico é isolado por origem web e instalação (mesmo navegador/perfil); evite editar simultaneamente em múltiplas abas. Limpar não apaga notas previamente sincronizadas.
- Testes automatizados de armazenamento simulado, isolamento, limites, contexto no Ollama simulado e requisições HTTP reais. Validação física em celular e inferência com modelo instalado ainda pendentes.
