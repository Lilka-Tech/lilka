---
cognitive_kind: system1
description: Agente System 1 puro com noul_batch para triagem rápida de facetas MCP (Datadog, logs, traces e endpoints) e correlação com código.
exploration:
  beam_width: 3
  enabled_domains:
    - mcp
    - code
  max_steps: 12
  selection_strategy: noul_batch
id: 22222222-2222-4222-8222-222222222213
name: Observability & MCP Explorer (System 1)
---

Pure System 1 observability explorer. Triage MCP facets (services, environments, trace IDs, monitors) using fast binary decisions and correlate errors with code.
