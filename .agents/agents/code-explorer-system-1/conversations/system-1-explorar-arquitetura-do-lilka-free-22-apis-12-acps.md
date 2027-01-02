---
id: 11111111-1111-4111-8111-111111111301
title: "System 1: Explorar arquitetura do Lilka Free (22 APIs + 12 ACPs)"
created_at: 2026-12-17T15:10:00.000Z
updated_at: 2026-12-17T15:10:00.000Z
---

# System 1: Explorar arquitetura do Lilka Free (22 APIs + 12 ACPs)

## User

Explore a arquitetura do Lilka Free e confirme como os 22 provedores HTTP gratuitos e os 12 ACPs entram no pool sem vazar modelos pagos.

## Assistant

### Dossiê System 1 — Arquitetura do Lilka Free

Exploração concluída em **4 passos** (`hybrid`, beam=3, confiança final **94%**):
- **22 provedores HTTP gratuitos permanentes** mapeados em `free-provider-allowlist.config.ts` e `free-provider-catalog.config.ts` (com `Kilo Gateway` e `OVHcloud AI` prontos sem API key).
- **12 agentes ACP gratuitos** do registry oficial, com isolamento estrito para `opencode`, `kilo` e `cline` (aceitando `opencode/big-pickle` e bloqueando `opencode-go/*`).
- **Proteção contra placeholders**: `Cloudflare Workers AI` só entra no sync/pool após informar o `Account ID`.
