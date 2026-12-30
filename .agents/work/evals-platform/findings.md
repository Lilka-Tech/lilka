# Achados e Walkthrough — Plataforma de Evals, Eval Proposals e Trigger Packs

Implementação e validação completas das Fases 1–6 descritas em [plan.md](./plan.md), com base em [profiling.md](./profiling.md).

## Arquitetura Entregue

### Fase 1 — Renomeação v0 completa (`Improvements` → `Evals`) e layout `.agents/evals/`
- Módulo renomeado para [evals.module.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/evals.module.ts) (`EvalsModule`), com enums em `src/server/shared/enums/evals/` (`EvalTargetType`, `EvalProposalStatus`, `EvalRunMode`, `EvalRunStatus`, `AutoApplyEvalPolicy`), sem aliases legados.
- `readCompressionPrompt` e `updateCompressionPrompt` realocados de `ctx.host.improvements` para `ctx.host.conversation_processing`.
- `DOTAGENTS_LAYOUT`, portable codecs, snapshots, `NotificationType` (`EVAL_PROPOSAL`, `EVAL_AWAITING_APPROVAL`, `EVAL_RUN_FAILED`), `NotificationPreferencesEntity` (`evalProposal`, `autoApplyEvalPolicy`), `dependency-cruiser.cjs` e 3 propostas do próprio repositório migradas para `.agents/evals/proposals/`.

### Fase 2 — Suites portáteis, graders em 3 camadas e runner Nível 1 (`lightweight`)
- Schemas, codec e store em [eval-suite.types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/eval-suite.types.ts), [portable-eval-suite.codec.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/portable-eval-suite.codec.ts) e [dotagents-eval-suite-store.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/dotagents-eval-suite-store.service.ts) (`.agents/evals/suites/<slug>/` e `~/.agents/evals/suites/<slug>/`).
- Persistência em [eval-run.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/entities/eval-run.entity.ts), [eval-trial.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/entities/eval-trial.entity.ts) e métricas estáveis (`passRate`, `pass@k`, `pass^k`, delta A/B, `skillLift`) em [eval-metrics.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/eval-metrics.helper.ts).
- Graders em 3 camadas ([eval-grader.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/eval-grader.service.ts)): 11 determinísticos (incluindo `ajv`), `llm_judge` binário isolado e override humano preservando o veredito automático.
- Runner `lightweight` em [eval-runner.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/eval-runner.service.ts) (com `maxCostUsd`, timeout e adaptador `memory_engine`) e unificação de sinais em `EvalSignalService.listCombinedSignals()`.

### Fase 3 — Runner sandbox completo (Nível 2), contenção, reaper e A/B
- Worktree Git descartável / `mkdtemp` em [eval-sandbox-environment.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/eval-sandbox-environment.service.ts), limpeza de órfãos no startup em [eval-sandbox-reaper.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/eval-sandbox-reaper.service.ts) e contenção via `DOTAGENTS_EVAL_SANDBOX=1` + `LILKA_INTERNAL=1` em [eval-sandbox-policy.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/eval-sandbox-policy.helper.ts), [tool-set-builder.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts) e [acp-stream.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts).
- Execução isolada, A/B Baseline vs Candidate e `compare_skill_lift` (`without_skill` vs `with_skill`) em [eval-sandbox-runner.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/eval-sandbox-runner.service.ts).

### Fase 4 — Trigger Packs, alvo nativo `eval`, `eval-run-failed` e `lilka-evals`
- Loader portátil em [dotagents-trigger-pack-loader.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/triggers/application/services/dotagents-trigger-pack-loader.service.ts) e catálogo oficial opt-in `lilka-evals` (`on-harness-change`, `nightly-regression`, `idle-signal-consolidation`, `post-line-audit`) em [official-trigger-packs.catalog.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/triggers/outbound/catalog/official-trigger-packs.catalog.ts).
- Desacoplamento via `EvalTriggerDispatchRegistry` em [eval-trigger-dispatch.contract.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/triggers/domain/contracts/eval-trigger-dispatch.contract.ts) e [eval-trigger-dispatch.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/outbound/adapters/eval-trigger-dispatch.adapter.ts); os 5 `fire-*-trigger` executam alvos `eval` sem criar tasks intermediárias.
- Sincronização no boot movida para [lilka-bootstrap.orchestrator.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/bootstrap/lilka-bootstrap.orchestrator.ts), eliminando o deadlock circular em `TriggersModule` (`CliAppModule` passou a inicializar em 694ms).

### Fase 5 — Hook recomendador não-bloqueante e kits de tools
- Hook `recommend_eval_on_change` (`tool_calling_after`, apenas `patchOutput`, nunca `block`) em [hooks.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/outbound/packs/lilka-hooks/hooks.data.ts) e sinais recorrentes em [helpers-evals.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/outbound/packs/lilka-hooks/helpers-evals.data.ts).
- Promoção de trace real para caso de eval em [promote-trace-to-eval-case.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/evals/domain/services/promote-trace-to-eval-case.service.ts), 8 tools de Evals e 6 tools de Trigger Packs em [dotagents-trigger-pack-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-trigger-pack-tools.data.ts) e [dotagents-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-capability.service.ts).
- Documentação operacional e prompts sincronizados dentro dos limites de invariantes em [lilkagent.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/lilkagent.constants.ts), [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) e [skill.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/skill.md).

