# Redesign de UI com React Bits — Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `.specs/features/ui-redesign-reactbits/design.md`
**Status**: Approved

**Blast radius note**: working tree tem ~274 arquivos não commitados de `cognitive-runtime`. Autorizado (opção D) `git add` estritamente seletivo por task; nunca `git add .`; `components.json` preserva a modificação existente. Só commits locais em `dev`; sem push/deploy.

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: none dedicated to client testing; inferred from existing samples (`test/unit/client/lilka/**/*.dom.test.tsx`, `ThemeContext.test.ts`) and `package.json` scripts. Strong defaults applied where a layer has no sample.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Hook / lógica pura (ex.: `useReducedMotion`) | unit | Todos os ramos; 1:1 aos ACs relevantes (reduced-motion on/off, mudança de media query) | `test/unit/client/lilka/**/*.test.ts(x)` | `bun test <path>` |
| Componente/primitiva com DOM (motion primitives, componente reskin) | unit (DOM, happy-dom) | Render sem erro + comportamento-chave: com reduced-motion off aplica classe/estado animado; com on desativa; preserva aria/props | `test/unit/client/lilka/**/*.dom.test.tsx` | `bun test <path>` |
| Componente reskin em lilka/web-harness (substituição) | unit (DOM) | Smoke: monta com props existentes, dispara callback principal, mantém aria e estados (loading/vazio/erro quando aplicável); reduced-motion desativa animação | `test/unit/client/lilka/**/*.dom.test.tsx` | `bun test <path>` |
| Redesign de tela/seção do website | unit (DOM) | Smoke: monta, headings/landmarks/alt presentes, reduced-motion mostra estático | `test/unit/client/website/**/*.dom.test.tsx` | `bun test <path>` |
| Config (shadcn registry, tailwind keyframes, deps) | none | Build gate apenas | - | build gate |

**Provenance:** amostras usadas — `test/unit/client/lilka/features/task-workflow/activity-metrics.dom.test.tsx` (happy-dom + createRoot + act), `test/unit/client/lilka/contexts/ThemeContext.test.ts` (bun:test puro). Runner: `bun:test`.

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | Após tasks com testes unit/DOM | `bun test <caminho-do-teste>` |
| Full | Igual ao Quick nesta feature (sem e2e novo por task) | `bun test <caminhos-dos-testes-afetados>` |
| Build | Após conclusão de fase ou tasks de config | `bun run typecheck && bun run lint && bun run build` |

---

## Execution Plan

Fases ordenadas e sequenciais. As setas abaixo refletem as dependências reais **intra-fase**; dependências entre fases (backward) são garantidas pela ordem das fases e não aparecem como setas.

### Phase 1: Foundation (motion layer + integração + piloto)

```
T1 → T2 → T3
T1 → T4
T2 → T5
T4 → T5 → T6 → T7
```

### Phase 2: lilka atoms & molecules (substituição interna)

```
T8 → T9
T8 → T10 → T12
T8 → T11
T10 → T13
```

### Phase 3: lilka features de alto uso + web-harness

```
T15 → T17
T16 → T17 → T18
```

(T14, T15, T16 dependem de tasks da Fase 2 — backward cross-phase, sem seta intra-fase.)

### Phase 4: website (redesign estrutural)

```
T19 → T20 → T21 → T22
```

(T19 depende de T3 — backward cross-phase, sem seta intra-fase.)

---

## Task Breakdown

### Phase 1 — Foundation

### T1: Registrar decisão de projeto AD-020

**What**: Adicionar `AD-020` em `.specs/STATE.md` `## Decisions` fixando a convenção de motion/React Bits.
**Where**: `.specs/STATE.md`
**Depends on**: None
**Reuses**: Formato AD-NNN existente
**Requirement**: RBUI-01

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [x] AD-020 descreve: React Bits via CLI shadcn (variante TS-TW), reestilizado para tokens, envolto por motion primitives que centralizam `prefers-reduced-motion`; sem cores hard-coded; sem 3D pesado em lilka/web-harness.
- [x] Não sobrescreve outras seções do STATE.

**Tests**: none
**Gate**: build (`bun run typecheck && bun run lint`)
**Commit**: `docs(specs): registra AD-020 (motion/React Bits)`

---

### T2: Hook central `useReducedMotion`

