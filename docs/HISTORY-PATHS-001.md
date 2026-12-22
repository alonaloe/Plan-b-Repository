# Alpha 62 — HISTORY-PATHS-001

Base: Alpha 61, cfc6b601d5b00906bf28800ae92ac80fd3960319.

- Exploração offline de caminhos por busca em largura a partir de 1–3 consultas já revisadas. Profundidade 1, 2 ou 3; máximo de 30 consultas adicionais, com indicação de corte.
- Retorna um menor caminho registrado por consulta (empates em ordem das origens e ID de vínculo decrescente), IDs dos vínculos e títulos de cada passo. Nenhuma consulta duplicada, nenhum ciclo, nenhum acesso a outras origens neste painel.
- Valida digest de cada fonte e vínculo. Não atravessa conexões obsoletas, ausentes, ou cartões/outros arquivos. Informa quantidade de vínculos indisponíveis encontrados no trajeto examinado.
- Nenhum texto de arquivo é retornado pela exploração; títulos, IDs e digests apenas. A revisão da consulta antes de inclusão no contexto segue as Alphas 59–61. O caminho é uma fotografia da rede no momento da busca, não inferência de relação direta; não há nova gravação ou modelo de IA.
- Teste HTTP com SQLite real temporário: importação/remapeamento, profundidades, menor caminho, ciclo, múltiplas origens, exclusão de outra origem, limite, reinício, remoção de fonte intermediária, zero embeddings, vínculo e original preservados.
- Pendente: teste físico da interface Windows e qualidade de modelos reais; seleção de vários caminhos alternativos e integração contextual de caminhos completos. Nenhuma alteração no formato do banco ou backup.
