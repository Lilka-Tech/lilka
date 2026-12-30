# Profiling Técnico — Plataforma de Evals, Eval Proposals e Trigger Packs

## 1. Objetivo e Escopo

Evoluir o subsistema atual de `Improvements` do Lilka para uma plataforma completa de **Evals** e **Eval Proposals** em corte v0 limpo (sem retrocompatibilidade nem aliases legados), unindo observação online, suites portáteis em `.agents/evals/`, runner de dois níveis (`lightweight` e `sandbox`) e **Trigger Packs** opt-in em `.agents/triggers/<pack>/` e `~/.agents/triggers/<pack>/`.

- **Adoção progressiva e não-obrigatória:** usuários podem operar o Lilka normalmente sem criar evals (Nível 0), receber recomendações e propostas via hooks e tools opcionais (Nível 1), ou automatizar execuções contínuas instalando Trigger Packs oficiais como `lilka-evals` (Nível 2).
- **Separação conceitual:** **Eval** mede comportamento reproduzível de agentes, skills, lines, memória e memory engine; **Eval Proposal** (antiga `ImprovementProposal`) é o artefato governado de mudança com evidência, validação, risco, aprovação e compensação/rollback.
- **Formato nativo portátil:** todas as suites (inclusive de Skills) ficam centralizadas em `.agents/evals/suites/`, os sinais online em `.agents/evals/signals/` e as propostas em `.agents/evals/proposals/`. Execuções pesadas, trials e transcripts vivem apenas em SQLite local.
- **Trigger Packs de primeira classe:** pacotes portáteis em `.agents/triggers/<pack>/` e `~/.agents/triggers/<pack>/`, espelhando a arquitetura já existente de Hook Packs e instaláveis pelo Marketplace, UI de Triggers e tools de agente.

## 2. Decisões Alinhadas com o Usuário

1. **Runner sandbox completo incluído no escopo:** cobrir tanto o Nível 1 (`lightweight`, sem side-effects) quanto o Nível 2 (`sandbox`, execução real de Agents e Lines com tools em git worktree descartável ou diretório temporário).
2. **Renomeação completa v0 sem retrocompatibilidade:** estamos na v0 sem usuários em produção; renomear módulos, entidades, tabelas, enums, routers tRPC, capabilities do SDK, tools, rotas e layouts `.agents/` diretamente para `evals`, sem aliases nem fallback para `improvements`.
3. **Formato nativo `.agents/evals/` centralizado:** suites vivem em `.agents/evals/suites/` (cada suite declara `target_type` e `target_ref` apontando para skill, agent, line, memory ou memory_engine), sem espalhar diretórios `evals/` dentro de `skills/<slug>/`.
4. **Evals recomendados, nunca obrigatórios:** nenhuma criação ou edição de recurso é bloqueada por ausência de eval; aplicação manual de `Eval Proposal` continua livre com aviso suave de recomendação; `auto-apply` passa a oferecer política condicional baseada em eval.
5. **Trigger Packs completos espelhando Hook Packs:** suporte nativo a pastas de pack em `.agents/triggers/<pack>/` e `~/.agents/triggers/<pack>/` com `pack.yaml` e triggers em Markdown, catálogo oficial instalável (incluindo `lilka-evals` opt-in) e gerenciamento via UI, Marketplace e tools.

## 3. Levantamento do Estado Atual e Blast Radius

### 3.1 Módulo `improvements` e Superfície de Renomeação

A busca `rg -l -i "improvement"` em `src/`, `test/` e `.agents/` retorna **176 arquivos**:

