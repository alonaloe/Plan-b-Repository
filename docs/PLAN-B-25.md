# Plan-B 2.5 — plano de convergência (Alpha 159)

A 2.5 combina as ideias e os fluxos do Lado-B histórico, incluindo trabalho manual do proprietário, com a base React/SQLite Android e as melhorias da análise Netlify. Não substituir nem apagar os dois sistemas de origem. O Lado-B 118 recuperado permanece referência somente leitura; Alpha 158 é o ponto de retorno.

## Identidade e arquitetura
- Android como núcleo portátil, com a mesma interface web compartilhada em outros dispositivos. O armazenamento do PC e da nuvem continua separado até existir sincronização verificada.
- Cartas funcionais originais inspiradas nos arcanos; cada carta representa módulo existente, não uma previsão. Design local, sem fontes novas, animações ou downloads. Paleta púrpura, dourado, jade e azul; respeita cor de destaque e módulos ocultados. Modo clássico reversível e preferência por dispositivo. O navegador interno próprio continua; Opera externo não integrado integralmente.
- Manter banco, esquema, chaves de identidade, sessões do navegador, favoritos, pareamento, backups, captura, relatórios e assinatura da versão. Alteração visual não migra dados.
- Não importar dados/segredos de ambientes reais sem prévia, backup e autorização. O código público não contém arquivos pessoais.

## Fila de convergência
| Ordem | Função histórica ou atual | Situação / aceite |
|---|---|---|
| P0 | Central e navegação | Alpha 159: cartas com rotas e modo clássico; testar Android real, toque, retorno, reabertura e legibilidade. |
| P0 | Preservação do Lado-B 118 | Fonte recuperada separadamente, 49 blocos de teste do legado; ainda não migrado. Inventariar versões antigas e identificar diferenças manuais. |
| P0 | Exportador/importador de Lado-B | Esquema de exportação versionado, origem/revisão, prévia, dados fictícios, deduplicação, rollback e restauração — nenhum registro real migrado sem consentimento. |
| P1 | Conversas, anexos, comprovantes, mapas | Recuperar consultas, arquivos e revisões. Hash, limite, sandbox, vínculo ao cartão e busca offline. |
| P1 | Studio e desenvolvimento | Propostas com evidências (texto/captura selecionada), revisão, preview, autorização, compilação e manifesto assinado. Sem execução irrestrita ou instalação silenciosa. |
| P1 | Navegador próprio | Preservar abas, modo foco, barra de apps e ChatGPT; sessão real e desempenho no telefone a verificar. |
| P2 | Sincronização Android/PC/tablet | Dispositivos pareados, transporte autenticado, revisões, conflitos, revogação; sem sincronizar cookies ou chaves. |
| P2 | Voz, aprendizado, espiritualidade, integrações e automações | Priorizar funcionalidades históricas comprovadas; permissão específica, confirmação de ações sensíveis e testes físicos. |
| P2 | Instalação e atualização | Manifestos assinados, versão monotônica, origem confiável, backup e confirmação do sistema. Android é o primeiro pacote; Desktop/Web compartilham a UI. |

## Gate de cada entrega
- [ ] Testes locais de tipos, build e regressão; relatório de falhas e alertas.
- [ ] CI Android, testes instrumentados de instalação limpa e reabertura, versão do pacote.
- [ ] Verificar preservação de SQLite, favoritos, tema e vínculos; confirmar nenhum dado pessoal no GitHub.
- [ ] Assinar com certificado persistente e verificar APK; publicar manifesto só após sucesso.
- [ ] Teste físico do proprietário, incluindo offline e desempenho; nunca marcar aprovado sem execução.
- [ ] Manter main, Netlify e Lado-B intocados até autorização específica.
