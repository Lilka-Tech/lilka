# ADR-0001 — Cowork e Code são telas distintas (não unificadas)

- **Status:** Accepted
- **Date:** 2026-04-23
- **Related spec:** `docs/specs/2026-04-23-lilka-100-polish-design.md`

## Context

Uma auditoria externa (2026-04-23) levantou que as abas **Cowork** e **Code** ambas manipulam arquivos, sugerindo possível redundância. A pergunta estratégica: **manter separadas ou unificar?**

- **Cowork** hoje: browser de arquivos estilo Finder/macOS, com sidebar de Favoritos/Places, Smart Folders (Scout), filtros, e classifier de "Novos/Recibos" em background.
- **Code** hoje: IDE estilo VS Code, com editor de código, terminal integrado, busca no projeto, Git e LSP.

## Decision

**Manter as duas telas separadas.** Cada uma evolui segundo seu próprio roadmap.

## Rationale

- **Públicos diferentes:**
  - Cowork atende usuários não-devs que organizam/classificam arquivos (analistas, pesquisadores, generalistas). A metáfora Finder é familiar sem exigir conhecimento de ferramentas de dev.
  - Code atende devs que editam e executam código, com ferramentas que um não-dev não usa (LSP, terminal, git).
- **Mental models diferentes:**
  - Cowork = browse/scan (ver, filtrar, classificar).
  - Code = edit/run (alterar, rodar, debuggar).
- **Features diferenciadas:**
  - Scout, Smart Folders, classifier regex+LLM são Cowork-only. A epic E1 (Scout scheduler em background) evolui essa tela.
  - Terminal, LSP richness, Git integration são Code-only.
- **Roadmap divergente:** os próximos epics pendentes (E1 Scout, E2 Attachments multimodal, E3 Stripe) afetam Cowork e Code de modos diferentes. Separação preserva o cone de foco de cada tela.

## Consequences

**Positivo:**
- Cada tela otimizada pro seu uso, sem "canivete suíço" médio em tudo.
- Roadmap de cada tela independente — possível shippar evolução de uma sem mexer na outra.
- Usuário entende "pra que serve" cada aba em poucos segundos (diferenciação visual reforça).

**Negativo:**
- Duas superfícies de manutenção em vez de uma.
- Algum overlap de leitura de arquivos (cowork e code ambos listam files). **Mitigação:** se a dor aparecer, extrair um `useFileSystem` hook compartilhado. Não faremos isso preventivamente (YAGNI).

## Alternatives considered

- **Unificar em Code.** Perderia o público não-dev — Cowork simplifica e esconde complexidade que Code expõe (terminal, LSP, git pane).
- **Unificar em Cowork.** Perderia ferramentas críticas de dev. Code precisa de densidade funcional que conflita com o browse-first do Cowork.

## Re-open triggers

Reavaliar esta decisão se:
- Telemetria mostrar que >80% dos usuários ativos usam as duas abas no mesmo dia (indicando que a separação é artificial).
- O custo de manutenção da duplicação crescer acima do valor de diferenciação (ex: 3+ bugs de consistência entre as telas em 1 mês).
- Aparecer uma feature que faz sentido em AMBAS e força overlap de implementação significativo.
