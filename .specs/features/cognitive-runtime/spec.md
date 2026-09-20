# Cognitive Runtime — execution strategies

**Status:** Pivot, global hardening and System 1 Only (CRP-01–37) verified. CognitivePolicy/CRU evolution below remains a separate active scope. Solicitação de 2026-09-19 amplia a mesma spec, sem novo tipo de Agent.
**Skill:** `.cursor/skills/tlc-spec-driven/SKILL.md`.

## Problem Statement

O runtime existente usa System 1 antes de uma chamada generativa para forçar uma tool; o AI SDK ainda controla todas as iterações. O mesmo Agent precisa alternar o controlador sem duplicar o loop ou transformar Jev em conceito de domínio.

## Goals

- [x] Suportar `system_2_only`, `system_1_first`, `system_2_first` no mesmo Agent.
- [x] Reusar o loop de tools, executor, validação, journal, compaction e fallback existentes.
- [x] System 1 First executa decisões fechadas sem chamada generativa e retoma controle após cognição aberta.
- [x] Validar localmente com fakes/mocks e verificação independente.
- [x] Suportar `system_1_only` como execução fechada, sem invocação direta ou indireta de System 2.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Benchmark, tuning de latência/custo | Explicitamente adiado pelo usuário |
| Chamada real Jev e tokens externos | Não necessários para entregar ou testar |
| Reescrita do loop e três tipos de Agent | Contraria o pivot |
| Controlar iterações privadas do processo ACP | ACP não oferece seam de uma etapa; manter compatibilidade e fallback explícito para S2 First nesse transporte |
| Publicação remota, comentários, deploy | Não solicitados |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Campo ausente em agentes antigos | Resolver S2 First se backend + modo ativos; senão S2 Only | Preservar comportamento existente | Decided |
| Strategy independente de shadow/authority | `executionStrategy` nullable; S1 First requer backend e authority; shadow mantém S2 no controle | Shadow não pode executar decisões | Decided |
| S2 continua normal | Usar o modelo generativo e fallbacks já configurados | Pedido explícito | Decided |
| Ação com argumentos abertos em S1 First | S1 seleciona tool/args fechados; S2 preenche conteúdo aberto com escolhas fechadas preservadas | S1 não inventa conteúdo | Decided |
| DONE | Só oferecer quando há resultado da execução atual; se indisponível ou falho após resposta final, conservar a resposta | Evitar conclusão vazia e loop sem progresso | Decided |
| ACP/Copilot | S1 First solicitado usa S2 First efetivo com motivo observável; UI explica a limitação | Loop remoto não controlado pelo harness | Decided |
| Persistência | Campo opcional em entity/DTO/copy/snapshot/portable, migração idempotente | Compatibilidade sem migração destrutiva | Decided |
| Spec anterior | Preservar histórico, substituir itens de benchmark/Notion por validação local do pivot | Escopo atual do usuário prevalece | Decided |
| System 1 Only sem backend/authority | Preservar strategy solicitada e encerrar com erro explícito; nunca resolver para S2 | A proibição de geração prevalece sobre fallback legado | Decided |
| Operação aberta/unsupported | Encerrar execução com código `SYSTEM_1_ONLY_UNSUPPORTED` e motivo, preservando efeitos/resultados anteriores | Não inventar argumentos nem comunicar sucesso de uma ação não executada | Decided |
| Dependência de modelo generativo | Executar o loop local sem resolver provider/credenciais e sem exigir modelo generativo configurado | O estado/candidatos são fatos do runtime | Decided |
| Geração indireta | Restrição por execução herdada por chamadas internas, bloqueios nas fronteiras de provider/transporte e supressão de atividades/hooks generativos | Tools com schema fechado podem conter efeitos generativos | Decided |
| Executors opacos e delegação existente | Não oferecer MCP/custom/process dispatch ou delegação cujo executor exige geração; reportar limite explícito. Ações fechadas executáveis permanecem no executor compartilhado | Não há contrato que prove ausência de geração nesses handlers atuais | Decided |
| Contexto | Manter retrieval/ranking de memory/knowledge e dados existentes; usar preparação determinística, sem resumos gerados | Recuperação/seleção não requer conteúdo aberto | Decided |

**Open questions:** none. Jev real é validação futura, não blocker.

## User Stories

### P1: Estratégia intercambiável e compatibilidade

**User Story:** Como operador, escolho o controlador do Agent sem recriá-lo.

**Acceptance Criteria**:
1. WHEN `executionStrategy=system_2_only` THEN o runtime SHALL executar o loop generativo sem invocar System 1, inclusive gates de knowledge/workflow. (CRP-01)
2. WHEN strategy está ausente THEN o runtime SHALL preservar S2 First para System 1 ativo e S2 Only sem backend/modo. (CRP-02)
3. WHEN `system_2_first` está ativo THEN o runtime SHALL preservar o coprocessador de decisões fechadas e shadow sem transferir o controlador principal. (CRP-03)
4. IF System 1 não está disponível ou não tem autoridade nas três strategies originais THEN o runtime SHALL manter execução generativa compatível. (CRP-04)