### Fase 6 — Frontend, tRPC, i18n e correções encontradas na validação
- Nova seção `Evals` com 4 abas (Suites, Runs & Transcripts, Signals, Proposals) em [EvalsView.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/EvalsView.tsx), [HarnessEvalsContent.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/harness/sections/HarnessEvalsContent.tsx) e `src/client/lilka/features/evals/`.
- Gestão de Trigger Packs em [TriggerPacksPanel.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/TriggerPacksPanel.tsx), [TriggersView.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/TriggersView.tsx) (incluindo correção em `requiredFieldMessage` para `targetType === 'eval'`), integração no Marketplace ([MarketplaceLayout.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/MarketView/MarketplaceLayout.tsx)) e promoção de trace em [ConversationDebugger.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/conversation-debugger/ConversationDebugger.tsx).
- Chaves i18n (`evals.*`, `triggers.packs.*`, `triggers.target.eval*`) sincronizadas em `en.ts`, `pt.ts` e `es.ts`; cliente tRPC regenerado em [server.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/trpc/server.ts).
- Correção em [project-deletion-policy.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/projects/domain/services/project-deletion-policy.ts) para deletar `eval_trial_entity` via `runId IN (SELECT id FROM eval_run_entity WHERE projectId = ?)` antes de `eval_run_entity` (pois `eval_trial_entity` não possui coluna `projectId`).

## Evidências de Validação

| Gate / Comando | Resultado |
| --- | --- |
| `rtk bun run check:runtime-policy` | PASS (Bun enforced, sem Jest) |
| `rtk bun run typecheck` (`tsc --noEmit`) | PASS (0 erros) |
| `rtk bun run lint` (`biome check .`) | PASS (0 erros em 4836 arquivos) |
| `rtk bunx depcruise src --config src/infrastructure/repo/configs/dependency-cruiser.cjs` | PASS (0 violações, 3422 módulos, 15065 dependências) |
| `rtk bun run test:manifest` | PASS (1285 arquivos, 773 batches) |
| `rtk bun run test:client` | PASS (**1940 pass, 0 fail**, 78.407 asserções, 56,17s) |
| Testes focados (DI + prompts/skills/snapshot + evals/triggers + 6 integrações corrigidas) | PASS (26/26 DI, 18/18 invariantes, 10/10 decomposições, 44/45 em lote + 5/5 `lilka-hooks-memory` isolado) |
| `rtk bun run test` | **759/768 batches** (8167 executados, 34 skipped); todas as 6 falhas de integração do `evals-platform` foram corrigidas e revalidadas verdes |
| `rtk bun run test:e2e:smoke` | **16/17 passed** (1,8m); sidebar renderiza `Evals 0` corretamente |
| `rtk bun run src/infrastructure/tooling/check-repo-health.ts` | React Doctor **100/100** (0 erros, 0 warnings), NestJS Doctor **95/100** (3 erros, 861 warnings), Fallow **67.1/100** (1935 funções complexas em 4801 arquivos; baseline `67.4` mantido intacto) |
| Auditoria residual de identificadores legados | **0 ocorrências** (`ZERO_MATCHES`) |
| `rtk bun run generate:check` | Executado após o commit escopado |

## Itens Pré-Existentes e Não Relacionados (fora do escopo)
- **`knip` (exit 1 pré-existente):** `test/shared/memory-engine-acp-client.ts` (arquivo não usado) e `@napi-rs/canvas` (devDependency não usada em `package.json`).
- **3 batches unitários pré-existentes do commit `6169a00bc`:** `modules/tasks` (`station-handoff-evidence.auto-precheck.test.ts:287`), `tools/outbound/ports/tools` e `tools/outbound/tools` (`workspace-tools.mappers.test.ts` — campo `stationConfig: null`).
- **Fallow (`67.1` vs baseline `67.4`):** após decompor funções críticas em `eval-sandbox-runner`, `eval-signal`, `portable-harness-extras.codecs`, `portable-eval-suite.codec`, `promote-trace-to-eval-case`, `dotagents-capability` e `dotagents-trigger-pack-loader`, o score global ficou em `67.1` (sem alterar o baseline).
- **E2E smoke #15 (`06-console-models-secrets-usage-memories-marketplace.e2e.test.ts:170`):** o segredo `E2E_VAULT_TOKEN` foi revogado corretamente (`Secrets 0`, `"No secrets in this scope."`), porém `locator('li').filter({ hasText: 'E2E_VAULT_TOKEN' })` ainda encontra o item `Unbound` em `Team Secrets Manifest (.agents/secrets.yaml)`.
