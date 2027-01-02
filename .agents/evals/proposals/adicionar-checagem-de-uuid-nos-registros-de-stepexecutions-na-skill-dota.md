---
id: a1111111-1111-4111-8111-111111111103
title: Adicionar checagem de UUID nos registros de stepExecutions na skill DotAgents Architecture
target_type: skill
status: pending
proposed_change:
  action: create
  name: dotagents-architecture
  description: Invariantes de arquitetura DotAgents, UUIDs determinísticos em stepExecutions e codecs portáteis.
  content: |
    # DotAgents Architecture

    - Todo `visitId` e `wrapperVisitId` hidratado a partir de `.agents/lines/*/tasks/*.md` deve ser UUID determinístico
      (via `stableUuid`) para satisfazer `TaskDto.StepExecutionRecord` no tRPC.
    - Mantenha codecs portáteis alinhados aos schemas Zod de `project-snapshot.schema.ts`.
created_at: 2026-12-30T11:05:54.000Z
updated_at: 2026-12-30T11:59:44.000Z
---

## Rationale

A hidratação anterior usava identificadores textuais `imported:...` em `visitId`, causando falha de validação de saída (`Output validation failed`) em `taskRouter.queryTasks`. Documentar essa invariante na skill evita regressões em futuros codecs de histórico.

## Validation Plan

1. Aplicar a criação da skill `dotagents-architecture`.
2. Validar o schema `TaskDto.StepExecutionRecord` nos testes unitários de importação de tasks.

## Risk Assessment

Risco mínimo: skill documental sem efeitos colaterais de runtime.