| Área | Arquivos | Observações |
| --- | ---: | --- |
| `src/server/lilka/` | 66 | Módulo `improvements/`, integrações em `hooks/`, `harness/`, `memories/`, `notifications/`, `projects/`, `skills/`, `tools/`, `agencies/`, `agents/`, `triggers/`, `app.module.ts`, `cli-app.module.ts` |
| `src/client/lilka/` | 23 | `ImprovementsView.tsx`, `features/improvements/`, `harness/`, `inbox/`, `trpc/server.ts`, `i18n/{en,pt,es}.ts` |
| `src/server/shared/` | 13 | `dotagents-slug.ts`, `project-snapshot.schema.ts`, `harness-git.schema.ts`, `notification-type.enum.ts`, `improvement-manager.constants.ts`, enums `improvements/`, helpers e i18n |
| `src/shared/dotagents-sdk/` | 1 | `host-capabilities.types.ts` (`DotAgentsImprovementsCapability`, `ctx.host.improvements`) |
| `src/client/website/` | 1 | `legal-content.tsx` |
| `src/infrastructure/` e `src/assets/` | 4 | `dependency-cruiser.cjs`, `quality-baseline.json`, `CLA.md` e pacote de skill `improve-codebase-architecture` (este último fora do domínio `Improvements`) |
| `test/` | 58 | Unit, integration, E2E, fixtures de i18n/CI e `test-manifest.json` |
| `.agents/` | 10 | `.agents/improvements/*.md` (3 propostas atuais), `.agents/agents/lilkagent/agent.md`, `.agents/commands/verify-dotagents.md`, `.agents/memories/memory.md` e documentos de `.agents/work/` |

Arquivos-chave no servidor e contratos afetados:

