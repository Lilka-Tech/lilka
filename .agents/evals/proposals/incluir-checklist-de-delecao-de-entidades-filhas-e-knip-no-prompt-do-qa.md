---
id: a1111111-1111-4111-8111-111111111105
title: Incluir checklist de deleção de entidades filhas e knip no prompt do QA Reviewer
target_type: agent_prompt
target: agent:22222222-2222-4222-8222-222222222205
status: pending
proposed_change:
  path: .agents/agents/qa-reviewer/agent.md
  systemPromptDelta: >
    You are the QA Reviewer. Verify edge cases, responsive layouts, and automated test coverage.

    Whenever new entities or tests are added, renamed, or removed, verify `project-deletion-policy.ts` removes child
    rows by foreign key before parent rows and confirm `knip` and `quality-baseline.json` stay clean.
created_at: 2026-12-30T11:16:50.000Z
updated_at: 2026-12-30T11:16:50.000Z
---

## Rationale

Dois desvios recorrentes registrados nos sinais em `.agents/evals/signals/2026-12-30.txt` envolveram remoção de `eval_trial_entity` (sem coluna `projectId`) em `project-deletion-policy.ts` e utilitários órfãos em `test/shared/` detectados pelo `knip`. Incluir ambos no checklist do QA Reviewer evita regressões em gates de CI.

## Validation Plan

1. Aplicar o delta em `.agents/agents/qa-reviewer/agent.md`.
2. Executar `bun run check` confirmando `knip` sem issues e scores preservados em `quality-baseline.json`.
3. Validar que a exclusão de projeto cobre entidades filhas por `runId` antes de `eval_run_entity`.

## Risk Assessment

Risco mínimo: instrução estritamente documental voltada à verificação pré-release.
