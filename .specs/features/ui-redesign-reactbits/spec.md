# Redesign de UI com React Bits (motion design) Specification

## Problem Statement

A UI da Lilka (desktop `lilka`, `web-harness`, `website`) é funcional mas visualmente estática, sem a linguagem de motion design associada à "era da IA". Queremos repaginar os três apps usando React Bits — coleção open-source de componentes animados/interativos instaláveis via CLI shadcn — mantendo a identidade de tokens (warm-lilac OKLCH, dark/light) e a acessibilidade (`prefers-reduced-motion`, contraste, foco). O objetivo é elevar a percepção de qualidade e modernidade sem regressões de comportamento.

## Goals

- [ ] Introduzir React Bits nos três apps via CLI shadcn, com componentes versionados no repo e alinhados aos tokens/tema atuais (warm-lilac OKLCH, dark/light).
- [ ] `lilka` e `web-harness`: substituição inteligente de componentes (motion/micro-interações) **sem mudança estrutural** de layout, rotas ou hierarquia de componentes.
- [ ] `website`: redesign visual mais amplo, mudança estrutural permitida, mantendo conteúdo/SEO/rotas.
- [ ] Toda animação respeita `prefers-reduced-motion` e mantém contraste/foco/aria — zero regressão de acessibilidade.
- [ ] Cada tela redesenhada passa no gate de build/typecheck/lint e num smoke test da feature.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Mudança de rotas/navegação em `lilka` e `web-harness` | Restrição explícita: manter estrutura atual; só substituir componentes/motion |
| Novo tema/paleta (cores, radius, tipografia base) | Decisão 3=a: manter tokens/tema atuais; só adicionar movimento |
| Mudanças de lógica de negócio, tRPC, contratos server-side | Redesign é puramente de camada de apresentação |
| Novas telas/features de produto | Redesign das telas existentes, sem novas capacidades |
| React Bits Pro (blocks/Application UI/Agent Kit pagos) | Decisão 2=a usa o registry open-source via shadcn |
| Reescrever i18n/copy | Redesign preserva textos existentes (website pode reorganizar, não reescrever copy) |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Escopo dos apps | lilka + web-harness (sem mudança estrutural) + website (redesign estrutural permitido) | Definido pelo usuário | y |
| Estratégia lilka/web-harness | Substituição inteligente de componentes preservando estrutura/rotas/hierarquia | Definido pelo usuário (4=c foundation-first, sem reestruturar) | y |
| Integração | CLI shadcn apontando para registry `reactbits.dev/r/*`; componentes entram no repo e ficam editáveis | Definido pelo usuário (2=a) | y |
| Tema | Manter tokens warm-lilac OKLCH e dark/light; React Bits reestilizado para consumir os tokens existentes | Definido pelo usuário (3=a) | y |
| Ordem de trabalho | Foundation-first: camada de motion + providers + `prefers-reduced-motion` + tela piloto validada, depois iterar tela a tela | Definido pelo usuário (4=c) | y |
| Descoberta de componentes | MCP oficial do React Bits para descobrir/instalar componentes | Definido pelo usuário (5=a) | y |
| Critério de pronto por tela | Visual + build + typecheck + lint + respeito a `prefers-reduced-motion` + smoke test da feature | Definido pelo usuário (6=b) | y |
| Deps de animação (motion/gsap/three/ogl) | Instalar sob demanda conforme o componente exigir; preferir `motion`/CSS e evitar `three/ogl` (peso/perf em Electron) salvo no website | Nenhuma lib de animação existe hoje; Electron tem orçamento de perf; three/ogl são pesados | n |
| Reduced-motion helper | Reutilizar/centralizar o padrão `usePrefersReducedMotion` já existente no `website` | Já existe e é o padrão do projeto | n |
| Fallback quando o MCP do React Bits não estiver disponível | Cair para CLI shadcn (`npx shadcn add https://reactbits.dev/r/...`) e, se preciso, copy-paste manual do registry | MCP pode não estar configurado no ambiente; CLI é o caminho canônico | n |
| Definição de "smoke test" | Teste automatizado leve por feature: a tela monta sem erro e a interação principal dispara (render + evento chave), no runner `bun test` existente | Alinha ao gate de testes do projeto sem exigir E2E visual | n |
| Verificação visual | Build + typecheck + lint + testes; verificação pixel/visual manual fica a cargo do usuário (não há harness de screenshot no projeto) | Não há ferramenta de regressão visual no repo | n |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: Fundação de motion e integração React Bits ⭐ MVP

