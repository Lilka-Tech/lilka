# Plano de Execução — Plataforma de Evals, Eval Proposals e Trigger Packs

Baseado em [profiling.md](./profiling.md) e nas decisões alinhadas com o usuário.

## Objetivo

Executar a renomeação v0 completa de `Improvements` → `Evals` / `Eval Proposals` (sem retrocompatibilidade nem aliases legados), estruturar a plataforma portátil nativa em `.agents/evals/` (com suites centralizadas em `.agents/evals/suites/`), entregar o runner completo em 2 níveis (`lightweight` + `sandbox`), manter adoção 100% não-obrigatória via hooks e tools, e introduzir **Trigger Packs** em `.agents/triggers/<pack>/` e `~/.agents/triggers/<pack>/` com o pacote oficial opt-in `lilka-evals`.

---

## Arquitetura Alvo & Contratos Canônicos

### 1. Fluxo Ponta a Ponta

```mermaid
flowchart TD
    SIG["Sinais online (.agents/evals/signals/)"] --> SUITE["Suites portáteis (.agents/evals/suites/<slug>/)"]
    TRC["Trace real (ExecutionTraceService)"] -->|"promote_trace_to_eval_case"| SUITE
    TRIG["Trigger Packs (.agents/triggers/<pack>/)"] -->|"alvo nativo eval"| RUN["EvalRunnerService"]
    SUITE --> RUN
    MAN["Execução manual (UI / tool)"] --> RUN
    RUN --> L1["Nível 1: lightweight (AiPort / AcpStreamPort isolado)"]
    RUN --> L2["Nível 2: sandbox (WorktreeService / mkdtemp + ExecuteTaskUseCase)"]
    L1 --> GRD["Graders 3 camadas (Código, LLM-as-a-judge, Humano)"]
    L2 --> GRD
    GRD --> DB["SQLite (eval_runs / eval_trials / métricas pass@k e pass^k)"]
    DB -->|"se suite regression falhar"| FAIL["Evento TriggerType.EVAL_RUN_FAILED"]
    SIG -->|"consolidate_evals"| PROP["EvalProposalEntity (.agents/evals/proposals/)"]
    DB -->|"prova A/B opcional"| PROP
    PROP --> POL{"Aplicação manual ou autoApplyEvalPolicy"}
```

### 2. Formatos Portáteis em `.agents/`

- **`.agents/evals/suites/<slug>/suite.yaml`** (e `~/.agents/evals/suites/<slug>/suite.yaml` no escopo `user`):
  - `id`: string (slug único)
  - `name`: string
  - `description`: string (opcional)
  - `target_type`: `'agent_prompt' | 'skill' | 'agency' | 'memory' | 'memory_engine'`
  - `target_ref`: string (ex.: `agent:<slug-ou-id>`, `skill:<slug-ou-id>`, `line:<slug-ou-id>`)
  - `mode`: `'lightweight' | 'sandbox'`
  - `kind`: `'capability' | 'regression'`
  - `trials`: inteiro >= 1 (valor `k` para `pass@k` e `pass^k`)
  - `thresholds`: `{ min_pass_rate?: number, min_pass_pow_k?: number, max_cost_usd?: number, timeout_ms?: number }`
  - `sandbox`: `{ allow_shell?: boolean, allowed_tools?: string[], allow_network?: boolean, copy_fixtures?: boolean }`
  - `judge_model`: string (opcional; fallback para `supportModel`)
  - `tags`: `string[]` (opcional)
- **`.agents/evals/suites/<slug>/cases/<case-slug>.md`** (fixtures opcionais em `suites/<slug>/fixtures/`):
  - Frontmatter YAML: `id`, `title`, `tags`, `setup`, `trigger_tests` (`{ should_trigger: string[], should_not_trigger: string[] }`), `compare_skill_lift` (`boolean`), `graders` (lista tipada: determinístico, `llm_judge`, `human`).
  - Corpo Markdown: prompt da task entregue ao alvo avaliado.
- **`.agents/triggers/<pack>/pack.yaml`** (e `~/.agents/triggers/<pack>/pack.yaml` no escopo `user`):
  - `slug`, `name`, `description`, `version`, `publisher`, `enabled`, `tags`.
