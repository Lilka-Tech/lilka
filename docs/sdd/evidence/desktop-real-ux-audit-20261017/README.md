# Auditoria funcional e UX do desktop — achados

Os documentos abaixo registram erros, lacunas e oportunidades encontrados no app instalado, com reprodução e evidência. A auditoria usa projetos e conteúdo sintéticos; não constitui aprovação de todos os recursos.

- [Harness, agentes e agências](harness-findings.md)
- [Hooks, memória, crônicas e Computer Use/History](hooks-learning-findings.md)
- [Browser, marketplace, plugins, MCP, providers e Knowledge](browser-marketplace-findings.md)
- [Desktop, arquivos, editor, terminal e administração remota](desktop-shell-findings.md)

## Problemas que exigem prioridade

- Cancel/Stop não está disponível no fluxo Work de agência ativa (H-F14).
- Subagents oferecidos ao executor ACP falham antes de criar workers (H-F12).
- Referências de elementos do browser podem apontar para BODY e uma operação de digitação pode substituir o conteúdo da página (BROWSER05).
- Crônicas exigem configuração de um curador global sem caminho de UI utilizável (HL02/HL10).
- Computer Use abre o aplicativo, mas a leitura de acessibilidade termina em timeout sem diagnóstico acionável (HL12).
- Upload gerenciado de Markdown para Knowledge falha antes de criar a fonte (KNOWLEDGE01).
- Bind de plugin pode permanecer visualmente ativo sem permissão efetiva após editar outras capacidades (PLUGIN01).
- Timeline pode exibir erros em tarefa concluída; falhas de hook podem deixar trace running sem vínculo com a conversa (H-F10/H-F13).
- Falha semântica de script encapsulada pelo proxy pode aparecer como sucesso no journal e não disparar `tool_calling_error` (HL17; sintoma relacionado a BROWSER04).

## Correções bloqueantes encontradas durante a auditoria

Foram necessárias correções de proprietário do projeto, contexto confiável das tools do browser, metadados internos de steps, URLs de áudio no desktop, origem da administração remota, ordenação da entrada do terminal, ciclo de vida/sincronização do Monaco e escopo de agentes criados dentro de projeto. Cada domínio registra o reteste e seus limites; correção em fonte isolada não equivale a aprovação de toda a superfície.

## Leitura sem dupla contagem

H-F05 e HL01 descrevem o mesmo defeito de proprietário. H-F06 e HL04 descrevem o mesmo seletor de agente para hook pessoal. H-F07 e HL07 descrevem a mesma autorreferência de hook. H-F08 e BROWSER03 descrevem o mesmo contexto de projeto perdido. HL02 e HL10 aprofundam o mesmo bloqueio de Crônicas. Demais evidências repetidas devem ser agrupadas pela causa antes de criar issues.

A cobertura operacional e os IDs dos cenários ficam em [índice de evidências](../../../../output/desktop-real-ux-audit-20261017/audit-index.md). Recursos sem pré-requisito disponível estão identificados como bloqueados, não como testes aprovados.


## Complemento solicitado pelo usuário

- Nome do app relatado como `lilka.app`; esperado nome de exibição `lilka`, sem extensão. Investigação/correção em [Apple e identidade do app](apple-branding-followup.md).
- Screenshot fornecido mostra controle pequeno no canto superior esquerdo, próximo aos controles da janela. O usuário determinou remover arquivamento de chats e tarefas, incluindo frontend; dados históricos devem permanecer preservados e acessíveis. Implementação/aceitação em [complemento de arquivamento](user-followup-findings.md).
- Apple Foundation foi um teste e deve sair caso integrado ao app. Não remover provedores genéricos ou credenciais pessoais por associação.
- Word, PowerPoint e Excel entram na extensão da auditoria: [achados Office](office-files-findings.md). Prova de leitura/edição por UI e tools de agente será distinguida dos testes locais de bibliotecas.


### Decisão posterior: Office nativo adiado

O usuário encerrou a frente de Office nesta rodada. A direção do produto é substituir acesso nativo por controle no navegador e tools de serviços como Google Drive e Microsoft 365 Online. Esta decisão não autoriza, por si só, implementar agora a migração ou remover todos os módulos Office.

Os resultados e problemas já identificados permanecem como evidência histórica. Não ampliar correções/testes nativos. Continuar somente nome do app, integração Apple Foundation e remoção de arquivamento de chats/tarefas.
