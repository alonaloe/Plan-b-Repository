# Plan-B 2.5 — revisão visual (Alpha 167 candidata)
Base publicada: Alpha 166, preservando a correção de continuidade ChatGPT, estados e segurança. O trabalho experimental do motor local permanece separado.

## Identidade visual
- 17 módulos + ChatGPT = 18 gravuras exclusivas, em WebP local e quadrado de 320px. Seis símbolos da atlas anterior foram extraídos; 12 novas gravuras originais foram geradas com a mesma linguagem de xilogravura colorida, azul-petróleo, ouro, rosa/creme e hachuras. As imagens originais permanecem no projeto/arquivos. Nenhum símbolo é reutilizado como arte principal.
- Retirada da antiga sobreposição de ícones sobre a imagem (duas cartas usavam BookOpen); cada cena é seu próprio símbolo funcional. A Lua, O Mago, A Estrela, A Justiça e demais títulos foram preservados.
- Estrutura única e previsível: título do arcano, imagem, nome funcional e descrição. Quatro linhas de grade, áreas reservadas, quebra de texto, sem setas redundantes. Se a fonte aumentar, conteúdo cresce sem truncar.
- Molduras, fundo, espaçamento, nav, painéis e Núcleo central usam paleta e larguras coerentes no tema tarô. Modo clássico permanece disponível e independente; a barra Android nativa conserva o tema anterior nesta etapa.
- Abaixo de 340px, uma coluna para preservar legibilidade; em telefones maiores duas; desktop/tablet se ajustam à largura.
- 18 arquivos com hashes únicos, total aproximado de 0,84 MB; build embute imagens, sem rede.

## Validação
- Testes de preferência/visibilidade e identidade dos módulos; 18 hashes diferentes, WebP com tamanho limitado; TypeScript e build.
- Smoke Android deve verificar todas as 18 imagens carregadas, dimensões 320x320, URLs únicas, correspondência do módulo e ausência de sobreposição dos elementos. Mantém teste de entrada real, navegação, modo clássico e persistência.
- Preview local impedido por ausência do binário Chromium (o lançador existe mas o executável não); teste visual Android ainda pendente. Não declarar avaliação visual em dispositivo físico.
- Checklist físico: 320/360/390 dp, tablet/desktop, fontes ampliadas, títulos longos, margens da Central e Núcleo, imagens sem duplicação, navegação e voz, ChatGPT, recuperação de conexão, modo clássico e atualização com dados preservados.

## ChatGPT interno — continuidade e menor trabalho duplicado (Alpha 167)
- Se uma conversa já estiver aberta na página inicial, o Painel ChatGPT reaproveita o mesmo WebView vivo, sem abrir novamente o endereço ou reenviar mensagens. A página de trabalho separada fica livre até navegar explicitamente.
- Ações de dividir, alternar e aguardar recuperação conservam a instância, cookies, rascunho e DOM enquanto o Android mantém o processo vivo.
- Avisos de rede não provocam atualização de layout quando seu texto/visibilidade não mudam; endereço digitado não é sobrescrito por finalização de carregamento enquanto o campo está em foco.
- A recuperação continua explícita, sem repetição automática de prompts, sem alterar TLS, regras de origem ou isolamento do banco.
- Smoke Android: reprodução com DOM de teste no endereço ChatGPT (sem contato com conta pessoal), contador assíncrono, troca de painel, divisão, cancelamento de recuperação e preservação do rascunho, sem segundo carregamento externo. A disponibilidade e latência de respostas reais dependem da rede, WebView e do serviço ChatGPT; medir no telefone.
