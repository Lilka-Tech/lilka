# Onboarding — View Preference Specification

## Problem Statement

No primeiro acesso, queremos ajustar a experiência de visualização de arquivos ao perfil da pessoa sem exigir que ela entenda de filtros. Uma pergunta simples (dev / não-dev) semeia o preset de visualização inicial, e nada além disso.

## Goals

- [ ] Pergunta única no primeiro acesso que define o preset de visualização inicial.
- [ ] Escolha reversível a qualquer momento nas settings.
- [ ] Onboarding não atribui nem sugere papel.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Papel sugerido a partir do onboarding | Papel é atribuído por Manager (roles-permissions); onboarding não escala privilégio |
| Perguntas adicionais de onboarding | Só a de visualização nesta versão |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Escopo da resposta | Preferência de perfil do usuário | Semeia a config de view-modes (preferência de perfil) | y |
| Mapeamento da resposta | dev → preset IDE; não-dev → preset Finder | Alinha ao view-modes | y |
| Efeito sobre papéis | Nenhum | Onboarding não atribui/sugere papel | y |
| Default ao pular | Não-dev (Finder-like) | Ponto de partida mais enxuto e seguro; expansível depois | y |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: Escolher perfil de visualização no primeiro acesso ⭐ MVP

**User Story**: As a new user, I want responder se sou dev ou não so that a visualização de arquivos já comece adequada ao meu perfil.

**Why P1**: É o único propósito da feature.

**Acceptance Criteria**:

1. WHEN um usuário acessa o workspace pela primeira vez THEN the system SHALL apresentar a pergunta de perfil de visualização (dev / não-dev).  <!-- event-driven -->
2. WHEN o usuário escolhe "dev" THEN the system SHALL aplicar o preset IDE-like de view-modes.  <!-- event-driven -->
3. WHEN o usuário escolhe "não-dev" THEN the system SHALL aplicar o preset Finder-like de view-modes.  <!-- event-driven -->
4. The system SHALL não atribuir nem sugerir papel como resultado do onboarding.  <!-- ubiquitous -->

**Independent Test**: Primeiro acesso mostra a pergunta; escolher dev/não-dev aplica o preset correspondente; verificar que nenhum papel foi alterado.

---

### P2: Escolha reversível

**User Story**: As a user, I want alterar depois o perfil de visualização so that minha escolha inicial não seja definitiva.

**Why P2**: Garante que a decisão não é irreversível.

**Acceptance Criteria**:

1. WHEN o usuário altera o preset/tipos nas settings THEN the system SHALL persistir a nova escolha e refletir na árvore.  <!-- event-driven -->
2. IF o usuário pula/fecha a pergunta THEN the system SHALL aplicar o preset Finder-like como default.  <!-- unwanted-behavior -->

**Independent Test**: Pular a pergunta e confirmar default Finder; depois alterar nas settings e confirmar persistência.

---

## Edge Cases

- IF a pergunta é pulada e reaberta THEN the system SHALL manter o default aplicado até uma escolha explícita.  <!-- unwanted-behavior -->
- WHEN o mesmo usuário acessa um segundo workspace THEN the system SHALL reutilizar a preferência de perfil já definida.  <!-- event-driven -->

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| ONB-01 | P1: Escolher perfil | Execute (T1/T3) | Column added; prompt gated |
| ONB-02 | P1: Escolher perfil | Execute (T3) | dev→ide |
| ONB-03 | P1: Escolher perfil | Execute (T3) | não-dev→finder |
| ONB-04 | P1: Escolher perfil | Execute (T3) | No role (discriminating test) |
| ONB-05 | P2: Reversível | Execute (T2/T3) | Persisted; skip→finder + completed |
| ONB-06 | P2: Reversível | Execute (T3) | Editable via user-settings update path |
| ONB-07 | Edge: pular e reabrir | Execute (T3) | Default held; marks completed |
| ONB-08 | Edge: segundo workspace | Execute (T2) | Column persists across workspaces |

**Coverage:** 8 total, 8 mapped to tasks, 0 unmapped ✅

---

## Success Criteria

- [ ] Primeiro acesso apresenta a pergunta de visualização.
- [ ] dev → IDE-like; não-dev → Finder-like.
- [ ] Escolha editável depois; nunca irreversível.
- [ ] Onboarding não altera papel.
