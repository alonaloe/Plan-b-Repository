# Alpha 9 — GEO-001 + GOOGLE-001
Base: Alpha 8 (PR #13). Módulo Desktop "Geografia e Google"; o módulo de quadro Mapas e a UI pública Netlify permanecem preservados.

## Geografia
Cadastro local de lugares com nome, categoria, endereço, notas, coordenadas opcionais (WGS84 decimal) e vínculo opcional a cartão. Filtragem por categoria e texto, lista de locais, marcadores, zoom e foco no local, escolha de coordenadas aproximadas por clique. Validação de par latitude/longitude, persistência no SQLite, CRUD e importação/exportação de backup; ao excluir cartão, mantém o lugar e remove somente o vínculo. Backup remapeia IDs de cartões. O Núcleo local entende "abrir geografia" ou "abrir google".

Base offline mundial: Natural Earth land polygons, escala 1:110 milhões, domínio público. Fonte original:
https://github.com/nvkelso/natural-earth-vector/blob/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_110m_land.geojson
Termos: https://www.naturalearthdata.com/about/terms-of-use/
Transformação: apenas geometrias Polygon/MultiPolygon, coordenadas arredondadas a duas casas decimais, 127 polígonos. Projeção equiretangular Canvas. Made with Natural Earth. Não é mapa de ruas, não mostra trânsito, distâncias ou rotas offline. Zoom e seleção aproximados; cadastre coordenadas precisas manualmente se necessário. Sem coleta automática de localização.

## Google
Hub com Gmail, Drive, Agenda, Contatos, Maps, Docs, Sheets, Tasks, Photos, Gemini, YouTube e Conta Google. Atalhos oficiais abrem serviço no navegador; não significam conexão com a conta. Ação explícita abre Google Maps search ou directions, com api=1 e URL encoding; só após confirmação são enviados endereço/coordenadas ao Google. Nenhuma chave necessária para Maps URLs. Referência https://developers.google.com/maps/documentation/urls/get-started. Não há geocodificação automática, sincronização de dados nem OAuth nesta etapa; implementação OAuth desktop com PKCE e autorização por escopo fica no próximo incremento.

## Testes
Testes automáticos: projeção/reversão, base offline, URL encoding e parâmetros, coordenadas, CRUD, vínculo, persistência, exclusão e restauração com remapeamento. Teste visual e abertura de serviços no Windows físico pendentes. Use dados fictícios até autenticação e isolamento.
