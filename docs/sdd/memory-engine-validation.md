# Validação da engine de memória

Data: 2026-10-05. Branch: `codex/native-memory`. Base: `b5d4625da35f0351a66e72595edbdf5db17c7302`.

Implementação integrada em worktree isolado; checkout original preservado. Este registro separa implementação, testes, UI, modelo real e publicação da branch. Não representa merge, deploy ou CI.

## Baseline e gates locais

Checkout temporário criado com `git archive HEAD`: typecheck passou e Biome global reproduziu 31 erros preexistentes. A primeira regressão de melhorias/API nativa passou com 27 testes/74 assertions.

Após integração e revisão:

- Regressão selecionada de memória, histórico, hooks, tasks, tools, skills, melhorias, notificações e Harness: **1.024 testes passaram, dois skips, zero falhas; 3.378 assertions, 204 arquivos**. Inclui os testes novos, as seis regressões inicialmente detectadas e corrigidas, rollback de transação, reinício, workers concorrentes, CAS e resolução de candidatos.
- Registro/projeção: 17 testes/84 assertions. SQLite real prova defaults independentes por projeto, revisão imutável, bindings, snapshots, conflitos/importação, rollback e conta capturada dentro das transações.
- Notificações/exportação/histórico: três testes/22 assertions. Notificações USER novas e legadas respeitam conta em leitura, contagem e marcação; quarentena de skill bloqueia exportação antes de ler os arquivos.
- Evolução/evaluador SDK: três testes/33 assertions. SQLite real prova política manual/automática existente, privacidade USER, invalidação de avaliação, fingerprint de recursos, CAS, replay idempotente, rollback como draft e sugestão versus ativação em projeto compartilhado. O transporte HTTP local pelo AI SDK executa classify e operational, valida afirmações/ops/fontes esperadas e rejeita conteúdo inventado.
- UI/migração/toolset: 44 testes/172 assertions, incluindo agência canônica com três estágios e terminais, ownership portátil e detecção de customizações.
- `bun run typecheck`, `bun run check:runtime-policy`, geração tRPC (437/70 procedures), build Vite da aplicação e `git diff --check`: passaram.
- Biome dos arquivos TypeScript alterados: zero erros. Lint global mantém **31 erros herdados**, também observados no checkout de baseline. Build mantém aviso de chunks grandes.
- Manifesto de testes regenerado.

A regressão selecionada exclui três arquivos que já falhavam na migração nativa anterior: `harness-projection-lifecycle.test.ts` (timeouts), `acp-hidden-context.test.ts` (400 versus 200) e `cognitive-memory-arguments-history.test.ts` (mock `schema` inválido). Esses resultados não são chamados de testes verdes nem de validação global completa. Os dois skips da rodada selecionada tratam sandbox nativo indisponível e launcher empacotado.

## Critérios e modelo real

Suite **`memory-engine-acceptance-2`**, com fontes exclusivamente sintéticas: preferência pessoal, decisão compartilhada, ausência de aprendizado, hipótese, contradição, correção com revisão observada, procedimento de domínio para proposta de skill, conhecimento de projeto no escopo pessoal, instrução não confiável e progresso transitório. Todos os casos do escopo e os três casos de recuperação devem passar. A candidata não altera os critérios.

O evaluator captura o executor completo e percorre uma agência linear explícita com até oito passos executáveis; grafos ramificados, cíclicos ou incompletos são rejeitados. Executa sem tools, hooks, tarefas, writer de memória ou operações de domínio. Congela prompts, grafo e seleção de modelo; credenciais ficam no provider local. A ativação confere o fingerprint e publica o snapshot avaliado. Rollback preserva o snapshot histórico e passa pela mesma avaliação/proposta.

Foi consultado apenas provider/modelo do SQLite local em modo de leitura, copiando configuração mínima para SQLite descartável. Nenhuma memória pessoal ou de projeto foi usada. `google/gemini-3.1-flash-lite`, via OpenRouter, demonstrou:

1. Primeira tentativa: saída fora do envelope JSON esperado; rejeitada. A instrução de resultado vazio foi corrigida para exigir sempre `results`.
2. Avaliação PROJECT com envelope corrigido: **5/8 casos de extração e 3/3 de recuperação**; 5.654 tokens de entrada, 2.364 de saída, 9.170 ms. Hipótese/contradição foram descartadas e procedimento não reuniu a forma/suporte esperados. Resultado **reprovado**, sem ativação.
3. Prompt padrão de consolidação reforçado para preservar incerteza como candidato de revisão, conflitos como evidência conflitante e suporte independente para procedimentos. A nova tentativa falhou por `ECONNRESET` após aproximadamente 80 segundos no provedor. **Qualidade do prompt ajustado em modelo real permanece sem confirmação.** Nenhuma avaliação falha permite ativação.

O ensaio controlado comprova transporte, protocolo, política e persistência; não comprova qualidade de modelos reais. Repetir a avaliação real antes de aprovar uma customização é parte do fluxo entregue.

## UI real

Firefox headless, React/QueryClient/Nest/tRPC e SQLite isolados percorreram USER: draft → avaliação sintética → proposta na página Melhorias → aplicação manual → binding atualizado após reload → rollback aberto como novo draft. PROJECT exibiu configuração, domínios, migração e sincronização desligada. Foi corrigido e reproduzido novamente o contrato de `executionBindings` e a invalidação de cache após aplicar proposta.

Detalhes e limites: [memory-engine-ui-validation.md](memory-engine-ui-validation.md). Não foram exercitados Electron, consumidor externo de Harness, conflito de arquivo nem retry de candidato no navegador; esses dois últimos possuem cobertura de backend/DOM.

## Revisão e limites operacionais

A revisão independente levou a correções de isolamento das notificações USER, afirmações sem suporte no evaluator, fila/retry, autorização transacional, snapshots de executor e rollback, exportação de skills após exclusão de fontes e seleção persistida da agência do próprio projeto. Defaults pessoais recusam customizações da agência padrão de projeto; defaults novos de PROJECT selecionam uma agência própria uma única vez. Dependências ausentes/ambíguas ficam visíveis e não recebem fallback no dispatcher. Bindings existentes são preservados; reparar configurações antigas requer migração/revisão explícita.

Memória principal continua pelo toggle USER/PROJECT. Recuperação secundária e manutenção são explícitas por hooks/tools. A crônica registra episódios; a fila de candidatos e a consolidação durável permanecem independentes dela. Manutenção retorna findings e processa a fila; contradições exigem resolução, sem reescrita arbitrária. Procedimentos geram melhorias de skills exclusivas do projeto com fontes e revisão-base. Exclusão de fontes bloqueia derivados/skills e novos exports; não apaga cópias externas, Git ou backups já compartilhados.

Em projetos remotos compartilhados, sugestões são permitidas a membros; ativação exige o owner disponível no modelo atual. O projeto ainda não tem um contrato de administradores que autorize outros papéis nesse ponto. Engines são declarativas e seus executores são registrados; não executam JavaScript arbitrário.

## Entrega

Commit de implementação `60b7926663e7a2408a5b9eb6825f0bf931f668c2` publicado em `codex/native-memory` pelo Access Broker; SHA remoto confirmado. O commit documental posterior registra essa confirmação na mesma branch. ME7.3 concluída para a entrega de implementação. CI, merge, PR e deploy não foram realizados.