**User Story**: Como desenvolvedor da Lilka, quero uma fundação de motion (registry React Bits configurado via shadcn, wrappers de animação, provider de reduced-motion e uma tela piloto validada) para que o redesign das demais telas seja consistente, seguro e sem retrabalho.

**Why P1**: Foundation-first (decisão 4=c). Sem essa base, cada tela reinventaria integração/acessibilidade e divergiria.

**Acceptance Criteria** (EARS):

1. The system SHALL registrar o registry do React Bits para instalação via CLI shadcn no app `lilka` (config shadcn aponta para `reactbits.dev/r/*`).
2. WHEN um componente React Bits é adicionado THEN o system SHALL colocá-lo dentro do repositório (versionado e editável), consumindo os tokens/tema atuais (warm-lilac OKLCH, dark/light) em vez de cores hard-coded.
3. WHILE `prefers-reduced-motion: reduce` estiver ativo, o system SHALL desativar ou reduzir as animações introduzidas, mantendo o conteúdo e a interação utilizáveis.
4. The system SHALL expor um helper/central único de reduced-motion reutilizável pelos três apps (consolidando o padrão já existente no `website`).
5. WHEN a fundação estiver pronta THEN o system SHALL demonstrar uma tela piloto do `lilka` redesenhada com React Bits que passa build, typecheck, lint e smoke test.
6. IF um componente React Bits exigir dependência de animação ainda não instalada (ex.: `motion`, `gsap`) THEN o system SHALL instalá-la com versão fixada antes do uso e registrar a adição.

**Independent Test**: Rodar o app `lilka`, abrir a tela piloto, ver a micro-interação animada; alternar `prefers-reduced-motion` e ver a animação cessar; `bun run typecheck && bun run lint && bun run build` passam; smoke test da tela piloto passa.

---

### P2: Substituição inteligente de componentes em `lilka` e `web-harness`

**User Story**: Como usuário da Lilka desktop e do web-harness, quero micro-interações e motion nas telas existentes para que a experiência pareça moderna, sem que a estrutura, rotas ou fluxos que já conheço mudem.

**Why P2**: É o grosso do valor visual, mas depende da fundação (P1). Restrição: sem mudança estrutural.

**Acceptance Criteria** (EARS):

1. WHEN uma tela de `lilka`/`web-harness` é redesenhada THEN o system SHALL preservar a mesma árvore de rotas, hierarquia de layout e contratos de props públicos dos componentes afetados.
2. WHEN um componente atual é substituído por um equivalente React Bits THEN o system SHALL manter as props, callbacks, estados de loading/erro/vazio e atributos aria existentes.
3. WHILE `prefers-reduced-motion: reduce` estiver ativo, o system SHALL desativar as animações introduzidas em cada tela substituída.
4. The system SHALL manter contraste, foco visível e navegação por teclado equivalentes ou melhores aos atuais em cada tela substituída.
5. IF uma substituição não puder preservar a estrutura ou o comportamento THEN o system SHALL manter o componente original e registrar a exceção em vez de forçar a troca.
6. WHEN o `web-harness` reutiliza componentes do `lilka` THEN o system SHALL propagar o redesign via os componentes compartilhados sem divergência de aparência.

**Independent Test**: Para cada tela migrada, comparar rotas/estrutura antes/depois (idênticas), exercitar interação principal, alternar reduced-motion, verificar foco/teclado; gate de build/typecheck/lint/smoke passa.

---

### P3: Redesign estrutural do `website`