| Arquivo | Papel Atual | Delta no Corte v0 |
| --- | --- | --- |
| `src/server/lilka/improvements/improvements.module.ts` | Registra entidades, use-cases, serviços de learning e evolução de `MEMORY_ENGINE` | Renomear para `src/server/lilka/evals/evals.module.ts` (`EvalsModule`) e acoplar suites, graders e runner |
| `src/server/lilka/improvements/domain/entities/improvement-proposal.entity.ts` | Entidade TypeORM `ImprovementProposalEntity` (alvos `memory`, `memory_engine`, `agent_prompt`, `skill`, `agency`; status `pending`, `applied`, `rejected`) | Renomear para `EvalProposalEntity` (`eval_proposals`), adicionando vínculo opcional com `suiteSlug` / último `evalRunId` |
| `src/server/lilka/improvements/domain/services/improvement-proposal-applier.service.ts` | Aplica propostas nos 5 alvos com CAS de versão e validação de escopo | Renomear para `EvalProposalApplierService`, preservando gates de escopo, CAS e validação de scripts de skill |
| `src/server/lilka/improvements/domain/services/improvement-approval-policy.service.ts` | `canAutoApply(projectId)` baseado em propriedade/admin do projeto | Renomear para `EvalApprovalPolicyService` e suportar política `off \| always \| only_when_eval_passes` |
| `src/server/lilka/improvements/domain/services/improvement-compensation.service.ts` | Snapshots `before/after` e compensação/rollback de efeitos aplicados | Renomear para `EvalCompensationService` (`eval_effect_snapshots`, `eval_compensation_effects`) |
| `src/server/lilka/improvements/domain/services/learning-signal.service.ts` | Sinais duráveis de extração em SQLite (`learning_signals`) com replay e criação de proposals | Unificar conceitualmente com sinais de `.agents/evals/signals/` sob `EvalSignalService` (`eval_signals`) |
| `src/server/lilka/improvements/domain/services/learning-engine-suggestion.service.ts` | Dispara avaliação isolada para rascunhos sugeridos de `MEMORY_ENGINE` | Reaproveitar padrão no fluxo unificado de `EvalRunnerService` |
| `src/server/lilka/improvements/domain/services/memory-engine-isolated-evaluator.service.ts` | Executa `baseline` vs `candidate` em contexto isolado (`AiPort` + `AcpStreamPort` com `isolatedEvaluation: true`, `temperature: 0`, sem tools) | Base arquitetural do runner Nível 1 (`lightweight`) |
| `src/server/lilka/improvements/domain/services/memory-engine-acceptance-grader.ts` | Grader determinístico para fixtures hardcoded de `MEMORY_ENGINE` | Integrar como adaptador de grader dentro da camada genérica de graders |
| `src/server/lilka/improvements/domain/services/memory-engine-evolution.service.ts` | Orquestra avaliação de draft, criação de proposta e publicação/ativação vinculada a `evaluationId` | Adaptar para consumir `EvalProposalCreator` e `EvalRun` |
| `src/server/lilka/improvements/domain/services/skill-proposal-validation.service.ts` | Valida scripts de pacote de skill antes da aplicação | Manter como gate determinístico de segurança ao aplicar `Eval Proposal` de `skill` |
| `src/server/lilka/improvements/inbound/routers/improvement.router.ts` | Router tRPC `improvementRouter` (`queryProposals`, `getProposal`, `createProposal`, `applyProposal`, `rejectProposal`, `deriveCompensatingProposal`, `validateSkillProposal`, `queryLearningSignals`, `resolveLearningSignal`) | Substituir por `evalRouter` com procedimentos de `suites`, `runs`, `trials`, `signals` e `proposals` |
| `src/shared/dotagents-sdk/host-capabilities.types.ts` (L140-L144) | `DotAgentsImprovementsCapability` (`list`, `propose`, `readCompressionPrompt`, `updateCompressionPrompt`) | Substituir por `DotAgentsEvalsCapability` (somente evals) e realocar `readCompressionPrompt`/`updateCompressionPrompt` |
| `src/server/lilka/tools/application/services/dotagents-capability.service.ts` (L809-L816) | Expõe `ctx.host.improvements` incluindo prompt de compressão | Expor `ctx.host.evals` e mover prompt de compressão para `ctx.host.conversation_processing` |
| `src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts` (L4070-L4105+) | Seeds das tools de compressão e `propose_improvement` | Atualizar tools de compressão para `conversation_processing`, substituir `propose_improvement` pelo kit de tools de Evals e adicionar kit de Trigger Packs |
| `src/infrastructure/repo/configs/dependency-cruiser.cjs` (L42) | Exceção `'^src/server/lilka/improvements/domain/'` na regra `no-cross-module-domain` | Atualizar para `'^src/server/lilka/evals/domain/'` (e revisar se `triggers` / `evals` permanecem coesos via contratos) |
| `src/infrastructure/repo/quality-baseline.json` | Ratchet de métricas de qualidade do repositório | Recalibrar apenas os caminhos renomeados ao executar `quality-ratchet.test.ts` |
| `src/server/shared/schemas/project-snapshot.schema.ts` | `ImprovementSnapshotSchema` e coleção `improvements` | Renomear para `EvalProposalSnapshotSchema` / `evalProposals` (e incluir `evalSuites` se versionado no snapshot) |
| `src/server/shared/enums/notifications/notification-type.enum.ts` | `IMPROVEMENT_PROPOSAL`, `IMPROVEMENT_AWAITING_APPROVAL` | Substituir por `EVAL_PROPOSAL`, `EVAL_AWAITING_APPROVAL`, `EVAL_RUN_FAILED` |
| `src/server/lilka/notifications/domain/entities/notification-preferences.entity.ts` | `improvementProposal`, `autoApplyImprovementProposals` | Substituir por `evalProposal`, `autoApplyEvalPolicy` (`off \| always \| only_when_eval_passes`) |
| `src/server/shared/dotagents/dotagents-slug.ts` | `improvementsDir: 'improvements'` | Substituir por `evalsDir: 'evals'` (subpastas `signals/`, `suites/`, `proposals/`) |
| `src/server/lilka/harness/portable-resources/{portable-resource.paths.ts,portable-harness-extras.codecs.ts,portable-configuration-import.service.ts,portable-configuration-projection.service.ts,portable-configuration-store.service.ts}` | Projeta e importa `.agents/improvements/*.md` via `PortableImprovementCodec` | Migrar para `.agents/evals/proposals/*.md` e `.agents/evals/suites/<slug>/` |
| `src/server/lilka/hooks/outbound/packs/lilka-hooks/{helpers-core.data.ts,helpers-evals.data.ts,hooks.data.ts}` | Já define `evalsRoot` em `.agents/evals/YYYY-MM-DD*.txt`; `consolidate_evals` chama `ctx.host.improvements.list/propose` | Mover arquivos diários para `.agents/evals/signals/` e migrar capability para `ctx.host.evals` |
| `src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts` + `src/server/shared/constants/improvement-manager.constants.ts` | Suprime agente oculto legado `IMPROVEMENT_MANAGER_AGENT_ID` quando `lilka-hooks` está ativo | Renomear constantes/comentários e eliminar acoplamentos legados ao antigo `improvement-manager` |