### P2: System 1 First controla etapas

**User Story:** Como operador, quero decisões fechadas executadas pelo runtime e S2 reservado à cognição aberta.

**Acceptance Criteria**:
1. WHEN uma etapa S1 First começa THEN o runtime SHALL consultar S1 com objetivo, resultados anteriores, capabilities, constraints e candidatos válidos antes de chamar S2. (CRP-05)
2. WHEN S1 seleciona tool e todos os argumentos necessários são fechados válidos THEN o runtime SHALL executar pelo mesmo tool executor sem chamar o modelo generativo. (CRP-06)
3. WHEN S1 escala ou faltam argumentos abertos THEN o runtime SHALL usar o S2 configurado, preservar os argumentos fechados validados e devolver resultado/estado ao S1. (CRP-07)
4. WHEN S2 produz resposta final THEN o runtime SHALL devolver esse resultado ao S1 antes de concluir ou selecionar uma próxima ação. (CRP-08)
5. The runtime SHALL manter um único loop de execução de tools para as três strategies. (CRP-09)
6. IF backend falha, expira, retorna decisão inválida ou confiança baixa nas strategies que permitem S2 THEN o runtime SHALL fazer fallback S2 sem executar a escolha inválida. (CRP-10)
7. IF a execução é cancelada THEN o runtime SHALL interromper antes de executar uma nova ação. (CRP-11)

### P3: Backend genérico e decisões seguras

**User Story:** Como mantenedor, substituo Jev sem mudar Agent/Harness.

**Acceptance Criteria**:
1. The System 1 contract SHALL manter estado/espaço/seleções genéricos e speculative fan-out como capability do backend. (CRP-12)
2. WHEN a capability de fan-out está habilitada THEN o runtime SHALL avaliar perguntas condicionais e materializar somente branches selecionados; sem capability SHALL decidir sequencialmente. (CRP-13)
3. WHEN capacidades, schemas ou permissões mudam durante uma decisão THEN o runtime SHALL rejeitar decisão stale antes da execução e usar retry limitado/fallback. (CRP-14)
4. The runtime SHALL rejeitar IDs, argumentos e planos que não correspondem aos candidatos autorizados, incluindo todos os agentes selecionados. (CRP-15)
5. WHEN decisões de memory, knowledge, subagents ou workflow são preparadas THEN o runtime SHALL manter os domínios genéricos e seus limites; geração de missão/conteúdo aberto permanece com S2. (CRP-16)

### P4: Configuração e evidência

**User Story:** Como operador, configuro e transporto strategies sem perder compatibilidade.

**Acceptance Criteria**:
1. WHEN Agent é salvo, copiado, exportado ou importado THEN o runtime SHALL preservar `executionStrategy` e interpretar campo ausente sem ativar Jev. (CRP-17)
2. WHEN a UI edita um Agent THEN a UI SHALL oferecer as quatro strategies e informar que S1 First precisa de backend com authority. (CRP-18)
3. WHEN S1 First é solicitado no transporte ACP ou Copilot THEN o runtime SHALL usar S2 First efetivo, informar o motivo e preservar a execução ACP existente. (CRP-19)
4. The verification SHALL executar formatter/lint/typecheck/testes relevantes sem tokens externos nem benchmark. (CRP-20)

### P5: Seleção de conjuntos fechados

**User Story:** Como operador, seleciono quantidade e destino entre recursos conhecidos.

**Acceptance Criteria**:
1. WHEN o runtime fornece agentes e limite de concorrência THEN System 1 SHALL escolher uma quantidade limitada e os IDs autorizados correspondentes, sem duplicatas. (CRP-21)
2. WHEN knowledge fornece múltiplos chunks THEN System 1 SHALL selecionar um subconjunto, incluindo zero chunks, sem IDs externos. (CRP-22)

## Edge Cases

- IF não há tools executáveis THEN o runtime SHALL oferecer escalada/conclusão permitida nas strategies generativas ou `UNSUPPORTED`/conclusão permitida em System 1 Only, sem inventar capabilities.
- IF DONE é selecionado antes de resultado atual THEN o runtime SHALL escalar nas strategies generativas ou encerrar unsupported em System 1 Only.
- IF um argumento fechado representa boolean/number/null THEN o runtime SHALL preservar o tipo JSON real.
- IF o caller restringe tools ou força uma tool THEN o runtime SHALL respeitar essas constraints.
- IF o provider falha após uma tool THEN o modelo fallback SHALL receber o resultado já executado sem reiniciar o estado do turno.
- IF send_task conclui handoff THEN o runtime SHALL preservar a parada determinística existente.
- IF S2 produz plano e S1 seleciona tool com argumentos abertos THEN o runtime SHALL permitir uma continuação S2; se o provider novamente responder só em prosa, preservar texto e limitar a duas chamadas generativas nessa etapa.
- IF S1 falha após resposta textual final de S2 THEN o runtime SHALL preservar essa resposta sem repetir a geração.

