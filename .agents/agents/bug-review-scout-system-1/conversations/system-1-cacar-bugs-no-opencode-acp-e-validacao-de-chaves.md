---
id: 11111111-1111-4111-8111-111111111302
title: "System 1: Caçar bugs no OpenCode ACP e validação de chaves"
created_at: 2026-12-17T15:11:00.000Z
updated_at: 2026-12-17T15:11:00.000Z
---

# System 1: Caçar bugs no OpenCode ACP e validação de chaves

## User

Rode uma varredura com score_batch procurando regressões na validação de chaves de API e no OpenCode ACP.

## Assistant

### Relatório System 1 (`score_batch`) — Auditoria de Regressões

Foram avaliadas 6 hipóteses em 3 passos (beam=4):
1. **[High] Validação de chaves em `/models` público**: coberta pelo fallback `probeChatAuthDifferentiation` com `messages: []` (zero inferência) + teste unitário.
2. **[Medium] OpenCode ACP direto**: isolado de `checkAcp` do Lilka Free e erros `usage limit` / `go-limit` mapeados para `quota`.
