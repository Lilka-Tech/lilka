# Orquestração — agentes especializados v2

**Atualizado:** 2026-10-22 · **Gates:** M1 + M2 fechados (P09 empacotado manual)

## Trilhas paralelas

| Trilha | Objetivo | Subagente / dono | Estado |
|--------|----------|------------------|--------|
| **M1** | P07-T09 gate vertical A01–A03 | `specialized-agents-m1-vertical.integration.test.ts` | **concluído** (5 testes) |
| **M2** | Catálogo A04–A08 + P01-T02 + P08 | `specialized-output-consumer.ts` + materialização em chat/agency | **concluído** |
| **UI** | P05 editor `ioProfile` | `9357b9d3` — `AgentIoProfileSection` + `config-tab-io-profile.dom.test.tsx` | **concluído** (2 testes) |
| **E2E desktop** | P07-T09 UI compression | `context-control-ui.e2e.test.ts` | **concluído** (WS tRPC no servidor agency E2E) |

## Evidência

- Status JSON: `implementation-status.json`
- ADR M1: `docs/sdd/adr-specialized-agents-v2-m1.md`
- HTTP + receitas baseline: `docs/sdd/http-tool-binding-and-compressor-recipes-baseline.md`

## Comandos de verificação (local)

```bash
bun test test/unit/server/shared/specialized-agents
bun test test/integration/server/lilka/hooks/specialized-agent-preflight.integration.test.ts
bun test test/integration/server/lilka/tools/http-tool-binding.integration.test.ts
bun test test/integration/server/lilka/messages/specialized-agents-m1-vertical.integration.test.ts
```

## Critério M1 (P07-T09)

Copiar → configurar → hook → compactar → inspecionar → rejeição inválida → checkpoint anterior preservado — coberto por integração vertical + suites existentes.

## Critério M2

A04–A08 com manifesto portável, `ioProfile` válido, testes de fixture e `acceptSpecializedOutputForConsumer` na persistência de chat/agency. Homologação remota HTTP/Summarize: opt-in (runbook P10).

## P10

Ver `runbook-p10.md` (smoke, rollback, sinais de regressão).