**What**: Criar hook único de `prefers-reduced-motion` reutilizável pelos 3 apps.
**Where**: `src/client/lilka/hooks/useReducedMotion.ts`
**Depends on**: T1
**Reuses**: lógica de `usePrefersReducedMotion` em `src/client/website/LandingPage.tsx`
**Requirement**: RBUI-04

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Retorna boolean reativo a `matchMedia('(prefers-reduced-motion: reduce)')`.
- [ ] SSR/ambiente sem `matchMedia` não quebra (default false).
- [ ] Exportado em `hooks/index.ts`.
- [ ] Gate: `bun test test/unit/client/lilka/hooks/use-reduced-motion.dom.test.tsx`
- [ ] Test count: ≥3 (on, off, mudança de media query).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): hook central useReducedMotion`

---

### T3: Consolidar website no hook central

**What**: Substituir `usePrefersReducedMotion` local do website pela importação do hook central via `@`.
**Where**: `src/client/website/LandingPage.tsx` (modify)
**Depends on**: T2
**Reuses**: `@/client/lilka/hooks/useReducedMotion`
**Requirement**: RBUI-04

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] `LandingPage` usa o hook central; comportamento do `Tour` (poster em reduced-motion) inalterado.
- [ ] Sem duplicação da função local.
- [ ] Gate: `bun test test/unit/client/website/reduced-motion-consolidation.dom.test.tsx`
- [ ] Test count: ≥1 (Tour mostra poster quando reduced-motion on).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `refactor(website): usa hook central de reduced-motion`

---

### T4: Motion tokens

**What**: Definir tokens de duração/easing de motion derivados das CSS vars existentes.
**Where**: `src/client/lilka/components/motion/motion-tokens.ts`
**Depends on**: T1
**Reuses**: `--ease-*` e `transitionDuration` do `tailwind.config.ts`/`globals.css`
**Requirement**: RBUI-02

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Exporta durations/easings mapeados aos tokens (sem valores mágicos fora dos tokens).
- [ ] Gate: `bun test test/unit/client/lilka/components/motion/motion-tokens.test.ts`
- [ ] Test count: ≥1 (valores conferem com contrato de tokens).

**Tests**: unit
**Gate**: quick
**Commit**: `feat(client): motion tokens derivados dos design tokens`

---

### T5: Primitiva `Reveal`

**What**: Wrapper de entrada/hover que respeita reduced-motion.
**Where**: `src/client/lilka/components/motion/Reveal.tsx`
**Depends on**: T2, T4
**Reuses**: `useReducedMotion`, `motion-tokens`, `cn()`
**Requirement**: RBUI-03

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Com reduced-motion off, aplica animação (via CSS; `motion` só se necessário, versão fixada — RBUI-06).
- [ ] Com reduced-motion on, renderiza estático sem animação, conteúdo intacto.
- [ ] Preserva children/props e não rouba foco nem causa layout shift.
- [ ] Gate: `bun test test/unit/client/lilka/components/motion/reveal.dom.test.tsx`
- [ ] Test count: ≥3 (anima off, estático on, children preservados).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): primitiva Reveal com reduced-motion`

---

### T6: Primitiva `Stagger` + barrel `motion/index.ts`

