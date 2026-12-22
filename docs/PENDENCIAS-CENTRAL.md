# Central de Comando — fila de pendências cumulativas
Revisão Alpha 59, 21/12/2026. Esta lista complementa PLANO-MESTRE.md. Não representa promessas de funcionamento em produção. Não eliminar itens sem evidência de conclusão. Cada próxima versão deve atualizar os itens que realmente resolve e registrar novos limites. Prioridades P0 (pré-requisito de uso real ou validação), P1 (núcleo local), P2 (integrações), P3 (expansão). Estados: parcial, pendente, validação física pendente.

| ID | Alpha de origem | Prioridade | Estado | Próximo passo / critério de saída |
|---|---|---|---|---|
| CC-01 | 1–7,21–23 | P0 | validação física pendente | Alpha 56 valida snapshot SQLite por CLI sem restaurar, inventário e restauração automatizada incluindo áudio, transcrição, perfil e vínculos. Instalar pacote em Windows real, testar backup/restauração e atualização preservando dados, desligar internet e reabrir, testar supervisor e reinício. |
| CC-02 | 1–7,21–22 | P1 | parcial | Instalador EXE único e preparação verificável de runtime, IA e voz; atualizações autenticadas, rollback e migrações. |
| CC-03 | 4–7 | P1 | parcial | Mouse/teclado e lançamento de programas via AutoControl existentes, validar fisicamente e ampliar captura/OCR/IA visual e controle de janelas com ações auditáveis e parada. |
| CC-04 | CORE-001/002,49–50,57 | P1 | parcial | Eventos de interface, painel de estado, erros e fila consolidada na Central de Comando; Alpha 49 integra resumo e retomada de triagem no painel; Alpha 50 integra estado e pausa/retomada de voz; Alpha 57 integra catálogo local e verificação de backup sem bloquear servidor; desfazer mais mutações, idempotência e testes de sessão. |
| CC-05 | 8–9 | P1 | parcial | Ollama local instalado no PC, avaliar hardware e testar inferência real; catálogo de IA e roteamento por capacidade/custo; conectores externos separados. |
| CC-06 | 10 | P2 | parcial | Validar Google Agenda com conta real; armazenamento seguro de tokens, múltiplas contas, sincronização e demais serviços oficiais Google. |
| CC-07 | 9–11 | P2 | parcial | Mapa geográfico: rotas, camadas e tiles licenciados offline; veículos e seguros: importação de anúncios, pesquisa/comparação via fontes permitidas, sem fingir integração Marketplace. |
| CC-08 | 12–13 | P2 | parcial | Contas/valores, recorrência, extratos e conciliação; integração SoFi e outras instituições por APIs autorizadas, dados de mercado licenciados, monitoramento e simulações. Sem ordens/transferências reais automáticas. |
| CC-09 | 14–15,22 | P1 | parcial | Autopilot contínuo com fila durável, regras, notificações, revisão e parada; diferenciar servidor encerrado/PC suspenso, não prometer execução nessas condições. |
| CC-10 | 16–30,50–51 | P0 | validação física pendente | Alpha 50 centraliza a fila de voz; testar microfone, Whisper, TTS, fila e chat real no telefone; acesso privado HTTPS/Tailscale configurado pelo proprietário, pareamento, revogação e recuperação. |
| CC-11 | 23–30 | P1 | parcial | Sincronização autenticada bidirecional de dados, conflitos, tombstones, ids estáveis, recuperação de ponte e retomada após falhas. |
| CC-12 | 31–35,53–55,58 | P1 | parcial | Alpha 53 salva relações confirmadas do Hub na rede existente; Alpha 54 exporta/restaura vínculos de cartões e arquivos intactos (voz exige backup físico), capacidade de 2.000; Alpha 55 inclui perfil opcional no backup JSON, restaura somente se ausente e permite revisão manual de conflitos, vínculos semânticos no celular, sugestões relacionais e Alpha 58 integra perfil explicitamente às consultas semânticas e retomadas; faltam outros fluxos e validação real. |
| CC-13 | 36–43,52,58–59 | P1 | parcial | Busca semântica com ranking global e índice incremental; retomada de consulta individual Alpha 43; Alpha 52 conecta a pesquisa semântica ao Hub; Alpha 58 adiciona perfil contextual opcional; Alpha 59 permite selecionar até três consultas arquivadas com referências individuais; faltam navegação automática de cadeia, critérios de recuperação, expansão paginada do histórico e avaliação da janela de contexto do modelo real. |
| CC-14 | SEC-001 | P0 | pendente | Login, isolamento de usuário, controle de operações, proteção de credenciais e dados, revogação, testes de autorização antes de publicar dados reais/acesso remoto. |
| CC-15 | MEM-001/002 | P1 | parcial | Importação privado-local de exportações maiores, PDF/MD/TXT, anexos e origens, prévia de deduplicação; sem acesso automático a conversas privadas de outras contas. |
| CC-16 | 8–43 | P0 | validação física pendente | Testar toda a sequência no Windows real e telefone, registrar modelo/pacote e resultados; distinguir teste automatizado de modelo e hardware reais. |
| CC-17 | 44–53 | P1 | parcial | Hub de recepção e triagem: texto/link/áudio, estado e rota implementados. Alpha 45 adiciona triagem consultiva de uma captura e duplicatas textuais; Alpha 47 acrescenta fila local e relações lexicais; Alpha 48 persiste fila e permite retomada explícita; Alpha 49 conecta a fila à Central; Alpha 51 envia revisões de voz como notas vinculadas e idempotentes; Alpha 52 pesquisa memória por significado, incluindo arquivos por opção explícita; Alpha 53 grava conexões confirmadas sem duplicar vínculos; faltam evidências externas verificadas, duplicatas semânticas, anexos adicionais e importação voluntária. |
| CC-18 | 45–46 | P2 | parcial | Alpha 46: importação manual de texto TXT/JSON, origem, seleção, prévia e deduplicação. Pendentes compartilhamento específico de dispositivos, anexos, reverter lote e mecanismo compatível com Signal sem acesso privado automático. Ver IMPORTACAO-DISPOSITIVOS.md. |

## Ordem recomendada
1. Núcleo com memória e continuidade; índice e preferências locais.
2. Central de Comando: painel integrado de estado, tarefas, diagnósticos, backlog e controles da versão.
3. Preparação/validação física, ponte privada e segurança.
4. Automação Windows, voz e sincronização confiável.
5. Conectores Google e demais IAs, inteligência de mapa, veículos e financeiro/Mamon.
Não armazenar perfil pessoal, conversas privadas ou chaves neste arquivo/repositório. Não alterar main ou publicar Netlify sem solicitação.
