---
id: 11111111-1111-4111-8111-111111111303
title: "System 1: Triagem de MCPs e facetas de observabilidade (noul_batch)"
created_at: 2026-12-17T15:12:00.000Z
updated_at: 2026-12-17T15:12:00.000Z
---

# System 1: Triagem de MCPs e facetas de observabilidade (noul_batch)

## User

Verifique como as facetas declarativas de MCP alimentam o motor System 1 para investigar logs e traces.

## Assistant

### Triagem System 1 (`noul_batch`) — Facetas de Observabilidade MCP

A triagem binária (`noul_batch`) validou o contrato ponta a ponta de facetas declarativas para servidores MCP (ex.: Datadog, Prometheus, logs):
- **Schema**: `McpDeclarativeCatalogBindingSchema` em `src/server/shared/types/decision-exploration.ts`.
- **UI de configuração**: `McpExplorationFacetsCard.tsx` dentro da aba **MCPs**.