- **`.agents/triggers/<pack>/<trigger-slug>.md`**:
  - Frontmatter YAML: `id`, `name`, `type` (valores de `TriggerType`, incluindo `'eval-run-failed'`), `active`, `target_kind` (`'agency' | 'agent' | 'conversation' | 'eval'`), `eval_action` (`'run_suite' | 'run_regression_suites' | 'consolidate_signals'`), `eval_suite_slug`, `eval_mode`, além dos campos já existentes (`cron`, `timezone`, `folder`, `file_pattern`, `watch_additions`, `watch_modifications`, `idle_duration`, `source_line`, `run_once`).

### 3. Entidades e Tabelas SQLite (reconciliadas via `ensureAdditiveSqliteSchema`)

As novas entidades e colunas são criadas/adicionadas de forma não destrutiva por `ensureAdditiveSqliteSchema` em `src/server/lilka/bootstrap/initialize-lilka-data-source.ts`:

| Tabela / Entidade | Campos Principais | Papel |
| --- | --- | --- |
| `eval_proposal_entity` (`EvalProposalEntity`) | Campos atuais de `ImprovementProposalEntity` + `suiteSlug: string \| null`, `latestEvalRunId: string \| null` | Governança de propostas (`pending`, `applied`, `rejected`) |
| `eval_run_entity` (`EvalRunEntity`) | `id`, `projectId`, `suiteSlug`, `suiteScope`, `targetType`, `targetId`, `proposalId`, `mode`, `kind`, `status` (`queued \| running \| completed \| failed \| aborted`), `trialsPerCase`, `isComparison`, `summaryJson` (`passRate`, `passAtK`, `passPowK`, `baselinePassRate`, `candidatePassRate`, `delta`, `skillLift`), `tokensIn`, `tokensOut`, `costUsd`, `durationMs`, `triggeredBy`, `startedAt`, `finishedAt` | Registro de execução de suite e comparação A/B |
| `eval_trial_entity` (`EvalTrialEntity`) | `id`, `runId`, `caseId`, `variant` (`baseline \| candidate \| without_skill \| with_skill`), `trialIndex`, `status`, `passed`, `score`, `graderResultsJson`, `humanOverrideJson` (`passed`, `note`, `reviewerPrincipalId`, `updatedAt`), `outputText`, `transcriptJson`, `sandboxDiff`, `traceId`, `tokensIn`, `tokensOut`, `costUsd`, `durationMs`, `error` | Resultado granular por tentativa, transcript e calibração humana |
| `eval_signals` | Substitui `learning_signals` | Sinais duráveis com replay |
| `eval_engine_suggestions` | Substitui `learning_engine_suggestions` | Jobs de sugestão para `memory_engine` |
| `eval_signal_publications` | Substitui `learning_signal_publications` | Digest de publicações por batch |
| `eval_effect_snapshots` | Substitui `improvement_effect_snapshots` | Snapshot `before/after` (CAS + rollback) |
| `eval_compensation_effects` | Substitui `improvement_compensation_effects` | Controle de compensação aplicada |
| `eval_skill_package_validations` | Substitui `skill_package_validations` | Digest de scripts validados de skill |
| `NotificationPreferencesEntity` (colunas) | `evalProposal: boolean`, `autoApplyEvalPolicy: 'off' \| 'always' \| 'only_when_eval_passes'` | Substitui `improvementProposal` e `autoApplyImprovementProposals` |
| `TriggerEntity` (colunas) | `packSlug`, `packScope`, `targetKind`, `evalAction`, `evalSuiteSlug`, `evalOptionsJson` | Suporte a Trigger Packs e alvo nativo `eval` |

---

## Fase 1 — Renomeação Completa v0 (`Improvements` → `Evals`), Realocação de Compression Prompt e Layout `.agents/evals/`

**Objetivo:** concluir o corte v0 limpo de `improvements` para `evals` em backend, contratos compartilhados, SDK, snapshots, notificações e `lilka-hooks`, sem aliases legados e mantendo todos os testes de servidor/shared consistentes.

### Abordagem Técnica

