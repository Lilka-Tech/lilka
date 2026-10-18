# Cursor real — QA complementar de 17/10/2026

## Prova executada

O Cursor existente foi lançado por ACP com `cursor-agent acp`, sem alterar seu cadastro no Lilka. O cliente de QA usou workspace temporário vazio, não enviou `authenticate`, não iniciou login e negaria solicitações de capabilities do cliente. Nenhuma credencial foi copiada para a fixture.

Sequência observada: `initialize` → `session/new` → `session/prompt` → resposta exata ao marcador sintético → encerramento. O Cursor anunciou um método de autenticação, mas aceitou uma sessão sem novo fluxo de autenticação. A resposta real terminou com `end_turn`; nenhuma tool ou solicitação de permissão foi recebida.

Esta prova é da conexão e inferência reais pelo protocolo ACP. Não é prova de chat no desktop, do adapter completo Lilka ou de Knowledge no prompt real.

Evidência estruturada: [cursor-live-probe.json](/Users/caleul/Documents/Work/Projects/lilka/output/desktop-real-ux-audit-20261017/cursor-live-probe.json).

## Preservação e limite da observação

Antes/depois foram calculados digests de arquivos candidatos de credenciais/configuração, sem divulgar conteúdo ou hashes. Existia apenas `.cursor/cli-config.json`; seu digest mudou durante a execução do CLI. O QA não escreveu, restaurou ou editou esse arquivo e não iniciou login.

A inspeção posterior revelou apenas metadados de conta em `authInfo` (nomes de campos `email`, `displayName`, `teamId`, `teamName`, `userId`, `authId`) e nomes de caches (`privacyCache`, `autoReviewAvailabilityCache`, `serverConfigCache`). Nenhum valor foi publicado. Não há campo explícito de token/secret/password/API key no `authInfo` observado.

Como a observação anterior guardou somente o digest integral, não é possível determinar retrospectivamente quais campos mudaram nem afirmar que o arquivo permaneceu intacto. A mudança pode corresponder a manutenção normal do CLI, mas isso permanece hipótese. Nenhum snapshot original estava disponível para uma restauração segura; nenhum foi inventado ou restaurado. Novos prompts foram interrompidos após essa constatação.

Evidência: [cursor-live-auth-metadata.json](/Users/caleul/Documents/Work/Projects/lilka/output/desktop-real-ux-audit-20261017/cursor-live-auth-metadata.json).

## Knowledge e pendência real

O teste complementar enviou um Markdown sintético de **581 bytes** pelo endpoint HTTP real da fixture e recebeu **201**. Fixture isolada: projeto `368cd9e2-9c9c-49f9-83e6-6ce58a457c18`, lab `59c1ddbb-60cc-4d54-a494-4313a43ecaa6`, source `0b1de094-6bec-4c44-a529-78b3531e1298`, pasta `/tmp/lilka-plan-ui-fixture`.

O script de QA interpretou incorretamente a resposta de upload como source direto, quando o contrato a envolve em `source`, e tentou processar um ID ausente. Isso é falha do script de QA, não do produto; a source permaneceu `pending`. O responsável pelo QA browser executa processamento/retry e prova de retrieval em outra source independente da mesma fixture.

**Não foi concluída neste lote a cadeia managed upload → grant persistido → retrieval → resposta real do Cursor.** Depois da mudança de digest do CLI, não foram enviados novos prompts nem iniciados logins. A prova do protocolo ACP e a prova HTTP de upload são camadas distintas. Não classificá-las como um E2E único.