> **Armadilha crítica descoberta:** `readCompressionPrompt` e `updateCompressionPrompt` hoje vivem erroneamente dentro de `ctx.host.improvements` (`host-capabilities.types.ts:140-144`, `dotagents-capability.service.ts:809-816`, `dotagents-script-tools.seed.ts:4070-4105`). No corte v0, devem ser movidos para `ctx.host.conversation_processing` para manter `ctx.host.evals` estritamente focado em evals.

Superfície de Frontend e Testes impactada:

- **UI:** `src/client/lilka/features/console/views/ImprovementsView.tsx`, `src/client/lilka/features/improvements/*`, `src/client/lilka/features/projects/harness/{harness.types.ts,HarnessSectionExplorer.tsx,HarnessLayout.tsx,sections/HarnessImprovementsContent.tsx}`, `src/client/lilka/features/inbox/*`, `src/client/lilka/trpc/server.ts` (regenerar tipos/rotas tRPC) e `src/client/lilka/i18n/{en,pt,es}.ts`.
- **Guardrails e Fixtures de Teste:** `test/fixtures/i18n/legacy-visible-literals.json`, `test/test-manifest.json`, `test/unit/tooling/quality-ratchet.test.ts`, `test/unit/server/lilka/llm-line-terminology-guardrail.test.ts` (além dos 54 demais arquivos em `test/`).

### 3.2 Subsistema de Triggers e Lacunas para Trigger Packs

Estado atual verificado:

- **Módulo de Triggers (`src/server/lilka/triggers/`):** `TriggerEntity` (`trigger.entity.ts`), `TriggerType` com 9 tipos em `src/server/shared/enums/workflows/trigger-type.enum.ts` (`file-watch`, `cron`, `idle`, `agency-task-complete`, `conversation-end`, `agent-response-complete`, `task-complete`, `error-detected`, `recording-complete`), `TriggerRouter`, `TriggerScopePolicyService`, `TriggerRuntimeRegistrationAdapter`, `TaskExecutionAdapter` e 5 fire use-cases (`fire-agency-task-complete`, `fire-cron`, `fire-event`, `fire-file-watch`, `fire-idle`).
- **UI de Triggers:** `src/client/lilka/features/console/views/TriggersView.tsx` e `src/client/lilka/features/projects/harness/sections/HarnessTriggersContent.tsx`.
- **Padrão de referência já existente (Hook Packs):** `OFFICIAL_HOOK_PACKS` (`src/server/lilka/hooks/outbound/catalog/official-hook-packs.catalog.ts`), `DotAgentsHookLoaderService` (`src/server/lilka/hooks/application/services/dotagents-hook-loader.service.ts`), `HarnessHooksContent.tsx`, `MarketplaceLayout.tsx` (`src/client/lilka/features/console/views/MarketView/MarketplaceLayout.tsx`) e `HOOK_PACK_TOOL_SPECS` (`src/server/lilka/tools/outbound/seed/dotagents-hook-pack-tools.data.ts`).

Lacunas concretas para suportar Trigger Packs e automação opt-in de Evals:

1. **Sem conceito de pack portátil:** `.agents/triggers/` hoje aceita apenas arquivos soltos `<slug>.md`; não há carregamento nem instalação de `<pack>/pack.yaml` nos escopos `user` (`~/.agents/triggers/<pack>/`) e `project` (`.agents/triggers/<pack>/`).
2. **Sem alvo nativo `eval`:** `TriggerEntity`, `TriggerScopePolicyService` e os `fire-*-trigger.use-case.ts` exigem `agentId`, `agencyId` ou `conversationId`. Rodar um eval via trigger hoje obrigaria acordar um agente inteiro apenas para invocar uma tool.
3. **Sem evento `eval-run-failed`:** `TriggerType` não possui gatilho para encadear ações (notificação ou agente investigador) quando uma suite de regressão falha.
4. **Sem catálogo oficial, UI nem tools de Trigger Packs:** `TriggersView.tsx` gerencia apenas triggers avulsos e não existe equivalente a `HOOK_PACK_TOOL_SPECS` / `installOfficialHookPack`.

### 3.3 Infraestrutura Existente Reaproveitável no Runner (Nível 1 e Nível 2)