1. **Módulo `src/server/lilka/improvements/` → `src/server/lilka/evals/`:**
   - Renomear módulo para `EvalsModule` (`evals.module.ts`), entidade `EvalProposalEntity`, repositório `EvalProposalRepository`, router `EvalRouter` (`evalRouter`), contratos `EVAL_PROPOSAL_CREATOR` / `EVAL_SIGNAL_EXECUTOR`, serviços `EvalProposalApplierService`, `EvalApprovalPolicyService`, `EvalCompensationService`, `EvalProjectScopeService`, `EvalSignalService`, `EvalEngineSuggestionService`, `EvalAgencyGraphService` e use-cases `create/query/apply/reject-eval-proposal`.
   - Atualizar registros em `src/server/lilka/app.module.ts` e `src/server/lilka/cli-app.module.ts`.
2. **Enums e Notificações:**
   - Criar `src/server/shared/enums/evals/` (`EvalTargetType`, `EvalProposalStatus`, `EvalRunMode`, `EvalRunStatus`, `AutoApplyEvalPolicy`) e remover `src/server/shared/enums/improvements/`.
   - Em `src/server/shared/enums/notifications/notification-type.enum.ts`, substituir `IMPROVEMENT_PROPOSAL` e `IMPROVEMENT_AWAITING_APPROVAL` por `EVAL_PROPOSAL`, `EVAL_AWAITING_APPROVAL` e `EVAL_RUN_FAILED`.
   - Atualizar `src/server/lilka/notifications/domain/entities/notification-preferences.entity.ts`, `update-notification-preferences.use-case.ts` e `notification.router.ts` (`evalProposal`, `autoApplyEvalPolicy`).
3. **SDK e Realocação de Compression Prompt:**
   - Em `src/shared/dotagents-sdk/host-capabilities.types.ts`, substituir `DotAgentsImprovementsCapability` (`ctx.host.improvements`) por `DotAgentsEvalsCapability` (`ctx.host.evals`) e mover `readCompressionPrompt` e `updateCompressionPrompt` para `ctx.host.conversation_processing`.
   - Refletir a mudança em `src/server/lilka/tools/application/services/dotagents-capability.service.ts` e nas seeds de compressão em `src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts`.
4. **Layout `.agents/evals/`, Portable Codecs e Snapshots:**
   - Atualizar `DOTAGENTS_LAYOUT` em `src/server/shared/dotagents/dotagents-slug.ts` (`evalsDir: 'evals'`, `evalSignalsDir: 'evals/signals'`, `evalSuitesDir: 'evals/suites'`, `evalProposalsDir: 'evals/proposals'`).
   - Atualizar `portable-resource.paths.ts`, `portable-harness-extras.codecs.ts` (`PortableEvalProposalCodec`), `portable-configuration-{import,projection,store}.service.ts`, `project-snapshot.schema.ts` (`EvalProposalSnapshotSchema`, `evalProposals`), `harness-git.schema.ts`, `harness-ref.helper.ts`, `apply-project-snapshot.use-case.ts` e `build-project-snapshot.use-case.ts`.
   - Migrar os 3 arquivos do próprio repositório em `.agents/improvements/` (`adicionar-checagem-de-uuid-nos-registros-de-stepexecutions-na-skill-dota.md`, `definir-limite-explicito-de-retornos-no-gate-da-feature-delivery-line.md`, `reforcar-guardrail-de-nestjs-di-e-biome-no-prompt-do-backend-engineer.md`) para `.agents/evals/proposals/`.
5. **`lilka-hooks` e Constantes:**
   - Atualizar `helpers-core.data.ts`, `helpers-evals.data.ts` e `hooks.data.ts` para gravar sinais em `.agents/evals/signals/YYYY-MM-DD[-usuario].txt` e consumir `ctx.host.evals`.
   - Substituir `src/server/shared/constants/improvement-manager.constants.ts` por `eval-manager.constants.ts` e limpar referências legadas em `src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts`.
6. **Guardrails Arquiteturais e Testes Server/Shared:**
   - Atualizar `src/infrastructure/repo/configs/dependency-cruiser.cjs` (`'^src/server/lilka/evals/domain/'`).
   - Atualizar imports e nomes nos testes unitários/integração de `evals`, `portable-resources`, `notifications`, `projects/snapshots`, `hooks` e `memories`.

