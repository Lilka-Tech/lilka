---
id: 11111111-1111-4111-8111-111111111305
title: "Subagent (System 1): Dossiê do pool gratuito"
parent_conversation: 11111111-1111-4111-8111-111111111304
created_at: 2026-12-17T15:14:00.000Z
updated_at: 2026-12-17T15:14:00.000Z
---

# Subagent (System 1): Dossiê do pool gratuito

## User

Mapeie como o Lilka Free agrega os 22 provedores HTTP e 12 ACPs gratuitos e destaque os guardrails contra modelos pagos.

## Assistant

### Dossiê System 1 — Arquitetura do Lilka Free

Exploração concluída em **4 passos** (`hybrid`, beam=3, confiança final **94%**):
- **22 provedores HTTP gratuitos permanentes** mapeados em `free-provider-allowlist.config.ts` e `free-provider-catalog.config.ts` (com `Kilo Gateway` e `OVHcloud AI` prontos sem API key).
- **12 agentes ACP gratuitos** do registry oficial, com isolamento estrito para `opencode`, `kilo` e `cline` (aceitando `opencode/big-pickle` e bloqueando `opencode-go/*`).
- **Proteção contra placeholders**: `Cloudflare Workers AI` só entra no sync/pool após informar o `Account ID`.
