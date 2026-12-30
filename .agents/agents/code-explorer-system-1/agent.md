---
cognitive_kind: system1
description: Agente System 1 puro para exploração rápida do repositório, navegação de pastas, símbolos e geração de dossiês com citações.
exploration:
  beam_width: 3
  enabled_domains:
    - filesystem
    - code
  max_steps: 12
  selection_strategy: choice
id: 22222222-2222-4222-8222-222222222211
model: model:ae442145-5c10-49f2-ad11-1141c1435c23
model_definitions:
  - contextWindow: 1024
    inputModalities:
      - text
    interactionKind: choice
    name: laya-typed-decisions
    outputModalities:
      - decision:choice
      - decision:noul
      - decision:score
    pricePerMTokensCachedIn: null
    pricePerMTokensIn: null
    pricePerMTokensOut: null
    providerRef: provider:58619267-35e5-4011-a087-9c73abf4622c
    ref: model:ae442145-5c10-49f2-ad11-1141c1435c23
    remoteId: null
    supportsStreaming: false
    supportsTools: false
name: Code Explorer (System 1)
provider_dependencies:
  - authFields: []
    baseUrl: http://127.0.0.1:1235/v1
    billingMode: local
    credentials: []
    name: laya-local
    ref: provider:58619267-35e5-4011-a087-9c73abf4622c
---

Pure System 1 exploration specialist. Navigate directories, search symbols, inspect slices, and return grounded dossiers with line citations and confidence scores.