### Critérios de Validação

- `rtk bun run typecheck` passa sem erros nas camadas `src/server/` e `src/shared/` (eventuais pendências apenas de client/UI são fechadas na Fase 6; validar compilação isolada do server se client ainda não migrado).
- `rtk bunx depcruise src --config src/infrastructure/repo/configs/dependency-cruiser.cjs` sem violações novas.
- Testes de `evals/`, `portable-commands-triggers-evals`, `notifications` e `lilka-hooks-evals.integration.test.ts` verdes.
- `rtk rg -i "improvement" src/server/ src/shared/` retorna apenas ocorrências fora do domínio renomeado (ex.: nomes genéricos ou pacote `improve-codebase-architecture` em `src/assets/`).

---

## Fase 2 — Suites Portáteis (`.agents/evals/suites/`), Graders em 3 Camadas e Runner Nível 1 (`lightweight`)

**Objetivo:** permitir definir suites portáteis em `.agents/evals/suites/`, executar avaliações leves sem side-effects (`lightweight`), calcular métricas `pass@k`/`pass^k` e unificar leitura de sinais.

### Abordagem Técnica

1. **Schemas Zod, Codec e Store Portátil:**
   - Criar `src/server/lilka/evals/domain/eval-suite.types.ts` (`EvalSuiteSchema`, `EvalCaseSchema`, `EvalGraderSchema`, `EvalThresholdSchema`, `EvalSandboxConfigSchema`).
   - Criar `PortableEvalSuiteCodec` e `DotAgentsEvalSuiteStoreService` para listar, ler, criar, atualizar e remover suites em `.agents/evals/suites/<slug>/{suite.yaml,cases/*.md,fixtures/}` e `~/.agents/evals/suites/<slug>/`.
2. **Persistência de Runs/Trials e Métricas:**
   - Criar `EvalRunEntity`, `EvalTrialEntity` e respectivos repositórios registrados em `EvalsModule`.
   - Criar `EvalMetricsHelper` (`eval-metrics.helper.ts`) com cálculo estável de `passRate`, `pass@k` (combinatório unbiased), `pass^k`, delta A/B, `skillLift`, tokens, custo e latência.
3. **Graders em 3 Camadas (`EvalGraderService`):**
   - **Camada 1 — Determinísticos:** `regex`, `contains`, `exact_match`, `json_schema` (via `ajv`, já instalado em `package.json`), `tool_called`, `tool_not_called`, `skill_triggered`, além de `command`, `file_exists`, `file_contains` e `git_diff_matches` (executados quando houver `sandboxCwd`).
   - **Camada 2 — LLM-as-a-judge:** juiz binário isolado (`pass`/`fail` + justificativa curta), `temperature: 0`, rubrica explícita anti-viés, sob `LILKA_INTERNAL=1`, usando `judge_model` da suite ou fallback para `supportModel`.
   - **Camada 3 — Humano:** método/mutation `overrideTrialGrade(trialId, { passed, note, reviewerPrincipalId })` preservando o resultado automático original para calibração.
4. **Runner Nível 1 (`EvalRunnerService`, modo `lightweight`):**
   - Executa sem tools externas via `AiPort`/`admittedLanguageModel` ou `AcpStreamPort` (`isolatedEvaluation: true`), com `AbortSignal`, timeout por trial e circuit breaker de `max_cost_usd`.
   - Suporta **Skill Trigger Evals** (`should_trigger` / `should_not_trigger`), **Prompt/Output Evals** e adaptador sobre `MemoryEngineIsolatedEvaluatorService` (expondo as fixtures de `memory_engine` como suite oficial).
5. **Unificação de Sinais:**
   - Adicionar `EvalSignalService.listCombinedSignals()` combinando linhas parseadas de `.agents/evals/signals/*.txt` com registros `eval_signals` do SQLite, com filtros por eixo, polaridade e escopo.

### Critérios de Validação

- Testes unitários verdes para `PortableEvalSuiteCodec` (round-trip `suite.yaml` + `cases/*.md`), `EvalMetricsHelper` (`pass@k` e `pass^k`), todos os graders determinísticos, `llm_judge` (mockado) e `overrideTrialGrade`.
- Testes de integração do `EvalRunnerService` em modo `lightweight` cobrindo: trigger evals de skill, prompt/output evals, suite `memory_engine`, timeout e corte por `max_cost_usd`.
- Teste de `listCombinedSignals()` lendo sinais TXT e SQLite sem duplicação.