| Nível | Capacidade Necessária | Peça Já Existente no Lilka |
| --- | --- | --- |
| Nível 1 (`lightweight`) | Execução isolada sem tools, suporte a modelos diretos e ACP, publicação estruturada | `MemoryEngineIsolatedEvaluatorService` (`AiPort`, `admittedLanguageModel`, `AcpStreamPort` com `isolatedEvaluation: true`, `StructuredPublicationSession`) + `ctx.decisions` / `supportModel` em `lilka-hooks` |
| Nível 2 (`sandbox`) | Worktree Git descartável / isolamento de checkout | `WorktreeService` (`src/server/lilka/projects/worktrees/domain/services/worktree.service.ts`) e `workspace-selection.ts` |
| Nível 2 (`sandbox`) | Execução real de Agents e Lines | `ExecuteTaskUseCase` (`src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts`) e `MessageContract` (`src/server/lilka/tasks/domain/contracts/message.contract.ts`) |
| Nível 2 (`sandbox`) | Coleta estruturada de transcripts, tool calls, erros e custos | `ExecutionTraceService` (`src/server/lilka/messages/journal/application/services/execution-trace.service.ts`) |
| Nível 2 (`sandbox`) | Confinamento de leitura e escrita ao diretório do trial | `FileValidationService` (`src/server/shared/modules/filesystem/file-validation.service.ts`) |

## 4. Arquitetura Alvo

### 4.1 Layout Canônico `.agents/evals/` vs Persistência SQLite

```text
{scopeRoot}/evals/                # .agents/evals/ (projeto/subprojeto) e ~/.agents/evals/ (usuário)
├── signals/                      # append-only online do lilka-hooks (YYYY-MM-DD[-usuario].txt)
├── suites/
│   └── <suite-slug>/
│       ├── suite.yaml            # target_type, target_ref, mode (lightweight|sandbox), trials (k), thresholds, tags
│       ├── cases/
│       │   └── <case-slug>.md    # frontmatter (assertions, graders, setup, trigger_tests) + corpo = prompt da task
│       └── fixtures/             # arquivos opcionais copiados para o sandbox antes de cada trial
└── proposals/
    └── <proposal-slug>.md        # Eval Proposals portáteis (substitui .agents/improvements/*.md)
```

| Artefato | Onde Vive | Versionado em Git? | Motivo |
| --- | --- | --- | --- |
| Suites, cases e fixtures | `.agents/evals/suites/<slug>/` | Sim | Definições declarativas e reproduzíveis compartilhadas pelo time |
| Eval Proposals | `.agents/evals/proposals/<slug>.md` | Sim | Revisão, histórico e portabilidade de mudanças governadas |
| Sinais online (`lilka-hooks`) | `.agents/evals/signals/YYYY-MM-DD*.txt` | Opcional (`.gitignore` recomendável) | Fluxo append-only efêmero de observações de conversa |
| `eval_runs`, `eval_trials`, transcripts e métricas | SQLite local | Não | Volume alto, custos, latências e traces que podem conter dados sensíveis |
| `eval_signals` (índice unificado) e `eval_effect_snapshots` | SQLite local | Não | Replay determinístico, CAS e rollback de efeitos aplicados |

### 4.2 Contrato de Suite, Case, Runner e Graders

