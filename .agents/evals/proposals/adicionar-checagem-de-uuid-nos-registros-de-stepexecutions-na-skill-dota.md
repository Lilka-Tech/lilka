---
id: a1111111-1111-4111-8111-111111111103
title: Adicionar checagem de UUID nos registros de stepExecutions na skill DotAgents Architecture
target_type: skill
status: pending
proposed_change:
  path: .agents/skills/dotagents-architecture/SKILL.md
  body: >
    - Todo `visitId` e `wrapperVisitId` hidratado a partir de `.agents/lines/*/tasks/*.md` deve ser UUID determinístico
    (via `stableUuid`) para satisfazer `TaskDto.StepExecutionRecord` no tRPC.
created_at: 2026-12-16T16:09:23.000Z
updated_at: 2026-12-16T16:09:23.000Z
---

## Rationale

A hidratação anterior usava identificadores textuais `imported:...` em `visitId`, causando falha de validação de saída (`Output validation failed`) em `taskRouter.queryTasks`. Documentar essa invariante na skill evita regressões em futuros codecs de histórico.

## Validation Plan

1. Incorporar o item ao checklist de `.agents/skills/dotagents-architecture/SKILL.md`.
2. Validar o schema `TaskDto.StepExecutionRecord` nos testes unitários de importação de tasks.

## Risk Assessment

Risco mínimo: melhoria documental na skill sem efeitos colaterais de runtime.