## Implicit requirements

Validação/bounds: candidatos fechados, schema de tool e limite de etapas existente. Falhas externas: timeout e fallback locais. Idempotência: não repetir ações quando muda o controlador; migração idempotente. Auth: executor/permissions existentes e revalidação. Concorrência: snapshot novo e detecção de drift. Lifecycle: config nullable persistida, sem retenção nova. Observabilidade: eventos de decisão existentes e estratégia efetiva. State transitions: S1→S2→S1; handoff e cancelamento terminais. Payments/rate limits N/A porque nenhum fluxo de pagamento ou quota é alterado.

## Requirement Traceability

| Requirement ID | Story | Status |
| --- | --- | --- |
| CRP-01 | P1 | Verified PASS — validation.md |
| CRP-02 | P1 | Verified PASS — validation.md |
| CRP-03 | P1 | Verified PASS — validation.md |
| CRP-04 | P1 | Verified PASS — validation.md |
| CRP-05 | P2 | Verified PASS — validation.md |
| CRP-06 | P2 | Verified PASS — validation.md |
| CRP-07 | P2 | Verified PASS — validation.md |
| CRP-08 | P2 | Verified PASS — validation.md |
| CRP-09 | P2 | Verified PASS — validation.md |
| CRP-10 | P2 | Verified PASS — validation.md |
| CRP-11 | P2 | Verified PASS — validation.md |
| CRP-12 | P3 | Verified PASS — validation.md |
| CRP-13 | P3 | Verified PASS — validation.md |
| CRP-14 | P3 | Verified PASS — validation.md |
| CRP-15 | P3 | Verified PASS — validation.md |
| CRP-16 | P3 | Verified PASS — validation.md |
| CRP-17 | P4 | Verified PASS — validation.md |
| CRP-18 | P4 | Verified PASS — validation.md |
| CRP-19 | P4 | Verified PASS — validation.md |
| CRP-20 | P4 | Verified PASS — validation.md |
| CRP-21 | P5 | Verified PASS — validation.md |
| CRP-22 | P5 | Verified PASS — validation.md |
| CRP-23 | P6 | Verified PASS — validation.md |
| CRP-24 | P6 | Verified PASS — validation.md |
| CRP-25 | P6 | Verified PASS — validation.md |
| CRP-26 | P6 | Verified PASS — validation.md |
| CRP-27 | P6 | Verified PASS — validation.md |
| CRP-28 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-29 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-30 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-31 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-32 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-33 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-34 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-35 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-36 | P7 | Verified PASS — System 1 Only section in validation.md |
| CRP-37 | P7 | Verified PASS — System 1 Only section in validation.md |

## Success Criteria

- [x] Gates TCL de spec/tasks/state passam.
- [x] Testes demonstram S1→tool→S1 e S1→S2→S1, falhas, stale, cancelamento e compatibilidade.
- [x] Configuração e portability verificadas.
- [x] Verifier independente registra evidência e sensor em `validation.md`.
- [x] Pendências Jev real explicitadas; benchmarks excluídos das rodadas oficiais.

## Configuration

No editor de Agent, escolher **Execution Strategy**. `system_2_only` usa somente o modelo generativo. `system_1_first` requer `decisionModelId` configurado e `decisionMode: authority`; `system_2_first` mantém o modelo no controle e usa o backend como coprocessador. O modelo generativo e seus fallbacks permanecem configurados normalmente. Campo ausente/null resolve o comportamento anterior. Shadow conserva S2 no controle.

`system_1_only` requer backend System 1 e authority, controla todas as etapas e nunca usa fallback generativo. Configuração ausente/inválida nesse modo encerra explicitamente; shadow não o converte em S2. A UI oferece a quarta opção e explica esse limite.

```json
{
  "executionStrategy": "system_1_first",
  "decisionModelId": "id-do-backend-configurado",
  "decisionMode": "authority"
}
```

## Deferred validation

Open: smoke test de integração com Jev real (credentials, latência, confidence/calibration e cancelamento HTTP real). Benchmark/custo permanecem explicitamente adiados. ACP/Copilot usam S2 First efetivo enquanto seus transportes não expõem controle por etapa.

## Original pivot verification