**What**: Wrapper de stagger para listas + índice de exports do módulo motion (barrel `index.ts` no mesmo diretório).
**Where**: `src/client/lilka/components/motion/Stagger.tsx`
**Depends on**: T5
**Reuses**: `Reveal`, `useReducedMotion`, `motion-tokens`
**Requirement**: RBUI-03

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Stagger aplica atraso incremental off; sem atraso/animação on.
- [ ] `index.ts` exporta `Reveal`, `Stagger`, tokens.
- [ ] Gate: `bun test test/unit/client/lilka/components/motion/stagger.dom.test.tsx`
- [ ] Test count: ≥2 (stagger off, desativado on).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): primitiva Stagger + barrel motion`

---

### T7: Integração React Bits + tela piloto

**What**: Registrar o fluxo de instalação React Bits (variante TS-TW; ajustar `components.json`/deps se necessário) e aplicar num alvo piloto de baixo risco, reestilizado aos tokens e envolto em `Reveal`.
**Where**: `src/client/lilka/components/ui/empty-state.tsx`
**Depends on**: T6
**Reuses**: motion primitives, tokens, `cn()`; CLI `npx shadcn@latest add @react-bits/<Name>-TS-TW` (fallback do MCP)
**Requirement**: RBUI-01, RBUI-02, RBUI-05, RBUI-06

**Tools**: MCP: NONE (React Bits MCP indisponível → CLI shadcn) · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Componente React Bits instalado no repo, reestilizado para tokens (sem cores fixas), animação via `Reveal`.
- [ ] `EmptyState` mantém API pública (props/aria) e reduced-motion desativa a animação.
- [ ] Deps novas (se houver) instaladas com versão fixada e registradas.
- [ ] Gate: `bun test test/unit/client/lilka/components/empty-state.dom.test.tsx` + `bun run typecheck && bun run lint && bun run build`
- [ ] Test count: ≥2 (render + reduced-motion).

**Tests**: unit (DOM)
**Gate**: build
**Commit**: `feat(client): integra React Bits e tela piloto (empty-state)`

---

### Phase 2 — lilka atoms & molecules

### T8: Reskin átomo `Button`

**What**: Substituição interna do `Button` por micro-interação React Bits, preservando API.
**Where**: `src/client/lilka/components/atoms/Button/Button.tsx` (modify)
**Depends on**: T7
**Reuses**: motion primitives, tokens; variante React Bits de botão
**Requirement**: RBUI-07, RBUI-08, RBUI-09, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Props/variants/callbacks/aria/disabled preservados; classes resolvem tokens.
- [ ] reduced-motion desativa a micro-interação; foco visível e teclado mantidos.
- [ ] Gate: `bun test test/unit/client/lilka/components/atoms/button.dom.test.tsx`
- [ ] Test count: ≥3 (click dispara, disabled não dispara, reduced-motion).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): reskin Button com micro-interação`

---

### T9: Reskin átomos `Chip`, `Dot`, `Kbd`, `Tooltip`

**What**: Aplicar motion/reskin coeso ao conjunto de átomos restantes, preservando API.
**Where**: `src/client/lilka/components/atoms/` (Chip, Dot, Kbd, Tooltip)
**Depends on**: T8
**Reuses**: motion primitives, tokens
**Requirement**: RBUI-07, RBUI-08, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Cada átomo mantém API/aria; motion desativado em reduced-motion.
- [ ] Gate: `bun test test/unit/client/lilka/components/atoms/atoms-motion.dom.test.tsx`
- [ ] Test count: ≥4 (um por átomo, incluindo reduced-motion em ≥1).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): reskin átomos Chip/Dot/Kbd/Tooltip`

---

### T10: Reskin molécula `Card`

**What**: Micro-interação/hover no `Card` via `Reveal`, preservando API e slots.
**Where**: `src/client/lilka/components/molecules/Card/Card.tsx` (modify)
**Depends on**: T8
**Reuses**: `Reveal`, tokens
**Requirement**: RBUI-07, RBUI-08, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Slots/props preservados; hover/entrada animados off, estático on.
- [ ] Gate: `bun test test/unit/client/lilka/components/molecules/card.dom.test.tsx`
- [ ] Test count: ≥2 (render+slots, reduced-motion).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): reskin Card com Reveal`

---

### T11: Reskin `Toggle` e `Slider`

**What**: Substituir `Toggle` (e o `Slider` irmão, no diretório vizinho) por micro-interações React Bits, preservando estado controlado e aria.
**Where**: `src/client/lilka/components/molecules/Toggle/Toggle.tsx`
**Depends on**: T8
**Reuses**: motion primitives, tokens; micro-interações React Bits
**Requirement**: RBUI-07, RBUI-08, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Estado controlado, onChange e aria preservados; reduced-motion desativa animação.
- [ ] Gate: `bun test test/unit/client/lilka/components/molecules/toggle-slider.dom.test.tsx`
- [ ] Test count: ≥3 (toggle muda, slider muda, reduced-motion).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): reskin Toggle/Slider`

---

### T12: Reskin `EntityListItem` + `StatusChip`

**What**: Aplicar entrada/stagger e status animado preservando API (inclui o `StatusChip` irmão no mesmo domínio de listagem).
**Where**: `src/client/lilka/components/molecules/EntityListItem/EntityListItem.tsx`
**Depends on**: T10
**Reuses**: `Reveal`/`Stagger`, tokens
**Requirement**: RBUI-07, RBUI-08, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Props/aria preservados; motion desativado em reduced-motion.
- [ ] Gate: `bun test test/unit/client/lilka/components/molecules/entity-status.dom.test.tsx`
- [ ] Test count: ≥2.

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): reskin EntityListItem/StatusChip`

---

### T13: Reskin `StreamingIndicator`

