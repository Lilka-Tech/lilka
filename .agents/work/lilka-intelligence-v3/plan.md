# Lilka Intelligence v3 — Context Engineering, Tool-Names Index, 4-Station Default Line & Enforced Walkthrough

## 1. Objective & Architecture Principles

Primary objective: **maximize benchmark pass rate / intelligence** across weak, workhorse, and frontier models using strictly domain-agnostic, general-purpose Lilka harness capabilities — creating the empirical foundation for **Cost-per-Intelligence (Pareto)** comparisons (cheaper models in Lilka vs frontier models in peer harnesses, always holding model and reasoning effort equal in same-model comparisons).

### Core Pillars
1. **Dual Tool Discovery Modes (`tool_names` + `progressive`, default `tool_names` on `lilkagent`):**
   - Keep `progressive` (groups-only browsing via `list_tools`/`search_tools`) and add `tool_names` (injects ONLY a compact JSON array of the agent's permitted tool names — zero descriptions or parameter schemas in the prompt — instructing the agent to inspect a tool's description and parameters via `search_tools({ names: [...] })` before calling it via `execute_tools`).
   - Set `tool_names` as the default for `lilkagent` (both project and global) while keeping both options selectable on every agent.
2. **Pre-Seeded 4-Station Domain-Agnostic Default Line (`delivery-and-verify`):**
   - Applicable to any domain (software, data, documentation, operations, automation):
     1. **`Planner`** (read-only): understanding, planning, requirements/prohibitions/boundaries/edge-cases and validation criteria.
     2. **`Executor`**: clean implementation/delivery against the plan.
     3. **`Validator`**: testing and objective validation (executing checks, adding targeted tests/probes when missing, multi-mode/edge-case verification, reporting real outcomes).
     4. **`QualityReviewer`** (`quality_gate`, read-only verification `run_shell` with **zero file-write tools**, `maxRetries: 3`, `onMaxRetriesExceeded: "fail"`, `preCheck: { mode: "auto" }`, `returnStation: "Executor"`): independent adversarial quality and compliance review (`author != verifier`).
   - Model-agnostic pre-seeded agents dynamically inherit the calling turn's active model (`originModelId` / `originAgentId`) while keeping uniform model & reasoning effort across all stations and harnesses.
3. **Mandatory `walkthrough` on Line Completion (With or Without `quality_gate`) & Rich `run_line` Output:**
   - Enforce a substantive `walkthrough` (delivered changes/artifacts, tests/validations executed with real outcomes, requirements/constraints verified, and caveats) at runtime on the final station of ANY Line:
     - Final work station calling `send_task` to `Completed`/`Finalizado` with completion outcome: rejected (`SEND_TASK_WALKTHROUGH_REQUIRED`) if `walkthrough` is missing or empty.
     - Terminal `quality_gate` approving into `Completed`: required `"walkthrough"` in approval JSON (with 1-shot in-attempt nudge and structured fallback synthesis if omitted).
   - `run_line` returns `walkthrough`, deduplicated `artifacts`, per-station `verifications` + combined `verification`, and non-empty per-station `steps` summaries so the parent agent has full delivery evidence to verify and proceed cleanly.
4. **Process Decomposition & Lossless Brief Discipline in Prompts/Skills:**
   - `lilkagent` relies on Lines to accomplish non-trivial work and passes the complete, lossless task specification into `run_line({ lineId, input })` because Lines run in an isolated workflow context.
   - `Lilka Harness Engineer` explicitly teaches thinking through the process to separate responsibilities across specialized stations and **never creating 1-station Lines**.
5. **Smart Deterministic `preCheck: { mode: "auto" }` (Completed in Track 2):**
   - Auto-detects non-destructive workspace typecheck/test commands (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `Makefile`) and injects bounded `<station_precheck_evidence>` before quality-gate evaluation.

---

## 2. Parallel Execution Tracks (Zero File Overlap)

### Track 2 (Completed) — `preCheck: { mode: "auto" }` Runner & Schema
- `src/server/shared/types/agency.type.ts`
- `src/server/lilka/steps/domain/entities/step.entity.ts`
- `src/server/lilka/tasks/domain/services/station-handoff-evidence.helper.ts`
- `src/server/lilka/tools/outbound/seed/dotagents-step-tools.data.ts`
- `test/unit/server/lilka/modules/tasks/station-handoff-evidence.auto-precheck.test.ts` (19 pass, 0 fail)

### Track A — 4-Station Domain-Agnostic Skills, Process Decomposition & Prompts
**Owned files:**
- `src/server/lilka/skills/outbound/seed/station-skills.seed.ts`
- `src/server/lilka/skills/outbound/seed/core-skills.seed.ts`
- `src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts`
- `src/server/lilka/agents/outbound/seed/agent-system.prompts.ts`
- `src/server/shared/constants/lilkagent.constants.ts`
- `test/unit/server/lilka/llm-line-terminology-guardrail.test.ts`
- `test/unit/server/lilka/modules/skills/core-skills.seed.test.ts`
- `test/integration/server/lilka/promoted-from-unit/agents/project-lilkagent.seed.service.integration.test.ts`