Historical evidence in `validation.pivot.md`: 446 offline tests in 39 suites, typecheck and focused lint passed. Independent verification covered all 22 ACs, reran 154 tests and killed 3/3 behavioral mutants in an isolated worktree. At that checkpoint, global lint remained at 46 pre-existing errors; the formatter exception and baseline evidence are in `validation.pivot.md`. No external token, live Jev call or benchmark was used.

## Follow-up: global checks and realistic offline validation

Requested 2026-09-19. The user now authorizes correction of all pending repository checks/tests, realistic unit/integration/e2e/smoke coverage with a local Jev stub, and delegated Cursor/Kiro review of flows/screens/layouts. This supersedes the earlier exception that left global lint debt untouched. Existing unrelated implementation changes must be preserved. No benchmark or live Jev token is required.

### P6: Global hardening

**User Story:** Como operador, preciso de evidência integrada e visual para confiar nas estratégias e nos fluxos existentes.

**Acceptance Criteria**:
1. WHEN the global quality gate runs THEN runtime policy, generation, formatter/lint, typecheck and repository architecture checks SHALL complete without unresolved failures. (CRP-23)
2. WHEN the real Jev adapter talks to a local HTTP stub THEN it SHALL exercise the actual request/response protocol, typed selections, conditional fan-out, failure, timeout and cancellation without external credentials. (CRP-24)
3. WHEN unit, integration, e2e and smoke suites exercise the three strategies THEN persisted config and real runtime effects SHALL match the selected strategy with a local generative backend and Jev stub; test bootstrap and teardown SHALL preserve operational data and credentials outside their isolated temporary directories. (CRP-25)
4. WHEN delegated reviewers use Cursor and Kiro THEN they SHALL validate declared product-flow coverage, including screens/layouts, and preserve reproducible evidence; unavailable flows SHALL be explicit. (CRP-26)
5. WHEN a regression is found THEN the work SHALL record reproduction, impact, fix/status and verification in `regressions.md`, and fix authorized regressions before the final global check. (CRP-27)

Decided and verified: the 46 lint errors and all 20 confirmed regressions in `regressions.md` are corrected. Existing offline infrastructure was extended with real local HTTP/SSE protocols, persisted effects and isolated test environments. Installed Cursor/Kiro sessions reviewed actual flows, evidence and screenshots. Open: real Jev compatibility/calibration/latency and platform/external flows explicitly listed in `global-checks.md`; none blocks the local implementation. Rejected: weakening/skipping tests to obtain green checks, dependence on live Jev tokens, and benchmark work.

Verifier follow-up decided: CRP-05 requires assertions of the literal user goal observed in System 1 requests, including later steps; equality to another builder result alone is insufficient. CRP-25 isolation includes the History capture bridge initialized by the Nest test application. A temporary sentinel must survive bootstrap and teardown, and child test environments must not alter the parent's data directory. Browser harnesses must also isolate Vite caches so concurrent local test applications do not invalidate each other's optimized dependencies.

## Final hardening verification

`bun run check`, generation checks and builds pass. The final complete non-benchmark Bun run passes **5,965 tests in 1,119/1,119 batches**, with five existing macOS-inapplicable platform tests skipped. Chromium passes **222/222**, including Code while ACP UI passes **2/2** concurrently; focused final-source Firefox passes **10/10**, supplementing the earlier **222/222** Firefox suite. Desktop runtime smoke, 30 native Rust tests and same-Agent three-strategy smoke pass.

The fresh independent verifier covers **27 ACs and eight edge cases**, executes **259 tests / 841 assertions**, and kills **8/8 behavioral mutants** after closing the initial goal-assertion gap. `validation.md` is the final acceptance record. Analyzer advisories remain explicit without reduced score floors; `global-checks.md` records their counts, reproducible commands and external limits. Test-only servers/databases were stopped, and the legitimate development bridge remained unchanged through the final global and concurrent browser runs.

## System 1 Only extension

### P7: Closed-world execution

**User Story:** Como operador, executo um Agent somente com decisões fechadas derivadas pelo runtime, sem qualquer chamada System 2.

