# Orquestração — agentes especializados v2

**Atualizado:** 2026-10-22

## Trilhas paralelas

| Trilha | Objetivo | Subagente / dono | Estado |
|--------|----------|------------------|--------|
| **M1** | P07-T09 gate vertical A01–A03 | `specialized-agents-m1-vertical.integration.test.ts` | **concluído** (5 testes) |
| **M2** | Catálogo A04–A08 (contratos + fixtures) | `ada19840` + `output-contracts.registry.ts` + `specialized-agents-a04-a08.json` | **verde** (4 testes fixture) |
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

## Critério M2 (recorte atual)

A04–A08 com manifesto portável, `ioProfile` válido e testes de fixture; consumidores P08/P07 runtime homologação remota ficam fora deste gate.