- **Cobertura de alvos:** `agent_prompt`, `skill`, `agency` (Lines), `memory` e `memory_engine`.
- **Campos-chave de `suite.yaml`:** `id`, `name`, `target_type`, `target_ref`, `mode` (`lightweight` | `sandbox`), `kind` (`capability` | `regression`), `trials` (`k`), `thresholds` (`minPassRate`, `maxCostUsd`, `timeoutMs`), `sandbox` (`allowShell`, `allowedTools`, `allowNetwork`, `copyFixtures`), `tags`.
- **Casos específicos de Skill:** frontmatter de `cases/<slug>.md` suporta `trigger_tests` (`should_trigger` / `should_not_trigger`) e comparação de `skill_lift` (execução com vs sem a skill carregada).
- **Execução Nível 1 (`lightweight`):** roda sem tools mutantes, `temperature: 0`, `LILKA_INTERNAL=1`, via `AiPort` ou `AcpStreamPort` (`isolatedEvaluation: true`). Cobre trigger evals, prompt/output evals e fixtures de `memory_engine`.
- **Execução Nível 2 (`sandbox`):** provisiona git worktree descartável (`eval-*` em detached HEAD via `WorktreeService`) ou `mkdtemp` + `fixtures/` quando não houver repositório Git. Injeta `LILKA_INTERNAL=1` e `DOTAGENTS_EVAL_SANDBOX=1`, silencia hooks recursivos de memória/eval, confina filesystem/shell ao `sandboxCwd` via `FileValidationService` e bloqueia por padrão MCPs externos, `git push`, `work_browser` autenticado e notificações.
- **Prova A/B (Baseline vs Candidate):** ao avaliar uma `Eval Proposal`, o runner aplica `proposedChange` apenas na cópia efêmera do trial (prompt em memória ou `.agents/` dentro do worktree descartável), roda `k` trials para Baseline e `k` para Candidate e anexa o relatório comparativo na proposal sem mutar o projeto real.
- **Graders em 3 camadas:**
  1. **Determinísticos (código):** `command`, `file_exists`, `file_contains`, `git_diff_matches`, `regex`, `json_schema`, `exact_match`, `contains`, `tool_called`, `tool_not_called`, `skill_triggered`.
  2. **LLM-as-a-judge:** juiz binário isolado (`pass`/`fail` + justificativa curta) com rubrica explícita sob `LILKA_INTERNAL=1`.
  3. **Humano (calibração):** override manual `Pass`/`Fail` + nota na inspeção de trial na UI para calibrar juízes automáticos.
- **Métricas e proteção de custo:** `passRate`, `pass@k` (ao menos 1 sucesso em `k`), `pass^k` (todos os `k` sucessos), delta Baseline vs Candidate, latência, tokens e custo com circuit breaker de budget/timeout por suite e por run.

### 4.3 Adoção Não-Obrigatória, Hooks e Tools

- **Níveis de adoção:**
  - **Nível 0 (Livre):** nenhum eval configurado; criação e edição de recursos funcionam normalmente.
  - **Nível 1 (Assistido):** hooks opcionais recomendam evals e tools permitem criar/executar suites ou promover traces sob demanda.
  - **Nível 2 (Contínuo):** usuário instala o Trigger Pack `lilka-evals` (ou cria packs próprios) para rodar verificações em background.
- **Política de auto-apply:** `autoApplyEvalPolicy` substitui o booleano atual por `off | always | only_when_eval_passes`. A aplicação manual de `Eval Proposal` permanece sempre liberada, exibindo aviso suave quando não há eval associado.
- **Hook opcional não-bloqueante:** `recommend_eval_on_change` (em `lilka-hooks`, desligável por pack/agente) apenas registra recomendação quando um recurso alterado não possui suite vinculada.
- **Kit de Tools de Evals:** `list_eval_suites`, `read_eval_suite`, `save_eval_suite`, `run_eval_suite`, `list_eval_signals`, `promote_trace_to_eval_case`, `list_eval_proposals`, `propose_eval`.
- **Kit de Tools de Trigger Packs:** `list_trigger_packs`, `create_trigger_pack`, `install_official_trigger_pack`, `save_pack_trigger`, `toggle_pack_trigger`, `delete_trigger_pack`.

### 4.4 Trigger Packs e Pacote Oficial `lilka-evals`

```text
{scopeRoot}/triggers/             # ~/.agents/triggers/ ou .agents/triggers/
├── <trigger-avulso>.md           # triggers individuais continuam suportados
└── <pack-slug>/
    ├── pack.yaml                 # name, description, version, publisher, enabled, tags
    ├── on-harness-change.md      # frontmatter: type, target_kind, eval_action, filtro/cron, active
    └── nightly-regression.md
```

- **Alvo nativo `eval` no Trigger:** além de `agency`, `agent` e `conversation`, `TriggerEntity` suporta `targetKind: 'eval'` com ações `run_suite`, `run_regression_suites` e `consolidate_signals`, evitando acordar um agente inteiro para disparar evals.
- **Novo evento em `TriggerType`:** `eval-run-failed` permite encadear notificação ou agente de investigação quando uma suite de regressão falha.
- **Pacote oficial opt-in `lilka-evals` (instalável via Marketplace, UI de Triggers ou tool):**