**Acceptance Criteria**:
1. WHEN `executionStrategy=system_1_only` é salvo, copiado, importado ou editado THEN o runtime SHALL preservar a quarta strategy e a UI SHALL explicar a ausência de fallback generativo. (CRP-28)
2. WHILE System 1 Only está ativo, o runtime SHALL usar o mesmo SDK loop/executor e repetir estado → candidatos → decisão → ação → novo estado sem invocar modelo generativo. (CRP-29)
3. WHILE System 1 Only está ativo, o runtime SHALL impedir System 2 direto e indireto em providers, ACP/Copilot, compactação, status/resumos auxiliares e despachos derivados da execução. (CRP-30)
4. IF uma ação exige argumento obrigatório aberto, conteúdo/planejamento gerado ou executor não suportado THEN o runtime SHALL encerrar com `SYSTEM_1_ONLY_UNSUPPORTED` e motivo, sem executar essa ação nem apagar resultados anteriores. (CRP-31)
5. IF backend, authority, decisão válida/confiante ou capacidade atual não estão disponíveis THEN System 1 Only SHALL encerrar explicitamente sem fallback S2 nem efeito inválido. (CRP-32)
6. WHEN System 1 Only prepara uma execução sem modelo generativo configurado THEN o runtime SHALL derivar estado e candidatos das capabilities, schemas, constraints, objetivo e resultados existentes sem resolver um provider S2. (CRP-33)
7. WHEN argumentos obrigatórios são enums, consts, booleanos, null ou inteiros enumeráveis limitados THEN System 1 Only SHALL preservar tipos e executar somente valores validados; argumentos opcionais abertos SHALL permanecer omitidos. (CRP-34)
8. WHILE System 1 Only está ativo, o Candidate Builder SHALL oferecer conclusão permitida ou `UNSUPPORTED` e nunca oferecer `SYSTEM_2`; fan-out e validação de branches SHALL continuar genéricos. (CRP-35)
9. WHEN memory/knowledge ou ações de delegação/workflow podem ser representadas por candidatos autorizados e handlers sem geração THEN o runtime SHALL reutilizar a seleção e execução existentes; planos sem executor fechado SHALL produzir unsupported, nunca orientação para S2. (CRP-36)
10. WHEN as quatro strategies são verificadas THEN testes offline SHALL provar efeitos persistidos, ausência de chamadas S2 no modo fechado, cancelamento/stale/permissions e compatibilidade das três strategies anteriores. (CRP-37)

**Additional edge cases:** DONE antes de resultado continua proibido; ausência de tools oferece unsupported; rejeitar argumento forjado, schema que muda durante inferência e decisão inválida mesmo após resultado útil; manter aprovação de tools e limite de etapas do SDK; uma execução S1 Only não pode contaminar a política de outra execução concorrente. Recuperação após falha permanece seleção fechada ou encerramento explícito, nunca fallback implícito.

**Scope:** Reutilizar `DecisionModelContract`, Candidate Builder, coordinator, validação e speculative fan-out. Jev não recebe semântica especial. Retrieval determinístico e embeddings de busca não são geração aberta. Executors atuais de subagent/advisor que sempre geram conteúdo não se tornam fechados apenas porque seus argumentos são conhecidos. Ampliar candidatos de arquivos/recursos, delegação fechada e propagação durável por filas são melhorias futuras quando não houver contrato existente seguro; não simular tais capacidades nesta entrega.


**Final verification (System 1 Only):** Independent verifier: 664 tests / 18,645 assertions in 61 explicit suites; 7/7 behavioral mutants killed after one assertion-strengthening iteration. Four-strategy same-Agent smoke and 18 persisted E2E pass; Firefox 12/12 covers save/reload and 390/820/1440px. Formatter, lint, typecheck, generation check and complete repository check pass for the isolated extension snapshot. Live shared-tree `check` remains affected by a different in-progress CognitivePolicy test importing its not-yet-created catalog; that work is not included in this PASS. Scope, original red results and benchmark-fixture incidental invocation are retained in `validation.md` and `regressions.md`.

**Configuration:** Select **System 1 Only** in Agent configuration, or set `executionStrategy: "system_1_only"`, `decisionMode: "authority"` and an existing `decisionModelId`. A generative `modelId` is optional and ignored for execution in this strategy. Missing authority/backend remains an explicit unsupported failure, never an implicit strategy change.

**Delivered capabilities:** Authorized registered tools with validated enum/const/boolean/null/bounded-integer arguments; optional open arguments omitted; deterministic memory/knowledge retrieval; enabled knowledge gating selects exactly its subset (including zero); actual SDK approvals, tool effects/history, bounded iteration and generic decision fan-out. Literal objective and current results reach System 1 directly from runtime data. Unsupported first decisions persist a failed response with code/reason; prior effects survive later failure. Knowledge cancellation preserves the original caller reason through the decision backend.

**Open improvements / future validation:** Enumerate more known resource IDs, paths and reusable content values; recognize further finite JSON Schema union forms; add actual closed executors for memory plans, subagents and workflow routing; propagate restrictions durably before allowing opaque tools/queues. Existing MCP/custom/process and generative delegation are intentionally unavailable in this mode. Open text/code/planning and required non-enumerable arguments stop with `SYSTEM_1_ONLY_UNSUPPORTED`. Real Jev compatibility, confidence quality and fan-out under real service conditions remain unvalidated; no external token was needed for the delivered tests.

## Configurable Cognitive Policy evolution (active scope, 2026-09-19)

