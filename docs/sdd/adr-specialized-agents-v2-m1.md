# ADR — Agentes especializados v2 (gates M1 + M2)

**Data:** 2026-10-22 · **Norma:** `Lilka_Spec_Agentes_Especializados_v2.md` · **Plano:** `Lilka_Plano_Implementacao_Agentes_Especializados_v2.md`

## Decisão

Consumidores (hooks de compactação) referenciam apenas `agent.id`. Comportamento, provider, tools e mapeamento de resposta ficam no agente. Não há `compression.backend`, provider ScaleDown no core, reativação de System One/decision prelude, nem ClosedAgentExecutor dedicado.

## Gates fechados

### M1 — núcleo compressor

- Contrato `context-compression/v1` e compatibilidade legada.
- Hook + `PrepareConversationContextUseCase`, defaults `engineSource: conversation`, migração `lilkagent-compression*`.
- `ioProfile`, preflight (`specializedAgentPreflight`), marketplace export/import.
- UI (`HookActionEditor`, `AgentIoProfileSection`), HTTP auth binding declarativo.
- Integração vertical + E2E `context-control-ui.e2e.test.ts` (WS tRPC no servidor agency E2E).

### M2 — catálogo e consumidores tipados

- Receitas portáveis A01–A03 (`context-compressor-recipes-a01-a03.json`) e A04–A08 (`specialized-agents-a04-a08.json`) com registro de contratos.
- **P01-T02:** materialização na run principal (`GenerateConversationStreamUseCase`, `GenerateTaskStepMessageUseCase`) via `applySpecializedMaterializationToGeneration`; validação de consumidor com `acceptSpecializedOutputForConsumer`.
- **P08:** consumidor estrutural para memória/agency/UI (validação de envelope antes de persistir output tipado).

Evidências: `docs/sdd/evidence/specialized-agents-v2-m1-gate/` (`implementation-status.json`, `runbook-p10.md`).

## Fora do CI (opt-in / produto empacotado)

- Homologação remota Summarize/HTTP com refs de auth HTTP do projeto (A03, A05–A07): runbook P10.
- P09 smoke desktop empacotado SCN-27: mesma suíte Playwright agency com build empacotado (não automatizado neste repo gate).

## Descartado do plano anterior

Provider enum ScaleDown, `compression.backend`, engine tool-only universal, executor fechado como caminho principal.
