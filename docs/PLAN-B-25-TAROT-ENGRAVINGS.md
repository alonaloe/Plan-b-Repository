# Alpha 165 — Gravuras de tarot clássico

- Referência visual fornecida pelo proprietário: gravura de alto contraste, céu azul-petróleo, dourado e rosa antigo. A arte nova é original; não inclui a captura de tela, identidade de terceiros, marcas ou texto da referência.
- Seis gravuras (sol/olho, lua/ondas, bússola, balança, lótus/livro, roda solar) em uma única imagem WebP de 768×512, aproximadamente 215 kB, empacotada com os assets React e precache offline. Sem CDN ou download de fontes/arte adicional.
- As 17 cartas existentes conservam nome, símbolo, rótulo, contexto, regra de visibilidade e ação. As seis gravuras são compartilhadas por afinidade temática; os ícones de cada módulo continuam presentes. ChatGPT conserva o fluxo existente, sem alteração de navegador ou credenciais.
- Molduras duplas, paleta azul-petróleo/rosa/dourado, tipografia serifada de títulos, disposição responsiva e contorno de foco. Núcleo mantém o comando de voz e seus estados, com moldura inspirada no baralho. Alternância para o modo clássico e chave de preferência permanecem intactas.
- Não altera o banco, pareamento, arquivos pessoais, Main/Netlify ou fluxos de módulos.
- Verificação local: TypeScript, build, 365 testes (361 aprovados, 4 pulados, zero falhas), atlas WebP confirmado no pacote Android e precache web. Novo teste de mapeamento e smoke instrumentado para todas as cartas, carregamento real da imagem e alternância de tema. Teste instrumentado ainda não executado. Visualização local por Chromium indisponível porque falta o binário; validar dispositivo físico e larguras variadas na próxima compilação.

## Aceitação Android
- [ ] Instalação atualiza sem remover dados da Alpha 164.
- [ ] Inicialização offline e decodificação da gravura sem rede.
- [ ] Todas as cartas visíveis com rótulos legíveis e sem cortes em tela estreita/tablet.
- [ ] Abrir Mapas, Conversas, Espiritualidade, Núcleo e ChatGPT como antes.
- [ ] Alternar modo clássico e reabrir: preferência preservada.
- [ ] Microfone e estados do Núcleo funcionam; preferências/dados reaparecem.