**Status:** Implementing. This section supersedes conflicting scope restrictions in the historical pivot and System 1 Only sections above. Historical PASS reports do not validate this evolution. Existing CRP requirements remain compatibility regression criteria. User explicitly authorized full local implementation, refactors and real validation without intermediate approval. No external communication or publication is authorized.

### Problem Statement

A single strategy and decision backend cannot express how each Agent selects memory, context, tools or children. Some current decisions are merely instructions to a generative model and some fallbacks silently retain unselected context. Users need executable per-operation policy, capability validation and evidence of the actual engine and reason.

### Goals

- [ ] Preserve old Agent semantics when cognitivePolicy is absent.
- [ ] Expand four strategies into editable policy presets using existing model, ACP and decision model references.
- [ ] Enforce per-operation routing and explicit fallback without a second tool loop.
- [ ] Persist, edit and inspect policy and actual execution through the Client.
- [ ] Prove memory, Knowledge, tools, delegation and Agencies end to end with isolated data and available real engines.

### Out of Scope

| Feature | Reason |
| --- | --- |
| New provider credentials store or replacement tool executor | Existing infrastructure remains authoritative |
| Universal control of private ACP reasoning steps | Transport does not expose these capabilities; reject incompatible explicit policies |
| Engine quality/cost benchmark | Behavior and regression validation is the requested outcome |
| Paid external API dependency | Use configured local engines or existing authenticated ACPs |
| Remote publication | No remote action requested |

### Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Existing Agents | Null policy resolves the unchanged legacy fields at execution, with an inspectable compatibility source | No destructive rewrite or silent semantic migration | Decided |
| Existing provider inventory | Engine refs reuse decision/model/acp IDs, no copied credentials | Avoid duplicate provider configuration | Decided |
| Progressive customization | Preset expands to explicit routes and tuning; editing any route marks Custom | Preset is a starting configuration, not an Agent type | Decided |
| Missing explicit route | A required dedicated operation returns COGNITIVE_OPERATION_UNSUPPORTED; optional context uses its declared selectionFallback, and absent memory_write retains the configured loop/tool argument flow | Explicit absence semantics are documented per operation; no implicit model substitution | Decided |
| Fallback | Ordered engines plus named failure triggers; empty fallback stops or explicitly skips optional context | Make engine changes predictable and auditable | Decided |
| Child policy | Named children use their own saved policy; dynamic children receive a documented snapshot of parent policy | No silent parent/child substitution | Decided |
| Closed loop | Same SDK loop with synthetic closed calls; no generative provider resolution when generation disabled | Preserve runtime authority and closed execution | Decided |
| Memory writes | Existing validated memory tools and curation lifecycle remain the persistence authority; policy controls availability and extraction engine | Avoid two competing memory stores | Decided |
| ACP capabilities | External-loop generation only unless a concrete adapter proves additional operation support | Do not advertise decision/step control that cannot execute | Decided |
| Real provider availability | Discover and execute configured local/authenticated transports, record unavailable engine reasons | Saved model names alone are not proof of a running model | Decided |
| Concurrent work | Preserve in-progress System 1 Only work; add policy foundations independently before integrating shared files | Avoid overwriting the active implementation | Decided |

**Open questions:** no unresolved product-model decision. Independent review identified closure fixes and proof gaps T32–T39; final clean suite and independent verification remain pending. Engine/environment limits are recorded in the execution reports.

### P8: Explicit policy and capability composition

**User Story:** As an Agent owner I choose and inspect which mechanism performs each cognitive operation.

**Acceptance Criteria**:
1. WHEN an Agent has no cognitivePolicy THEN the runtime SHALL preserve its existing strategy, decision mode, execution sequence and configured fallback semantics. (CRU-01)
2. WHEN any of the four presets is selected THEN the editor SHALL expand it into an editable policy without changing Agent identity. (CRU-02)
3. WHEN a route is customized THEN the runtime SHALL execute the configured engine order independently of preset identity. (CRU-03)
4. The engine catalog SHALL derive supported capabilities from the implemented adapter/model protocols and declared model capabilities; a vendor name alone SHALL NOT imply cognitive capability. (CRU-04)
5. IF an explicit route references a missing, denied or incompatible engine THEN validation SHALL identify its operation and engine before an invalid effect occurs. (CRU-05)
6. IF an operation is unsupported and no configured fallback can perform it THEN the runtime SHALL emit COGNITIVE_OPERATION_UNSUPPORTED with operation and reason without invoking an unconfigured engine. (CRU-06)
7. WHEN a route fails THEN the runtime SHALL attempt its next configured engine only for an allowed fallback trigger and record source, destination and reason. (CRU-07)
8. WHEN an Agent is saved, reloaded, cloned, snapshotted or portably exported/imported THEN the system SHALL preserve policy version, routes and distinct engine references without credentials. (CRU-08)