| Trigger do Pack | Tipo | Ação Nativa | Comportamento |
| --- | --- | --- | --- |
| `on-harness-change` | `file-watch` | `run_suite` (somente `lightweight`) | Observa `.agents/skills/**`, `.agents/agents/**`, `.agents/lines/**` e roda apenas suites leves do alvo alterado |
| `nightly-regression` | `cron` | `run_regression_suites` (`lightweight` + `sandbox`) | Executa suites marcadas como `regression` fora do horário de trabalho e alerta se `pass^k` cair |
| `idle-signal-consolidation` | `idle` | `consolidate_signals` | Consolida sinais pendentes de `.agents/evals/signals/` e gera `Eval Proposals` ou sugestões de caso |
| `post-line-audit` | `agency-task-complete` | `run_suite` | Roda suite de verificação vinculada após execuções críticas de uma Line |

### 4.5 Mapeamento do Rename Limpo v0 (`Improvements` → `Evals`)

| Camada | Antes (`Improvements`) | Depois (`Evals`) |
| --- | --- | --- |
| Módulo NestJS | `src/server/lilka/improvements/` (`ImprovementsModule`) | `src/server/lilka/evals/` (`EvalsModule`) |
| Entidade / Tabela | `ImprovementProposalEntity` | `EvalProposalEntity` (`eval_proposals`) |
| Tabelas auxiliares | `learning_signals`, `improvement_effect_snapshots`, `improvement_compensation_effects` | `eval_signals`, `eval_runs`, `eval_trials`, `eval_effect_snapshots`, `eval_compensation_effects` |
| Enums | `ImprovementTargetType`, `ImprovementProposalStatus` | `EvalTargetType`, `EvalProposalStatus`, `EvalRunMode`, `EvalRunStatus` |
| Router tRPC | `improvementRouter` | `evalRouter` |
| Host Capability SDK | `ctx.host.improvements` (`list`, `propose`, `readCompressionPrompt`, `updateCompressionPrompt`) | `ctx.host.evals` (evals) + `ctx.host.conversation_processing` (`readCompressionPrompt`, `updateCompressionPrompt`) |
| Tool principal | `propose_improvement` | `propose_eval` + kit completo de Evals e Trigger Packs |
| Notificações | `IMPROVEMENT_PROPOSAL`, `IMPROVEMENT_AWAITING_APPROVAL`, `improvementProposal`, `autoApplyImprovementProposals` | `EVAL_PROPOSAL`, `EVAL_AWAITING_APPROVAL`, `EVAL_RUN_FAILED`, `evalProposal`, `autoApplyEvalPolicy` |
| Snapshot Schema | `ImprovementSnapshotSchema` (`improvements`) | `EvalProposalSnapshotSchema` (`evalProposals`) + `EvalSuiteSnapshotSchema` (`evalSuites`) |
| Layout `.agents/` | `.agents/improvements/*.md` + `.agents/evals/*.txt` | `.agents/evals/{signals,suites,proposals}/` |
| Rota / UI Harness | `/harness/resources/improvements` (`ImprovementsView`, `HarnessImprovementsContent`) | `/harness/resources/evals` (`EvalsView` com abas `Suites`, `Runs`, `Signals`, `Proposals`; `HarnessEvalsContent`) |
| Dependency Cruiser | `'^src/server/lilka/improvements/domain/'` | `'^src/server/lilka/evals/domain/'` |

## 5. Riscos, Fronteiras de Segurança e Restrições de Arquitetura

