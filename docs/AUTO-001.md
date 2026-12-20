# AUTO-001 — AutoControl local (Alpha 4)
Base: DESKTOP-002. Objetivo: primeiro inventário do computador e leitura de arquivos com autorização explícita, sem alterar o React/Netlify nem os dados do usuário.

## Como testar no Windows
1. Extraia a Alpha 4 em uma nova pasta e abra AutoControl.cmd (ou opção 8 no Launcher).
2. Crie uma pasta de teste com um arquivo texto fictício e autorize apenas essa pasta quando solicitado.
3. Liste a pasta, visualize o texto por caminho relativo, tente acessar ../arquivo.txt (deve ser bloqueado).
4. Solicite a lista de processos ou janelas e confirme cada consulta. Títulos podem ser sensíveis e aparecem apenas no console. O inventário depende das janelas visíveis para a sessão Windows atual.
5. Revogue a autorização ou encerre com opção 0/Ctrl+C. Autorizações não persistem entre sessões.
6. Consulte Dados/AutoControl/atividades.jsonl: os logs registram horário, operação, status, sessão e contagem, sem caminhos, títulos ou texto lido. Faça cópia separada desse log se desejar preservá-lo; o snapshot SQLite não o inclui.

## Limites
Sem acesso remoto, execução arbitrária, manipulação do mouse/teclado, alteração de arquivos, upload ou integração direta com modelos. Arquivos de texto pequenos são lidos apenas dentro da pasta autorizada; o filtro de nomes sensíveis é uma defesa adicional, não identifica todos os segredos que possam estar no conteúdo. Não autorize pastas contendo informações pessoais. Raízes de unidade, caminhos de rede, links e junções são bloqueados. O inventário usa consultas PowerShell fixas, com timeout e limitação de saída. A parada revoga a sessão e cancela operações pendentes quando possível. Não é uma sandbox do sistema operacional.
 
## Validação
Testes automatizados em tests/autocontrol.test.mjs: escopo, autorização, leitura, bloqueio de caminhos, privacidade de logs, parada durante operação e inventário Windows (CI). Um teste no computador físico com sessão gráfica continua necessário. Sem acesso aos dados reais do usuário.
 
## Próximo incremento
Integração do relatório de capacidades ao Núcleo local, com consentimento por operação; avaliar ações de escrita reversíveis e controle de interface depois de confirmação de escopo, auditoria e teste físico. Nenhum acionamento remoto implícito.
