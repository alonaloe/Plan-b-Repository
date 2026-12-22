# Alpha 58 — SEMANTIC-PROFILE-001

Base: Alpha 57, commit 5655c892c32e74f29b4ba083a51f74bac44a407a.

- Perfil opcional no Núcleo semântico e na retomada do histórico.
- O desktop revisa o perfil salvo e pede consentimento específico para cada consulta; omitir o digest preserva o fluxo anterior.
- O servidor carrega o perfil do SQLite local, não aceita conteúdo de perfil no corpo do pedido, valida digest antes e depois da consulta. Se houver mudança concorrente, responde 409 sem novo ticket de arquivamento.
- O cliente Ollama já separa preferências de fontes, histórico e pergunta. Não inclui perfil nos embeddings/cache. A resposta indica se o perfil foi aplicado.
- A preferência não concede permissões. Nenhum perfil real ou dado pessoal foi usado. O arquivo semântico não copia o objeto de perfil diretamente, porém o modelo pode incorporar preferências ao texto que o usuário decidir salvar.
- Perfil não transmitido à Netlify, API de IA externa ou telefone neste incremento; o serviço local Ollama deve estar configurado no computador.
- Teste HTTP com SQLite real temporário e Ollama simulado: inclusão/omissão, digest inválido e desatualizado, alteração e remoção durante inferência, ausência de perfil nos embeddings e no arquivo de teste.
- Pendente: validação do modelo real e da interface/instalação no Windows físico, histórico multietapa e recuperação de várias consultas.