1. **Ciclos de módulo NestJS:** `EvalsModule`, `TriggersModule`, `TasksModule` e `MemoriesModule` se referenciam mutuamente (trigger dispara eval; eval roda task/agent; memory engine publica proposal). Mitigar com portas abstratas/tokens de DI e resolução tardia via `ModuleRef`, sem criar acoplamentos circulares novos.
2. **Contenção e limpeza do Sandbox:** falhas ou crashes podem deixar worktrees `eval-*` órfãos em disco. Implementar cleanup obrigatório em `try/finally` e reaper no startup para worktrees temporários de eval, além de bloquear efeitos colaterais externos (MCPs mutantes, `git push`, `work_browser` autenticado, notificações) e aplicar circuit breaker de timeout/tokens/custo.
3. **Recursão em hooks e juízes LLM:** tanto o runner (`lightweight` e `sandbox`) quanto o *LLM-as-a-judge* invocam modelos sob o runtime do Lilka. Sempre executar com `LILKA_INTERNAL=1` e `DOTAGENTS_EVAL_SANDBOX=1` para impedir disparo recursivo de captura de sinais, memória ou auto-triggers.
4. **Realocação de `readCompressionPrompt`/`updateCompressionPrompt`:** manter esses métodos em `ctx.host.evals` misturaria compactação de conversa com avaliação. Realocá-los para `ctx.host.conversation_processing` exige atualizar `host-capabilities.types.ts`, `dotagents-capability.service.ts`, `dotagents-script-tools.seed.ts` e testes correlatos no mesmo corte.
5. **Paridade de contratos e guardrails de CI:** a renomeação e expansão afetam `src/infrastructure/repo/configs/dependency-cruiser.cjs`, `src/infrastructure/repo/quality-baseline.json`, `test/unit/tooling/quality-ratchet.test.ts`, `test/unit/server/lilka/llm-line-terminology-guardrail.test.ts`, `src/client/lilka/i18n/{en,pt,es}.ts`, `test/fixtures/i18n/legacy-visible-literals.json`, `test/test-manifest.json` e o cliente gerado em `src/client/lilka/trpc/server.ts`.

## 6. Sugestão de Macro-Fases para o `plan.md`

1. **Fase 1 — Rename completo v0 + Layout `.agents/evals/` + Unificação de Signals/Proposals:** migrar `improvements/` → `evals/`, realocar `readCompressionPrompt`/`updateCompressionPrompt` para `conversation_processing`, atualizar `dependency-cruiser.cjs`, snapshot schema, notificações, codecs portáteis e `lilka-hooks` (`.agents/evals/signals/`).
2. **Fase 2 — Suites Portáteis + Graders + Runner Nível 1 (`lightweight`):** schema/codec de `suite.yaml` e `cases/<slug>.md`, tabelas `eval_runs`/`eval_trials`, graders determinísticos + LLM-as-a-judge + override humano, métricas `pass@k`/`pass^k` e executor isolado (`AiPort` + ACP + Skill trigger tests + fixtures `memory_engine`).
3. **Fase 3 — Runner Sandbox Nível 2 + A/B Baseline vs Candidate:** worktrees efêmeros `eval-*` / `mkdtemp` + `fixtures/`, reaper no startup, contenção de tools/MCPs/rede/push, execução sandbox de Agents e Lines via `ExecuteTaskUseCase`/`ExecutionTraceService` e comparação Baseline vs Candidate vinculada a `Eval Proposals` e `autoApplyEvalPolicy`.
4. **Fase 4 — Trigger Packs + Alvo Nativo `eval` + Pacote Oficial `lilka-evals`:** loader e codecs para `.agents/triggers/<pack>/` e `~/.agents/triggers/<pack>/`, alvo nativo `eval` (`run_suite`, `run_regression_suites`, `consolidate_signals`), evento `eval-run-failed` em `TriggerType` e catálogo oficial opt-in `lilka-evals`.
5. **Fase 5 — Hooks Recomendadores + Tools de Evals e Trigger Packs:** hook opcional `recommend_eval_on_change`, migração de `propose_improvement` → kit de tools de Evals e novo kit de tools de Trigger Packs em `dotagents-script-tools.seed.ts` e `dotagents-capability.service.ts`.
6. **Fase 6 — UI Completa (`EvalsView` + `TriggersView`/Packs + Marketplace) + Validação Final:** substituir `ImprovementsView` por `EvalsView` (`Suites`, `Runs`, `Signals`, `Proposals` + promoção de trace para caso), estender `TriggersView` e `MarketplaceLayout` para Trigger Packs, regenerar `src/client/lilka/trpc/server.ts`, sincronizar i18n (`en/pt/es`) e rodar gates (typecheck, lint, depcruise, testes unit/integration/e2e e quality ratchet).