**What**: Modernizar o indicador de streaming com motion coerente, preservando fases/estados.
**Where**: `src/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator.tsx` (modify)
**Depends on**: T10
**Reuses**: motion primitives, tokens, `streaming-phase`
**Requirement**: RBUI-07, RBUI-08, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Fases/estados preservados; reduced-motion mostra estado estático legível.
- [ ] Gate: `bun test test/unit/client/lilka/components/molecules/streaming-indicator.dom.test.tsx` + build
- [ ] Test count: ≥2.

**Tests**: unit (DOM)
**Gate**: build
**Commit**: `feat(client): reskin StreamingIndicator`

---

### Phase 3 — lilka features + web-harness

### T14: Redesign superfície Chat (composer + mensagens)

**What**: Aplicar motion nas superfícies de chat (ChatInput e, no mesmo fluxo, a entrada de UserMsg/AgentMsg) sem mudar estrutura/rotas.
**Where**: `src/client/lilka/components/molecules/ChatInput/ChatInput.tsx`
**Depends on**: T13
**Reuses**: `Reveal`/`Stagger`, átomos já reskinnados
**Requirement**: RBUI-07, RBUI-08, RBUI-09, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Estrutura/rotas idênticas; envio e estados preservados; reduced-motion off.
- [ ] Gate: `bun test test/unit/client/lilka/features/chat/chat-motion.dom.test.tsx`
- [ ] Test count: ≥2 (envio dispara, reduced-motion).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): motion na superfície de chat`

---

### T15: Redesign superfície Agents/Workshop (listas/cards)

**What**: Aplicar stagger/hover nas listas e cards de agents/workshop reusando componentes já reskinnados.
**Where**: `src/client/lilka/features/agents/` e/ou `features/workshop/` (modify pontos de listagem)
**Depends on**: T12
**Reuses**: `Stagger`, `Card`, `EntityListItem` reskinnados
**Requirement**: RBUI-07, RBUI-08, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Estrutura/rotas idênticas; interação principal preservada; reduced-motion off.
- [ ] Gate: `bun test test/unit/client/lilka/features/workshop/workshop-motion.dom.test.tsx`
- [ ] Test count: ≥2.

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): motion em agents/workshop`

---

### T16: Redesign Settings/Appearance (controles)