**User Story**: Como visitante do site da Lilka, quero uma landing com motion design marcante (backgrounds, text animations, micro-interações) para que a primeira impressão comunique um produto moderno da era da IA.

**Why P3**: Alto impacto de marketing, mas independente do app; único com liberdade estrutural. Pode vir após a fundação e o app.

**Acceptance Criteria** (EARS):

1. WHERE o `website` é redesenhado, o system SHALL preservar o conteúdo (copy), as rotas (`/`, `/contribute`, `/contributors`, `/privacy`, `/retention`, `/terms`) e o SEO (`applyPageSeo`).
2. WHEN a landing carrega THEN o system SHALL apresentar componentes de motion do React Bits (ex.: background animado e/ou text animation) coerentes com a identidade Lilka.
3. WHILE `prefers-reduced-motion: reduce` estiver ativo, o system SHALL exibir estados estáticos equivalentes (posters/estáticos), preservando o padrão de `Tour` já existente.
4. The system SHALL manter a semântica/acessibilidade do conteúdo (headings, landmarks, alt, foco) após o redesign.

**Independent Test**: Abrir cada rota do website, ver motion na landing, alternar reduced-motion (estático), validar headings/alt/SEO inalterados; `vite build` do website passa.

---

## Edge Cases

- IF o MCP do React Bits estiver indisponível THEN o system SHALL usar o CLI shadcn (`npx shadcn add https://reactbits.dev/r/...`) e, em último caso, copy-paste manual do registry.
- IF um componente React Bits trouxer dependência pesada (`three`/`ogl`) para `lilka`/`web-harness` THEN o system SHALL preferir uma variante mais leve (CSS/`motion`) para preservar performance no Electron.
- WHEN o build/typecheck/lint falha após uma substituição THEN o system SHALL corrigir antes de marcar a tela como pronta (gate obrigatório).
- IF uma animação causar layout shift ou capturar foco indevidamente THEN o system SHALL ajustar para não regredir acessibilidade nem estabilidade de layout.
- WHEN dark e light mode são alternados THEN o system SHALL renderizar os componentes React Bits corretamente em ambos (tokens, não cores fixas).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| RBUI-01 | P1: Fundação | Design | Pending |
| RBUI-02 | P1: Fundação | Design | Pending |
| RBUI-03 | P1: Fundação | Design | Pending |
| RBUI-04 | P1: Fundação | T2, T3 | Done |
| RBUI-05 | P1: Fundação | Design | Pending |
| RBUI-06 | P1: Fundação | Design | Pending |
| RBUI-07 | P2: Substituição lilka/web-harness | Design | Pending |
| RBUI-08 | P2: Substituição lilka/web-harness | Design | Pending |
| RBUI-09 | P2: Substituição lilka/web-harness | Design | Pending |
| RBUI-10 | P2: Substituição lilka/web-harness | Design | Pending |
| RBUI-11 | P2: Substituição lilka/web-harness | Design | Pending |
| RBUI-12 | P2: Substituição lilka/web-harness | Design | Pending |
| RBUI-13 | P3: Website | Design | Pending |
| RBUI-14 | P3: Website | Design | Pending |
| RBUI-15 | P3: Website | Design | Pending |
| RBUI-16 | P3: Website | Design | Pending |

**Coverage:** 16 total, 0 mapped to tasks, 16 unmapped ⚠️ (será resolvido em Tasks)

---

## Success Criteria

- [ ] Fundação de motion instalada e uma tela piloto do `lilka` redesenhada, passando no gate completo.
- [ ] Telas de `lilka` e `web-harness` com motion/micro-interações, estrutura e rotas idênticas às atuais.
- [ ] `website` redesenhado com motion design, conteúdo/SEO/rotas preservados.
- [ ] 100% das telas migradas respeitam `prefers-reduced-motion` e não regridem contraste/foco/teclado.
- [ ] `bun run typecheck`, `bun run lint` e `bun run build` passam ao final; smoke tests por feature passam.