### P9: Runtime authority and actual cognitive operations

**User Story:** As an operator I rely on the runtime to apply selections safely and to explain limitations.

**Acceptance Criteria**:
1. WHILE a closed controller is active the runtime SHALL execute valid closed tools through the existing executor and reject open generation when no generation route exists. (CRU-09)
2. WHEN mixed tool arguments require generation THEN the runtime SHALL preserve selected closed values, including bounded integers, and validate the completed schema before execution. (CRU-10)
3. WHEN permission, schema or candidate state changes during inference THEN the runtime SHALL reject stale effects and apply only bounded policy retry/fallback. (CRU-11)
4. WHEN a decision engine is invoked THEN it SHALL receive the operation goal, relevant candidates, constraints and provenance without unrelated full conversation content. (CRU-12)
5. IF the run is cancelled or its route deadline expires THEN the runtime SHALL stop pending inference and prevent subsequent side effects; cancellation SHALL never trigger fallback. (CRU-13)
6. WHEN reasoning, generation or coding uses a distinct configured engine THEN execution SHALL use that engine and persist the operation and engine identity. (CRU-14)
7. WHEN a backend lacks speculative fan-out THEN the runtime SHALL produce equivalent validated selected branches using sequential decisions. (CRU-15)

### P10: Effective memory and Knowledge lifecycle

**User Story:** As an Agent owner I control which persisted information influences execution and how new memory is retained.

**Acceptance Criteria**:
1. WHEN memory retrieval is disabled by policy THEN automatic context building SHALL inject no memory and record the skip. (CRU-16)
2. WHEN policy restricts memory scopes and selects/ranks candidates THEN the context sent to the configured engine SHALL contain only selected authorized memories within the existing context budget. (CRU-17)
3. WHEN memory creation, update or merge completes THEN a later independent Agent execution SHALL retrieve and use the persisted value through the existing memory backend. (CRU-18)
4. WHEN Knowledge candidates are selected THEN generated context SHALL contain only selected chunks with their existing citations and provenance. (CRU-19)
5. WHEN Knowledge selection has no engine or fails THEN the runtime SHALL apply the explicit retrieval-order, skip or error policy and record that outcome, without silently retaining all chunks. (CRU-20)
6. WHEN an Agent solves a task requiring bound Knowledge THEN an end-to-end execution SHALL demonstrate a correct answer grounded in the selected document and exclusion of irrelevant candidates. (CRU-21)

### P11: Delegation, workflows and product transparency

**User Story:** As an operator I compose Agents and inspect the cognitive choices that led to the result.

**Acceptance Criteria**:
1. WHEN a saved child Agent is delegated work THEN it SHALL execute its own cognitive policy and return its result to the parent without silently inheriting the parent's engine. (CRU-22)
2. WHEN multiple authorized children are selected THEN the runtime SHALL enforce count, uniqueness, concurrency and sequence constraints; open missions SHALL require an explicitly configured generation operation. (CRU-23)
3. WHEN an Agency executes steps, loopbacks or recovery THEN it SHALL preserve valid transitions and each step Agent's policy through completion. (CRU-24)
4. WHEN the Client edits policy THEN it SHALL show presets, engine capability compatibility, per-operation routes, thresholds and fallback behavior and save them through the Agent API. (CRU-25)
5. WHEN execution invokes, skips, falls back or rejects a cognitive operation THEN persisted telemetry and the Client SHALL expose operation, engine, reason and policy source without secrets. (CRU-26)
6. WHEN a policy forbids an engine THEN direct and indirect execution paths SHALL reject that engine, including auxiliary generation and child dispatch subject to the explicit child policy. (CRU-27)
7. WHEN final validation runs THEN relevant formatter, lint, typecheck, unit/integration/Client/server/e2e, migration, generation and build checks SHALL pass, with genuine environmental limitations recorded separately from passing evidence. (CRU-28)
8. WHEN real end-to-end scenarios are reported THEN the report SHALL distinguish actual engines from stubs and include legacy, four presets, custom policy, multiple engines, memory, Knowledge, tools, children, Agencies and failure controls. (CRU-29)

### Edge Cases

- With memory.writeMode=tools, absent memory_write preserves the normal controller/tool argument flow; an explicitly empty route rejects open argument authoring, while fully closed arguments need no dedicated writer. Disabling managed writes requires writeMode=disabled. The Client must explain these distinct states and allow restoration of an absent route after customization.
- Existing manual compaction focus is optional, trimmed and capped at 500 characters; automatic compaction does not inherit it. Explicit cognitive policies retain deterministic compaction and do not authorize a global model merely by submitting a focus instruction.

