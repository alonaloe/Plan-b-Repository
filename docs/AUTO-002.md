# AUTO-002 — Núcleo + AutoControl (Alpha 5)
Base cumulativa: AUTO-001, PR #9. A interface pública original e a API Netlify permanecem sem as rotas AutoControl.

## Entregas
- Painel recolhível AutoControl AI no Núcleo Desktop, com atualização manual de histórico e consultas de contagem de processos e janelas após confirmação na interface.
- Comando local "status autocontrol": consulta o histórico recente e explica as capacidades, sem disparar inventário ou comandos do sistema.
- API local GET /api/autocontrol/status e POST /api/autocontrol/inventory, restritas a localhost e verificações de origem já existentes. Inventário aceita somente tipo fixo e confirmação; parâmetros extras, URLs adicionais, comandos arbitrários e acesso a arquivos não existem.
- O resultado de inventário só contém tipo, contagem, limite e horário. São até 200 processos e 100 processos com janela principal; a consulta não enumera todas as janelas do sistema. Não expõe nomes, títulos ou PIDs à interface.
- Resumo lê no máximo os últimos 64 KiB e 120 linhas completas do log. Retorna contagem de eventos concluídos, bloqueados/falhos e cancelados, e último evento válido. Não infere presença de uma sessão CLI ativa. Os logs permanecem fora do snapshot SQLite.

## Teste manual
1. Fechar a Alpha anterior; extrair Alpha 5 em pasta nova ou instalar pacote Alpha 5 pelo Launcher Alpha 4 (verificar versão e criar backup; manter a pasta Dados).
2. Abrir o Núcleo e expandir AutoControl AI. Atualizar histórico. Digitar "status autocontrol" e verificar resposta local.
3. Clicar Contar processos, cancelar a confirmação; nenhum inventário deve ocorrer. Repetir e confirmar. Fazer o mesmo com Contar janelas.
4. Abrir AutoControl.cmd separado, autorizar uma pasta fictícia, listar e revogar. Retornar ao painel e atualizar histórico. Não deve exibir caminhos, nomes de arquivos ou textos.
5. Desconectar internet, repetir. Verificar que nada é enviado à nuvem.

## Limitações
Confirmação é uma ação da interface, não autenticação de processos locais; localhost não protege contra software malicioso que já roda no PC. Nenhum acesso remoto, leitura de arquivo via web, automação de GUI, escrita ou IA generativa local. Ainda não há teste no computador físico nem integração em produção. Registro é diagnóstico local, não trilha de auditoria inviolável. Use dados fictícios até autenticação e isolamento.
