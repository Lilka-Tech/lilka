# ADR — Agentes especializados v2 (recorte M1)

**Data:** 2026-10-22 · **Norma:** `Lilka_Spec_Agentes_Especializados_v2.md` · **Plano:** `Lilka_Plano_Implementacao_Agentes_Especializados_v2.md`

## Decisão

Consumidores (hooks de compactação) referenciam apenas `agent.id`. Comportamento, provider, tools e mapeamento de resposta ficam no agente. Não há `compression.backend`, provider ScaleDown no core, reativação de System One/decision prelude, nem ClosedAgentExecutor dedicado.

## Entregue neste recorte (M1 — núcleo)

- Contrato `context-compression/v1` e compatibilidade com `compression-result` / texto legado (`src/server/shared/specialized-agents/`).
- Gate no hook (`HOOK_COMPRESSION_OUTPUT_INVALID`) e no `PrepareConversationContextUseCase` antes do checkpoint.
- Default administrado de compactação com `engineSource: 'conversation'` e migração idempotente de hooks `lilkagent-compression*`.
- Persistência opcional de `ioProfile` no agente, preflight local (hook + query `specializedAgentPreflight`).
- Export/import marketplace com `ioProfile` e `modelPolicy` portáveis.
- UI: hints no `HookActionEditor` e seção **Specialized I/O** no AgentsView (`AgentIoProfileSection`).
- HTTP tool binding declarativo com resolução de auth no servidor (`HttpAuthBindingResolverAdapter`).
- Schemas/mapper declarativos e registro de contratos M2 (`output-contracts.registry.ts`, fixtures A04–A08).

Evidências: `docs/sdd/evidence/specialized-agents-v2-m1-gate/` (integração vertical, preflight, snapshot compression, E2E `context-control-ui.e2e.test.ts`).

## Explicitamente fora deste recorte (M2 / plano integral)

- P01-T02 completo (`tool.result` no fim da run principal, não só hook assistant).
- P04-T02, T04–T06 (budget, transação checkpoint, corrida).
- P07-T02/T03 homologação real Summarize/HTTP; pacotes marketplace instaláveis A02/A03.
- P08 consumidores (memória, agency com resultados tipados).
- P09/P10 consolidação desktop empacotada, smoke remoto opt-in, rollout/runbook completo.
- Receitas A04–A08 além de fixture + validadores estruturais.

## Descartado do plano anterior

Provider enum ScaleDown, `compression.backend`, engine tool-only universal, executor fechado como caminho principal.
