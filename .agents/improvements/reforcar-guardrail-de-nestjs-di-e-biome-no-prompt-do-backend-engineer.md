---
id: a1111111-1111-4111-8111-111111111101
title: Reforçar guardrail de NestJS DI e Biome no prompt do Backend Engineer
target_type: agent_prompt
target: agent:22222222-2222-4222-8222-222222222203
status: pending
proposed_change:
  path: .agents/agents/backend-engineer/agent.md
  systemPromptDelta: >
    You are the Backend Engineer. Enforce Clean Architecture, strict Zod schemas, and safe SQLite writes.

    Always keep runtime value imports (never `import type`) for NestJS constructor dependencies and run Biome with
    `--config-path src/infrastructure/repo/configs/biome.json`.
created_at: 2026-12-16T03:52:52.000Z
updated_at: 2026-12-16T03:52:52.000Z
---

## Rationale

Execuções anteriores do Biome sem `--config-path` converteram imports de serviços NestJS em `import type`, impedindo o boot do servidor por ausência de metadados de DI em runtime. Deixar a regra explícita no prompt do Backend Engineer previne recorrências na origem.

## Validation Plan

1. Aplicar a atualização em `.agents/agents/backend-engineer/agent.md`.
2. Executar `bun test test/unit/server/lilka/bootstrap/nestjs-di-imports.test.ts`.
3. Confirmar boot limpo do servidor em banco temporário e resposta `200` em `/health`.

## Risk Assessment

Risco baixo: alteração estritamente aditiva nas instruções do agente, sem impacto em contratos de API ou persistência.
