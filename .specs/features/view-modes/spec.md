# File View Modes Specification

## Problem Statement

Perfis diferentes querem ver o projeto de formas diferentes: dev quer todos os arquivos (estilo IDE), não-dev quer visão enxuta (estilo Finder) ou só documentos. Código e docs vivem sempre na mesma estrutura de pastas — o que precisa mudar é o filtro de apresentação, nunca a localização do conteúdo.

## Goals

- [ ] Filtro de árvore por tipos de arquivo, configurável no perfil do usuário.
- [ ] Trocar de modo/filtro nunca move nem duplica arquivos.
- [ ] Presets alinhados aos perfis do onboarding (Dev/IDE, Não-dev/Finder, Doc).

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Filtro por projeto ou por pasta | A config é preferência de perfil do usuário |
| Visibilidade por papel dentro da árvore | Ortogonal a papel; filtro não é permissão |
| Restrição de escrita por modo | Edição é sempre livre; modo é só apresentação |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Onde persiste a config | Preferência de perfil do usuário | Segue o usuário; default vem do onboarding | y |
| O que "modo" controla | Apenas apresentação (filtro), não escrita | Usuário pode editar qualquer arquivo visível | y |
| Como o filtro funciona | Seleção de tipos de arquivo (md, imagens, vídeos, office, código) | Análogo ao "olhinho" de arquivos ocultos | y |
| Classificação de "markdown" | `.md` (extensões extras decididas no design) | Precisa ser regra explícita e testável | n |

**Open questions:** none — all resolved or logged above (classificação fina de extensões fica para o design, registrada como assumption).

---

## User Stories

### P1: Filtrar a árvore por tipo de arquivo ⭐ MVP

**User Story**: As a user, I want escolher que tipos de arquivo vejo so that a árvore reflita meu perfil de trabalho.

**Why P1**: É o coração da feature.

**Acceptance Criteria**:

1. WHEN o usuário seleciona apenas o tipo Markdown THEN the system SHALL exibir somente arquivos `.md` na árvore.  <!-- event-driven -->
2. WHEN o usuário seleciona todos os tipos THEN the system SHALL exibir todos os arquivos (visão IDE).  <!-- event-driven -->
3. The system SHALL nunca mover nem duplicar arquivos ao trocar de filtro; apenas filtra os nós exibidos.  <!-- ubiquitous -->
4. WHEN o usuário altera os tipos visíveis THEN the system SHALL persistir a escolha na preferência de perfil do usuário.  <!-- event-driven -->

**Independent Test**: Filtrar para só `.md`, verificar árvore; selecionar todos, verificar árvore completa; confirmar que nenhum arquivo mudou de lugar no disco.

---

### P1: Presets de perfil ⭐ MVP

**User Story**: As a user, I want presets rápidos (Dev/IDE, Não-dev/Finder, Doc) so that eu não precise configurar tipos manualmente.

**Why P1**: Conecta com onboarding e reduz fricção.

**Acceptance Criteria**:

1. WHEN o preset Dev/IDE é aplicado THEN the system SHALL selecionar todos os tipos de arquivo.  <!-- event-driven -->
2. WHEN o preset Doc é aplicado THEN the system SHALL selecionar apenas Markdown.  <!-- event-driven -->
3. WHEN um preset é aplicado THEN the system SHALL permitir ajuste manual posterior dos tipos sem perder a possibilidade de trocar de preset.  <!-- event-driven -->

**Independent Test**: Aplicar cada preset e verificar os tipos resultantes; ajustar manualmente e confirmar persistência.

---

### P2: Edição independe do modo

**User Story**: As a user, I want editar qualquer arquivo visível independentemente do modo so that o filtro não me trave.

**Why P2**: Reforça que modo é apresentação, não permissão.

**Acceptance Criteria**:

1. WHILE qualquer filtro está ativo the system SHALL permitir editar qualquer arquivo visível, respeitando o papel do usuário em roles-permissions.  <!-- state-driven -->
2. The system SHALL nunca exibir secrets como arquivos na árvore, em nenhum modo.  <!-- ubiquitous -->

**Independent Test**: Em Doc mode, editar um `.md` visível com sucesso; confirmar que nenhum secret aparece na árvore.

---

## Edge Cases

- IF um arquivo não pertence a nenhum tipo selecionado THEN the system SHALL ocultá-lo da árvore sem removê-lo do disco.  <!-- unwanted-behavior -->
- WHEN uma pasta fica vazia após o filtro THEN the system SHALL decidir sua exibição por regra explícita definida no design (ocultar vs. mostrar vazia).  <!-- event-driven -->
- IF um arquivo não tem extensão reconhecível THEN the system SHALL classificá-lo por regra explícita do design e nunca falhar a renderização da árvore.  <!-- unwanted-behavior -->

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| VIEW-01 | P1: Filtrar por tipo | Design | Pending |
| VIEW-02 | P1: Filtrar por tipo | Design | Pending |
| VIEW-03 | P1: Filtrar por tipo | Design | Pending |
| VIEW-04 | P1: Filtrar por tipo | T3 | Done |
| VIEW-05 | P1: Presets | Design | Pending |
| VIEW-06 | P1: Presets | Design | Pending |
| VIEW-07 | P1: Presets | Design | Pending |
| VIEW-08 | P2: Edição independe do modo | Design | Pending |
| VIEW-09 | P2: Edição independe do modo | Design | Pending |
| VIEW-10 | Edge: arquivo fora do filtro | Design | Pending |
| VIEW-11 | Edge: pasta vazia | Design | Pending |
| VIEW-12 | Edge: sem extensão | T1 | Done |

**Coverage:** 12 total, 2 mapped to tasks (VIEW-04 in T3, VIEW-12 in T1), 10 pending ⚠️

---

## Success Criteria

- [ ] Nenhum arquivo é movido/duplicado ao trocar de filtro.
- [ ] Filtro "só Markdown" mostra exatamente os `.md`.
- [ ] Config persiste no perfil e é editável.
- [ ] Secrets nunca aparecem na árvore.