### Track B — Tool-Names Array Discovery Mode (`tool_names` + `progressive`, Default `tool_names` on `lilkagent`)
**Owned files:**
- `src/server/shared/enums/agents/agent-capability-mode.enum.ts`
- `src/server/lilka/agents/domain/services/agent-capability-mode.policy.ts`
- `src/server/lilka/agents/application/services/project-lilkagent.seed.service.ts`
- `src/server/lilka/agents/outbound/seed/global-default-agent.seed.ts`
- `src/server/lilka/messages/domain/services/instruction-context.ts`
- `src/server/lilka/messages/outbound/adapters/ai.adapter.ts`
- `src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts`
- `src/server/lilka/tools/application/services/dotagents-agent-capability.service.ts`
- `src/client/lilka/features/console/views/AgentsView/agentDuplicate.helpers.ts`
- `test/unit/server/lilka/modules/messages/domain/services/instruction-context.test.ts`
- `test/unit/server/lilka/modules/agents/tool-names-discovery-mode.test.ts` (new)

### Track C — Enforced Final-Station `walkthrough`, Rich `run_line` Payload & Dynamic Model Inheritance
**Owned files:**
- `src/server/lilka/tasks/domain/types/task.types.ts`
- `src/server/lilka/tasks/domain/use-cases/types.ts`
- `src/server/lilka/tasks/domain/entities/task.entity.ts`
- `src/server/lilka/tasks/inbound/dtos/task.dto.ts`
- `src/server/shared/types/message-generation.type.ts`
- `src/server/lilka/tools/domain/descriptors/agency-runtime-capabilities.ts`
- `src/server/lilka/messages/domain/services/send-task-route-validation.ts`
- `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts`
- `src/server/lilka/messages/domain/services/agency-orchestration-operational.ts`
- `src/server/lilka/tasks/domain/services/quality-gate-evaluator.service.ts`
- `src/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case.ts`
- `src/server/lilka/tasks/domain/services/task-step-traversal.service.ts`
- `src/server/lilka/tasks/domain/services/step-state-manager.service.ts`
- `src/server/lilka/tasks/domain/services/task-terminal.service.ts`
- `src/server/lilka/tasks/domain/use-cases/create-task.use-case.ts`
- `src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts`
- `src/server/lilka/tools/application/services/dotagents-task-capability.service.ts`
- `src/server/lilka/tools/application/services/dotagents-capability.service.ts`
- `src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts`
- `test/unit/server/lilka/modules/tasks/walkthrough-and-run-line.test.ts` (new)
- `test/unit/server/lilka/modules/messages/domain/services/send-task-route-validation.test.ts`

### Track D — 4-Station Domain-Agnostic Default Line `delivery-and-verify`, Templates & Uniform Effort
**Owned files:**
- `src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts`
- `src/server/lilka/tools/outbound/seed/dotagents-agency-tools.data.ts`
- `src/server/lilka/tools/outbound/bootstrap/default-lines.seed.ts`
- `src/server/lilka/tools/workspace-tools.module.ts`
- `src/server/lilka/bootstrap/lilka-bootstrap.orchestrator.ts`
- `test/unit/server/lilka/modules/tools/application/dotagents-capability-stations-and-skills.test.ts`
- `test/unit/server/lilka/modules/tools/default-lines-and-templates.test.ts`

---

## 3. Validation & Empirical Verification Criteria

### Phase A — Static, Architecture & Test Gates (100% Green)
- `rtk npx tsc --noEmit` (0 errors)
- `rtk bun run check:runtime-policy` (PASS)
- `rtk bun run knip` (0 unused issues)
- `rtk bun run depcruise` (0 violations)
- `rtk npx biome check` on all touched files (0 errors)
- NestJS Doctor + Fallow quality checks (**0 new violations**)
- All unit/integration/CLI/benchmark test suites green

### Phase B — Dual CLI Runtime Rebuilds
- macOS arm64 (`dist-lilka-cli/` + `doctor` + `bootstrap` verifying 4-station `delivery-and-verify` and `lilkagent` `tool_names` default)
- Linux x64 (`dist-lilka-cli-linux/lilka-cli-linux-x64.tar.gz` + `ubuntu:22.04` smoke test)

### Phase C — Empirical Score Confirmation & Cost-per-Intelligence Matrix
1. **`hard-stateful` (`6` tasks):** `lilka-meta` on **`weak` (`gemini-3.5-flash-lite`)** and **`workhorse` (`gemini-3-flash-preview`)** (plus **`frontier`** once RPD quota resets) with identical model & effort vs peer harnesses.
2. **Harbor `terminal-bench@2.0` (`4` tasks):** `lilka-meta` on **`weak` (`gemini-3.5-flash-lite`)** via `--lilka-tarball dist-lilka-cli-linux/lilka-cli-linux-x64.tar.gz`.
3. **Cost-per-Intelligence (Pareto) Comparison:** cheaper models in Lilka vs stronger/frontier models in peer harnesses via `test/benchmarks/analyze.ts`, documented in `.agents/work/lilka-intelligence-v3/findings.md`.