- IF a partial patch sets cognitivePolicy to null THEN the runtime SHALL restore legacy interpretation without rewriting the preserved legacy fields.
- IF a denied engine also appears in a fallback list THEN validation SHALL reject the policy.
- IF a generative model cannot guarantee confidence THEN its catalog SHALL not advertise calibrated confidence or silently fabricate it.
- IF two engine references use the same adapter with different configuration THEN serialization SHALL preserve their separate identities.
- IF an explicit policy requests closed control from an ACP external loop THEN the runtime SHALL reject the unsupported combination rather than downgrade it silently.
- IF any configured ACP can control a generative loop THEN configured operations other than loop, memory_selection, knowledge_selection and context_selection SHALL be rejected before external dispatch; disabled memory writes SHALL be excluded from Lilka-managed bridge grants and rechecked before effects.
- WHEN a closed child completes without authored text THEN the parent SHALL receive the child’s correlated tool output values and retain them in the next decision state without a generative request; failure or cancellation SHALL not fabricate successful output.
- WHEN a configured memory writer returns invalid JSON or schema THEN it SHALL fail the current attempt as invalid_decision before completion and follow only its configured fallback, without replaying any persistence effect.
- IF an earlier tool already completed before engine failure THEN recovery SHALL preserve its result and not replay its effect.
- WHEN a nested Agency visit is interrupted THEN recovery SHALL locate its containing root continuation and retain completed root/child effects instead of restarting the entry step.
- WHEN AGENT, COMMAND or Agency tasks recover from interrupted running visits THEN the runtime SHALL preserve the checkpoint inputs and completed records, remove obsolete running visits before persisting resumed progress, and leave no running record after terminal completion.
- WHEN a policy explicitly selects zero memory or Knowledge candidates THEN the runtime SHALL honor the empty selection.

### Implicit requirements

All dimensions apply except payments and new rate limits, which are N/A because no billing/quota changes are introduced. Input bounds: strict versioned schema, unique engine lists, bounded deadlines/retries/counts. Partial failure: atomic policy persistence and explicit terminal errors. Retry: only configured triggers, no cancelled replay. Authorization: current runtime checks remain final. Concurrency: immutable policy snapshot per execution and fresh runtime candidates. Lifecycle: nullable additive migration, existing memory persistence. Observability: durable operation events and configuration source. External failure: real transport deadlines and explicit fallback. Transitions: existing task/Agency state machines remain sovereign.

### Requirement Traceability

| Requirement ID | Story | Status |
| --- | --- | --- |
| CRU-01 | P8 | Implemented; independent verification pending |
| CRU-02 | P8 | Implemented; independent verification pending |
| CRU-03 | P8 | Implemented; independent verification pending |
| CRU-04 | P8 | Implemented; independent verification pending |
| CRU-05 | P8 | Implemented; independent verification pending |
| CRU-06 | P8 | Implemented; independent verification pending |
| CRU-07 | P8 | Implemented; independent verification pending |
| CRU-08 | P8 | Implemented; independent verification pending |
| CRU-09 | P9 | Implemented; independent verification pending |
| CRU-10 | P9 | Implemented; independent verification pending |
| CRU-11 | P9 | Implemented; independent verification pending |
| CRU-12 | P9 | Implemented; independent verification pending |
| CRU-13 | P9 | Implemented; independent verification pending |
| CRU-14 | P9 | Implemented; independent verification pending |
| CRU-15 | P9 | Implemented; independent verification pending |
| CRU-16 | P10 | Implemented; independent verification pending |
| CRU-17 | P10 | Implemented; independent verification pending |
| CRU-18 | P10 | Implemented; independent verification pending |
| CRU-19 | P10 | Implemented; independent verification pending |
| CRU-20 | P10 | Implemented; independent verification pending |
| CRU-21 | P10 | Implemented; independent verification pending |
| CRU-22 | P11 | Implemented; independent verification pending |
| CRU-23 | P11 | Implemented; independent verification pending |
| CRU-24 | P11 | Implemented; independent verification pending |
| CRU-25 | P11 | Implemented; independent verification pending |
| CRU-26 | P11 | Implemented; independent verification pending |
| CRU-27 | P11 | Implemented; independent verification pending |
| CRU-28 | P11 | Implemented; independent verification pending |
| CRU-29 | P11 | Implemented; independent verification pending |

### Success Criteria

- [ ] Every active CRU acceptance criterion has spec-derived assertions and concrete execution evidence.
- [ ] Independent verifier records PASS with file:line evidence and a discrimination sensor.
- [ ] Real-engine and deterministic protocol validation are separately reported.
- [ ] No active requirement is marked complete using the previous pivot's historical PASS.

Active CRU-06/07 precision: route engines are same-operation failover; cross-operation fallback requires explicit `escalateTo` and a configured nonempty destination route. Cancellation never escalates. A mandatory closed loop or tool choice cannot silently skip to generation. Missing or self-referential escalation targets are invalid policy.
