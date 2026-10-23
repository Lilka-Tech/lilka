# Runbook — Agentes especializados v2 (P10)

## Rollback

1. Desabilitar hooks de compactação que referenciam agentes com `ioProfile` (projeto/usuário) e restaurar o agente administrado `Context Compressor` legado via defaults (`ProjectHookDefaultsService`).
2. Remover `ioProfile` dos agentes customizados afetados (AgentsView → Specialized I/O → limpar JSON) ou reimportar snapshot de projeto anterior.
3. Validar: `bun test test/integration/server/lilka/messages/specialized-agents-m1-vertical.integration.test.ts`.

## Smoke local (obrigatório antes de release)

```bash
bun test test/unit/server/shared/specialized-agents
bun test test/integration/server/lilka/messages/specialized-agents-m1-vertical.integration.test.ts
bun test test/integration/server/lilka/hooks/specialized-agent-preflight.integration.test.ts
bun test test/integration/server/lilka/tools/http-tool-binding.integration.test.ts
CI=1 bunx playwright test --config test/e2e/lilka/agency/playwright.config.ts context-control-ui.e2e.test.ts
```

## Smoke remoto (opt-in)

- Homologação HTTP real (A03/A05–A07): configurar refs no projeto (`compressorApiToken`, `extractorApiToken`, etc.) via resolvedor; não commitar segredos. Baseline mock: `http-tool-binding.integration.test.ts`.
- Summarize-compatible (A04): validar envelope `document-summary/v1` contra provider real fora do CI.

## Sinais de regressão

- `HOOK_COMPRESSION_OUTPUT_INVALID` ou `SPECIALIZED_CONSUMER_*` em runs de chat/agency.
- Composer preso em “Preparing model…” em E2E agency → verificar `attachLocalSubscriptions` no servidor de teste e proxy `ws: true`.