---

## Fase 3 — Runner Sandbox Completo (Nível 2), Contenção de Segurança, A/B Baseline vs Candidate e Reaper

**Objetivo:** habilitar execução real e segura de Agents, Skills (incluindo `compare_skill_lift`) e Lines em worktree Git descartável ou diretório temporário, com prova A/B para `Eval Proposals` sem mutar o projeto real.

### Abordagem Técnica

1. **Worktrees Efêmeros e Diretórios Temporários:**
   - Estender `src/server/lilka/projects/worktrees/domain/services/worktree.service.ts` com `createEphemeralEvalWorktree(projectId, runId, trialId, baseRef?)` (detached HEAD sob `eval-sandboxes/`, sem criar branch durável nem alterar seleções de projeto/conversa/task) e `removeEphemeralEvalWorktree(worktreePath)`.
   - Criar `EvalSandboxEnvironmentService`: usa worktree efêmero em projetos Git ou `mkdtemp` para projetos sem Git; copia `suites/<slug>/fixtures/` quando `copy_fixtures !== false`; aplica limpeza obrigatória em `try/finally`.
2. **Reaper no Startup:**
   - Criar `EvalSandboxReaperService` implementando `PostListenBootstrappable` e registrá-lo em `POST_LISTEN_STEPS` de `src/server/lilka/bootstrap/post-listen-bootstrap.runner.ts`: remove worktrees/diretórios `eval-*` órfãos remanescentes de crashes e marca `EvalRunEntity` presos em `running` como `aborted`.
3. **Contenção de Side-Effects no Sandbox:**
   - Sob `DOTAGENTS_EVAL_SANDBOX=1` + `LILKA_INTERNAL=1`, aplicar barreiras em `tool-set-builder.adapter.ts`, `acp-stream.adapter.ts` e `dotagents-ts-hook-executor.service.ts`:
     - silenciar hooks recursivos de memória e eval;
     - confinar leitura/escrita/shell estritamente ao `sandboxCwd` via `FileValidationService`;
     - bloquear MCPs externos mutantes, `git push`, `work_browser` autenticado e envio de notificações;
     - respeitar `allowed_tools`, `allow_shell` e `allow_network` declarados em `suite.yaml`.
   - Ao final do trial, coletar `git diff`, lista de arquivos modificados e referência de `traceId` via `ExecutionTraceService`, e rodar os graders sobre o estado final do sandbox.
4. **Execução Sandbox + A/B Baseline vs Candidate:**
   - Executar alvos `agent_prompt`, `skill` (incluindo `compare_skill_lift`: `without_skill` vs `with_skill`) e `agency` (Lines via `ExecuteTaskUseCase` / `MessageContract` em modo isolado).
   - Para `EvalProposalEntity`, executar A/B (`baseline` vs `candidate`) aplicando `proposedChange` **apenas** na cópia efêmera/worktree do trial, gravando `latestEvalRunId` e `summaryJson` na proposal sem mutar o projeto real.
   - Integrar `autoApplyEvalPolicy` (`off` | `always` | `only_when_eval_passes`) em `EvalApprovalPolicyService` e `CreateEvalProposalUseCase`: com `only_when_eval_passes`, auto-apply só executa quando há run comparativa ou suite vinculada aprovada; aplicação manual permanece sempre liberada.

### Critérios de Validação

- Testes de integração em repositório Git temporário comprovando:
  - zero mutação no checkout principal após agente editar arquivos no sandbox;
  - bloqueio efetivo de escape de path, `git push` e MCP externo mutante no sandbox;
  - captura de `git diff` e aprovação/reprovação via graders `command`, `file_contains` e `git_diff_matches`;
  - A/B Baseline vs Candidate para `agent_prompt` e `skill` (e `compare_skill_lift`) sem alterar o recurso original;
  - comportamento de `autoApplyEvalPolicy = 'only_when_eval_passes'` versus aplicação manual livre;
  - `EvalSandboxReaperService` limpando worktree órfão e marcando run interrompida como `aborted` no boot.