**What**: Aplicar micro-interações aos controles de settings/appearance reusando Toggle/Slider/Field reskinnados.
**Where**: `src/client/lilka/features/settings/` e/ou `features/appearance/` (modify)
**Depends on**: T11
**Reuses**: `Toggle`/`Slider`/`Field` reskinnados
**Requirement**: RBUI-07, RBUI-08, RBUI-10

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Estrutura/rotas idênticas; persistência de preferências preservada; reduced-motion off.
- [ ] Gate: `bun test test/unit/client/lilka/features/settings/settings-motion.dom.test.tsx`
- [ ] Test count: ≥2.

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(client): motion em settings/appearance`

---

### T17: Verificar propagação no web-harness

**What**: Confirmar que o `web-harness` herda o redesign via componentes compartilhados, sem divergência nem mudança estrutural.
**Where**: `src/client/web-harness/` (verificação; ajustes mínimos se necessário)
**Depends on**: T15, T16
**Reuses**: `HarnessLayout` e componentes reusados do lilka
**Requirement**: RBUI-12

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Harness renderiza componentes reskinnados com mesma aparência; rotas/estrutura idênticas.
- [ ] Gate: `bun test test/unit/client/web-harness/harness-redesign.dom.test.tsx` + build
- [ ] Test count: ≥2.

**Tests**: unit (DOM)
**Gate**: build
**Commit**: `test(web-harness): confirma propagação do redesign`

---

### T18: Verificação dark/light nos componentes reskinnados

**What**: Garantir render correto em ambos os temas (tokens, não cores fixas) nos componentes-chave.
**Where**: `test/unit/client/lilka/components/theme-parity.dom.test.tsx` (novo) + ajustes pontuais se falhar
**Depends on**: T17
**Reuses**: `ThemeContext`, componentes reskinnados
**Requirement**: RBUI-02 (edge dark/light)

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Componentes-chave (Button, Card, EmptyState) sem cores hard-coded; render OK em dark e light.
- [ ] Gate: `bun test test/unit/client/lilka/components/theme-parity.dom.test.tsx`
- [ ] Test count: ≥2 (dark, light).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `test(client): paridade de tema nos reskins`

---

### Phase 4 — website

### T19: Website — fundação de motion + background da landing

**What**: Adicionar background animado React Bits à landing, preservando copy/estrutura de conteúdo e SEO.
**Where**: `src/client/website/LandingPage.tsx` (modify) + `src/client/website/*.css`
**Depends on**: T3
**Reuses**: `useReducedMotion` central; variante React Bits de background (three/ogl permitido só aqui, se necessário)
**Requirement**: RBUI-13, RBUI-14, RBUI-15

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Background animado presente; reduced-motion mostra estático.
- [ ] Copy/rotas/SEO (`applyPageSeo`) inalterados; headings/landmarks/alt preservados.
- [ ] Gate: `bun test test/unit/client/website/landing-motion.dom.test.tsx`
- [ ] Test count: ≥2 (motion presente, reduced-motion estático).

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(website): background animado na landing`

---

### T20: Website — text animations na hero/chapters

**What**: Aplicar text animation React Bits ao hero e títulos de Chapters, respeitando reduced-motion.
**Where**: `src/client/website/LandingPage.tsx` (modify)
**Depends on**: T19
**Reuses**: componentes de text animation React Bits, `useReducedMotion`
**Requirement**: RBUI-14, RBUI-15, RBUI-16

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Texto animado off; texto plano legível on; conteúdo/semântica preservados.
- [ ] Gate: `bun test test/unit/client/website/landing-text-anim.dom.test.tsx`
- [ ] Test count: ≥2.

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(website): text animations na landing`

---

### T21: Website — micro-interações em nav/CTA e páginas legais

**What**: Aplicar micro-interações a nav, CTA e transições da landing e, no mesmo padrão, às páginas `ContributePage`/`LegalPage`, preservando conteúdo.
**Where**: `src/client/website/LandingPage.tsx`
**Depends on**: T20
**Reuses**: motion primitives/`useReducedMotion`
**Requirement**: RBUI-14, RBUI-15, RBUI-16

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] Micro-interações em CTA/nav; rotas e conteúdo preservados; reduced-motion off.
- [ ] Gate: `bun test test/unit/client/website/website-microinteractions.dom.test.tsx`
- [ ] Test count: ≥2.

**Tests**: unit (DOM)
**Gate**: quick
**Commit**: `feat(website): micro-interações em nav/CTA`

---

### T22: Website — gate final de build e SEO

**What**: Validar build do website e preservação de SEO/acessibilidade após o redesign completo.
**Where**: `test/unit/client/website/website-seo-parity.dom.test.tsx` (novo)
**Depends on**: T21
**Reuses**: `applyPageSeo`, `seo.ts`
**Requirement**: RBUI-13, RBUI-16

**Tools**: MCP: NONE · Skill: `tlc-spec-driven`

**Done when**:
- [ ] SEO por rota inalterado; headings/alt presentes; `vite build` do website passa.
- [ ] Gate: `bun test test/unit/client/website/website-seo-parity.dom.test.tsx` + `bun run typecheck && bun run lint && bun run build`
- [ ] Test count: ≥2 (SEO parity, build).

**Tests**: unit (DOM)
**Gate**: build
**Commit**: `test(website): gate final de build e SEO`

---

## Phase Execution Map

Ordem de execução é sequencial dentro de cada fase; as setas mostram dependências reais intra-fase.

```
Phase 1 → Phase 2 → Phase 3 → Phase 4

Phase 1:  T1 → T2 → T3
          T1 → T4
          T2 → T5
          T4 → T5 → T6 → T7
Phase 2:  T8 → T9
          T8 → T10 → T12
          T8 → T11
          T10 → T13
Phase 3:  T15 → T17
          T16 → T17 → T18
Phase 4:  T19 → T20 → T21 → T22
```

Execução estritamente sequencial dentro de cada fase (a ordem numérica é a ordem de trabalho; as setas são as dependências).

---

## Task Granularity Check

| Task | Scope | Status |
| ---- | ----- | ------ |
| T1 | 1 arquivo (STATE) | ✅ |
| T2 | 1 hook | ✅ |
| T3 | 1 arquivo (modify) | ✅ |
| T4 | 1 arquivo (tokens) | ✅ |
| T5 | 1 componente | ✅ |
| T6 | 1 componente + barrel coeso | ✅ |
| T7 | 1 componente piloto + config | ✅ |
| T8 | 1 componente | ✅ |
| T9 | conjunto coeso de átomos pequenos | ⚠️ OK (coeso, arquivos pequenos) |
| T10 | 1 componente | ✅ |
| T11 | 2 controles coesos | ⚠️ OK (coeso) |
| T12 | 2 componentes coesos | ⚠️ OK (coeso) |
| T13 | 1 componente | ✅ |
| T14 | superfície chat coesa | ⚠️ OK (coeso) |
| T15 | superfície agents/workshop | ⚠️ OK (coeso) |
| T16 | superfície settings | ⚠️ OK (coeso) |
| T17 | verificação harness | ✅ |
| T18 | 1 teste de paridade | ✅ |
| T19 | 1 superfície (background) | ✅ |
| T20 | 1 superfície (text anim) | ✅ |
| T21 | micro-interações coesas | ⚠️ OK (coeso) |
| T22 | 1 gate final | ✅ |

---

## Diagram-Definition Cross-Check

Setas mostradas apenas para dependências **intra-fase** (o script valida paridade só dentro da fase; deps backward cross-phase são cobertas pela ordem das fases).

| Task | Depends On (body) | Intra-fase? | Diagram edge | Status |
| ---- | ----------------- | ----------- | ------------ | ------ |
| T1 | None | - | (início P1) | ✅ |
| T2 | T1 | sim | T1→T2 | ✅ |
| T3 | T2 | sim | T2→T3 | ✅ |
| T4 | T1 | sim | T1→T4 | ✅ |
| T5 | T2, T4 | sim | T2→T5, T4→T5 | ✅ |
| T6 | T5 | sim | T5→T6 | ✅ |
| T7 | T6 | sim | T6→T7 | ✅ |
| T8 | T7 | cross (P1→P2) | (sem seta) | ✅ |
| T9 | T8 | sim | T8→T9 | ✅ |
| T10 | T8 | sim | T8→T10 | ✅ |
| T11 | T8 | sim | T8→T11 | ✅ |
| T12 | T10 | sim | T10→T12 | ✅ |
| T13 | T10 | sim | T10→T13 | ✅ |
| T14 | T13 | cross (P2→P3) | (sem seta) | ✅ |
| T15 | T12 | cross (P2→P3) | (sem seta) | ✅ |
| T16 | T11 | cross (P2→P3) | (sem seta) | ✅ |
| T17 | T15, T16 | sim | T15→T17, T16→T17 | ✅ |
| T18 | T17 | sim | T17→T18 | ✅ |
| T19 | T3 | cross (P1→P4) | (sem seta) | ✅ |
| T20 | T19 | sim | T19→T20 | ✅ |
| T21 | T20 | sim | T20→T21 | ✅ |
| T22 | T21 | sim | T21→T22 | ✅ |

Nenhuma dependência aponta para fase posterior.

---

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| ---- | ---------- | --------------- | --------- | ------ |
| T1 | Config/docs | none | none | ✅ |
| T2 | Hook | unit | unit | ✅ |
| T3 | Componente DOM | unit (DOM) | unit | ✅ |
| T4 | Lógica pura | unit | unit | ✅ |
| T5 | Primitiva DOM | unit (DOM) | unit | ✅ |
| T6 | Primitiva DOM | unit (DOM) | unit | ✅ |
| T7 | Componente reskin | unit (DOM) | unit | ✅ |
| T8 | Componente reskin | unit (DOM) | unit | ✅ |
| T9 | Componentes reskin | unit (DOM) | unit | ✅ |
| T10 | Componente reskin | unit (DOM) | unit | ✅ |
| T11 | Componentes reskin | unit (DOM) | unit | ✅ |
| T12 | Componentes reskin | unit (DOM) | unit | ✅ |
| T13 | Componente reskin | unit (DOM) | unit | ✅ |
| T14 | Superfície reskin | unit (DOM) | unit | ✅ |
| T15 | Superfície reskin | unit (DOM) | unit | ✅ |
| T16 | Superfície reskin | unit (DOM) | unit | ✅ |
| T17 | Verif. harness DOM | unit (DOM) | unit | ✅ |
| T18 | Teste paridade DOM | unit (DOM) | unit | ✅ |
| T19 | Redesign website | unit (DOM) | unit | ✅ |
| T20 | Redesign website | unit (DOM) | unit | ✅ |
| T21 | Redesign website | unit (DOM) | unit | ✅ |
| T22 | Redesign website | unit (DOM) | unit | ✅ |
