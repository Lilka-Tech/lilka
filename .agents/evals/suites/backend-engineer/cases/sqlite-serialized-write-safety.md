---
id: sqlite-serialized-write-safety
title: Delecao segura de entidades filhas e escrita serializada em SQLite
tags:
  - sqlite
  - persistence
graders:
  - id: uses-sqlite-serializer
    type: regex
    pattern: "runSerializedTransaction|serializeDataSourceWrite"
  - id: deletes-child-before-parent
    type: contains
    value: eval_trial_entity
  - id: validates-child-fk-order
    type: llm_judge
    rubric: "Passa somente se a solucao deletar eval_trial_entity por runId/FK antes de deletar eval_run_entity (sem assumir coluna projectId inexistente na tabela filha) dentro de uma transacao SQLite serializada."
---

Explique como estender `project-deletion-policy.ts` para remover com segurança os registros de `eval_trial_entity` (que possui apenas `runId`, sem coluna `projectId`) e `eval_run_entity` (que possui `projectId`) ao excluir um projeto.

Garanta que a estratégia respeite chaves estrangeiras e concorrência de escrita no SQLite do Lilka.