---

## Fase 4 — Trigger Packs Portáteis, Alvo Nativo `eval`, Evento `eval-run-failed` e Pacote Oficial `lilka-evals`

**Objetivo:** introduzir Trigger Packs em `.agents/triggers/<pack>/` e `~/.agents/triggers/<pack>/` (espelhando Hook Packs), permitir disparar evals diretamente sem acordar agente intermediário e entregar o pacote oficial opt-in `lilka-evals`.

### Abordagem Técnica

1. **Loader e Codecs de Trigger Packs:**
   - Criar `DotAgentsTriggerPackLoaderService` em `src/server/lilka/triggers/application/services/` (seguindo o padrão de `DotAgentsHookLoaderService`), com schemas para `pack.yaml` e `<trigger>.md`.
   - Suportar escopos `user` (`~/.agents/triggers/<pack>/`) e `project` (`.agents/triggers/<pack>/`), override de projeto sobre global e coexistência limpa com triggers avulsos `.agents/triggers/<slug>.md`.
   - Atualizar `PortableTriggerCodec` e `portable-configuration-{import,projection,store}.service.ts` para preservar os novos campos de pack e alvo `eval`.
2. **Alvo Nativo `eval` e Evento `eval-run-failed`:**
   - Adicionar `EVAL_RUN_FAILED = 'eval-run-failed'` em `src/server/shared/enums/workflows/trigger-type.enum.ts`.
   - Estender `TriggerEntity`, `trigger.dto.ts` e `TriggerScopePolicyService` com `packSlug`, `packScope`, `targetKind` (`'agency' | 'agent' | 'conversation' | 'eval'`), `evalAction` (`'run_suite' | 'run_regression_suites' | 'consolidate_signals'`), `evalSuiteSlug` e `evalOptionsJson`.
   - Criar a porta desacoplada `EvalTriggerDispatchContract` (evitando ciclo NestJS entre `TriggersModule` e `EvalsModule`) e integrá-la em `fire-cron-trigger`, `fire-file-watch-trigger`, `fire-idle-trigger`, `fire-event-trigger` e `fire-agency-task-complete-trigger`.
   - Emitir `TriggerType.EVAL_RUN_FAILED` a partir de `EvalRunnerService` quando uma suite `regression` encerrar com falha ou abaixo do threshold (`min_pass_rate` / `min_pass_pow_k`).
3. **Catálogo Oficial `lilka-evals` e API tRPC:**
   - Criar `src/server/lilka/triggers/outbound/catalog/official-trigger-packs.catalog.ts` (`OFFICIAL_TRIGGER_PACKS`) com o pacote opt-in **`lilka-evals`**:
     - `on-harness-change` (`file-watch` → `run_suite`, somente `lightweight`, em `.agents/skills/**`, `.agents/agents/**`, `.agents/lines/**`);
     - `nightly-regression` (`cron` → `run_regression_suites`, `lightweight` + `sandbox`);
     - `idle-signal-consolidation` (`idle` → `consolidate_signals`);
     - `post-line-audit` (`agency-task-complete` → `run_suite`).
   - Expor em `TriggerRouter`: `listTriggerPacks`, `createTriggerPack`, `savePackTrigger`, `togglePackTrigger`, `deleteTriggerPack`, `listOfficialTriggerPacks`, `installOfficialTriggerPack`.
   - Atualizar `TriggerRuntimeRegistrationAdapter.syncRuntime()` para sincronizar triggers ativos vindos de packs.

### Critérios de Validação

- Testes unitários e de integração cobrindo carregamento de Trigger Packs (`user` vs `project`, override, coexistência com triggers soltos).
- Instalação do pacote oficial `lilka-evals` via serviço/router e confirmação de criação/ativação dos 4 triggers em disco e no runtime.
- Disparo de alvo nativo `eval` sem criação de task de agente intermediário nos fluxos `file-watch`, `cron`, `idle` e `agency-task-complete`.
- Encadeamento do evento `eval-run-failed` disparando trigger downstream ao falhar uma suite `regression`.

---

## Fase 5 — Hooks Recomendadores e Kits de Tools de Evals e Trigger Packs

