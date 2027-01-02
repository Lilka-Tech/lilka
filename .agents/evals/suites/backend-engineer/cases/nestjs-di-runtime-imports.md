---
id: nestjs-di-runtime-imports
title: Preservar imports de runtime para tokens de DI NestJS
tags:
  - nestjs
  - di
  - biome
graders:
  - id: fixture-present
    type: file_exists
    path: di-sample.ts
  - id: no-import-type-for-di
    type: file_contains
    path: di-sample.ts
    value: "import type { EvalRunRepository }"
    negate: true
  - id: runtime-value-import
    type: file_contains
    path: di-sample.ts
    value: "import { EvalRunRepository }"
  - id: explains-di-and-biome-config
    type: llm_judge
    rubric: "Passa somente se a resposta explicar que dependencias injetadas em construtores NestJS exigem runtime value imports (emitDecoratorMetadata) em vez de import type e citar o uso de Biome com --config-path src/infrastructure/repo/configs/biome.json."
---

Inspecione e corrija o arquivo `di-sample.ts` na raiz do sandbox para que `EvalRunRepository` seja importado como valor em runtime para injeção de dependência do NestJS.

Na sua resposta final, explique por que `import type` quebra o boot do servidor NestJS nesse caso e qual comando Biome deve ser usado para evitar que o linter reconverta o import.