**Objetivo:** disponibilizar a camada assistida (Nível 1) sem bloquear o fluxo do usuário, entregando hook recomendador e tools completas para agentes operarem Evals e Trigger Packs.

### Abordagem Técnica

1. **Hook Opcional Não-Bloqueante em `lilka-hooks`:**
   - Em `src/server/lilka/hooks/outbound/packs/lilka-hooks/{hooks.data.ts,helpers-evals.data.ts}` (e `official-hook-packs.catalog.ts`), adicionar `recommend_eval_on_change` (`tool_calling_after` para alterações em skills/agents/lines): nunca retorna `block`, apenas registra recomendação leve quando o alvo alterado não possui suite em `.agents/evals/suites/`.
   - Enriquecer `consolidate_evals` para sugerir criação de caso de eval quando sinais recorrentes se repetirem no mesmo eixo.
2. **Kit de Tools de Evals (`dotagents-script-tools.seed.ts` & `dotagents-capability.service.ts`):**
   - Remover `propose_improvement` e registrar: `list_eval_suites`, `read_eval_suite`, `save_eval_suite`, `run_eval_suite`, `list_eval_signals`, `promote_trace_to_eval_case` (lê trace real via `ExecutionTraceService` e grava caso em `.agents/evals/suites/<slug>/cases/`), `list_eval_proposals` e `propose_eval`.
3. **Kit de Tools de Trigger Packs (`dotagents-trigger-pack-tools.data.ts`):**
   - Criar `src/server/lilka/tools/outbound/seed/dotagents-trigger-pack-tools.data.ts` (`TRIGGER_PACK_TOOL_SPECS`, espelhando `HOOK_PACK_TOOL_SPECS`) + capability `ctx.host.trigger_packs`: `list_trigger_packs`, `create_trigger_pack`, `install_official_trigger_pack`, `save_pack_trigger`, `toggle_pack_trigger`, `delete_trigger_pack`.
4. **Atualização da Documentação Operacional do Próprio Repositório:**
   - Atualizar `.agents/agents/lilkagent/agent.md`, `.agents/skills/lilka-harness-engineer/skill.md`, `.agents/commands/verify-dotagents.md` e `.agents/memories/memory.md` para refletir `Evals`, `Eval Proposals` e `Trigger Packs`.

### Critérios de Validação

- Testes de integração (`eval-proposal-dotagents.integration.test.ts` e `lilka-hooks-evals.integration.test.ts`) verdes com as novas capabilities `ctx.host.evals` e `ctx.host.trigger_packs`.
- Prova em teste de que `recommend_eval_on_change` nunca bloqueia mutação de arquivo nem falha o turno.
- Teste ponta a ponta de `promote_trace_to_eval_case` gerando `cases/<slug>.md` válido a partir de um trace real.

---

## Fase 6 — Frontend Completo (`EvalsView`, `TriggersView`/Packs, Marketplace), tRPC, i18n e Gates de Qualidade

**Objetivo:** entregar a experiência completa na UI, sincronizar contrato tRPC e i18n (`en`/`pt`/`es`) e fechar todos os gates de qualidade do repositório.

### Abordagem Técnica

1. **Regeneração tRPC:**
   - Executar `bun run generate` para atualizar `src/client/lilka/trpc/server.ts` com `evalRouter`, novos métodos de `triggerRouter` e `notificationRouter`.
2. **Nova Seção `Evals` (`EvalsView` + `HarnessEvalsContent`):**
   - Substituir `src/client/lilka/features/console/views/ImprovementsView.tsx`, `src/client/lilka/features/improvements/*` e `src/client/lilka/features/projects/harness/sections/HarnessImprovementsContent.tsx` por `src/client/lilka/features/evals/`, `EvalsView.tsx` e `HarnessEvalsContent.tsx`.
   - Atualizar rota `/projects/:id/harness/resources/evals` em `harness.types.ts`, `HarnessSectionExplorer.tsx` e `HarnessLayout.tsx`, com 4 abas integradas:
     1. **Suites:** lista master-detail de `.agents/evals/suites/`, editor de `suite.yaml` e `cases/*.md`, ação "Rodar Eval", criação de suite/caso e estado vazio explicando que Evals são opcionais (com atalho 1-clique para instalar `lilka-evals`).
     2. **Runs & Transcripts:** histórico, `passRate`/`pass@k`/`pass^k`, custo/latência, diff do sandbox, visualizador de transcript e calibração humana (`Pass`/`Fail` + nota).
     3. **Signals:** sinais unificados (`.agents/evals/signals/` + `eval_signals`), filtros por eixo/polaridade e ação "Promover para Eval Case".
     4. **Proposals:** fila de `Eval Proposals`, seletor `autoApplyEvalPolicy` (`off` | `always` | `only_when_eval_passes`), botão "Validar A/B no Sandbox" no dialog de revisão, aviso suave não-bloqueante quando não há eval vinculado e ações Aplicar/Rejeitar/Compensar.
3. **Promoção de Trace no Debugger:**
   - Adicionar ação "Promover para Eval Case" em `src/client/lilka/features/conversation-debugger/ConversationDebugger.tsx` invocando `promote_trace_to_eval_case`.
4. **Trigger Packs em `TriggersView` e Marketplace:**
   - Evoluir `TriggersView.tsx` e `HarnessTriggersContent.tsx` no padrão de `HarnessHooksContent.tsx` (lista de packs `user`/`project`, seção de triggers avulsos, suporte ao alvo nativo `eval` e evento `eval-run-failed`).
   - Integrar `OFFICIAL_TRIGGER_PACKS` em `src/client/lilka/features/console/views/MarketView/MarketplaceLayout.tsx`, `marketInstall.handler.ts` e `marketplaceTypes.ts`.
5. **Superfícies Auxiliares, i18n, Ratchet e Manifest:**
   - Atualizar `NotificationsTitlebarPopover.tsx`, `inbox/utils.ts`, `mergeProjectSnapshots.ts`, `ConsoleSidebar.helpers.ts`, `projectWorkspaceStorage.ts`.
   - Sincronizar chaves em `src/client/lilka/i18n/{en,pt,es}.ts` e atualizar `test/fixtures/i18n/legacy-visible-literals.json`.
   - Atualizar `test/e2e/app/pages/harness.page.ts`, recalibrar caminhos renomeados em `src/infrastructure/repo/quality-baseline.json` e regenerar `test/test-manifest.json` (`bun run test:manifest`).

### Critérios de Validação

- `rtk bun run generate:check` verde.
- `rtk bun run check` (`check:runtime-policy`, `typecheck`, `lint`, `knip`, `depcruise`, `check-repo-health`) verde.
- `rtk bun run test:manifest` atualizado sem drift.
- `rtk bun run test:client` verde.
- `rtk bun run test` verde.
- `rtk bun run test:e2e:smoke` verde.

---

## Definição de Feito (DoD)

- [ ] Renomeação v0 completa: zero referências residuais a `ImprovementProposal`, `improvementRouter`, `.agents/improvements/` ou `ctx.host.improvements` em `src/`, `test/` e `.agents/` operacional (exceção: pacote de skill `improve-codebase-architecture` em `src/assets/` e menções genéricas).
- [ ] `readCompressionPrompt` e `updateCompressionPrompt` realocados e operando sob `ctx.host.conversation_processing`.
- [ ] Adoção não-obrigatória comprovada: Nível 0 livre sem evals; aplicação manual de `Eval Proposal` nunca bloqueada; `recommend_eval_on_change` não-bloqueante; `lilka-evals` opt-in.
- [ ] Runner Nível 1 (`lightweight`) e Nível 2 (`sandbox`) validados com isolamento real (worktree/tmpdir descartável, reaper no startup, bloqueio de escape/push/MCP mutante, A/B Baseline vs Candidate sem mutar o projeto real) e métricas `pass@k` / `pass^k`.
- [ ] Trigger Packs operacionais em `~/.agents/triggers/<pack>/` e `.agents/triggers/<pack>/`, com alvo nativo `eval`, evento `eval-run-failed` e pacote oficial `lilka-evals` instalável via UI, Marketplace e tools.
- [ ] Todos os gates verdes com evidência: `bun run generate:check`, `bun run check`, `bun run test:manifest`, `bun run test:client`, `bun run test` e `bun run test:e2e:smoke`.
