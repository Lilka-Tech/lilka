# Project Secrets (Pro) Specification

## Problem Statement

Projetos precisam guardar credenciais escopadas (API keys, tokens de MCP, chaves diversas) usadas por agentes e integrações. Esses valores são o dado mais sensível do sistema e não podem vazar para quem não tem permissão nem para artefatos portáveis. A SDD de portabilidade proíbe credenciais no `.agents`, então precisamos de um modelo cloud-first com cache local seguro.

## Goals

- [ ] Secrets escopados ao projeto, com vault cloud como fonte da verdade e cache local seguro para runtime.
- [ ] Zero exposição de plaintext a quem não tem permissão (render, request, log, export).
- [ ] Feature gated no plano Pro, com degradação previsível no downgrade.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Integração de revogação com provedores externos (OpenAI etc.) | Revogar é local+cloud Lilka; girar a key no provedor é responsabilidade do usuário |
| Políticas de visibilidade por secret individual | Visibilidade é por papel (Manager), não por secret (AD-003) |
| Rotação automática de chaves | Não requerido no MVP |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Onde o valor mora | Vault cloud (verdade) + cache SQLite local | Portabilidade proíbe secret no `.agents`; runtime precisa do valor local | y |
| Criptografia em repouso do cache local | Keychain do OS | Chave gerida pelo OS, não embutida no app (AD-003) | y |
| O que o `.agents` guarda | Apenas o id do projeto | Nuvem valida membership + plano a partir do id (AD-004) | y |
| Visibilidade | Por papel — Manager vê/gerencia | Herda de roles-permissions; simples e consistente | y |
| Revogar | Remove de local + cloud Lilka | Sem integração externa | y |
| Downgrade de plano | Secrets ficam read-only | Não apagar dados do usuário; bloquear escrita | y |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: Manager gerencia secrets do projeto ⭐ MVP

**User Story**: As a Manager em projeto Pro, I want criar, editar e revogar secrets so that agentes e integrações usem credenciais escopadas com segurança.

**Why P1**: É o núcleo da feature.

**Acceptance Criteria**:

1. WHERE o projeto está no plano Pro, WHEN um Manager cria um secret THEN the system SHALL armazenar o valor no vault cloud como fonte da verdade.  <!-- optional-feature + event -->
2. WHEN um Manager revoga um secret THEN the system SHALL remover o valor do cache SQLite local e do vault cloud do Lilka.  <!-- event-driven -->
3. WHEN a UI de secrets é exibida a um Manager THEN the system SHALL apresentar o valor mascarado por padrão.  <!-- event-driven -->
4. WHEN um Manager solicita revelar o valor de um secret THEN the system SHALL exibir o valor e registrar um evento de auditoria com autor, secret e timestamp.  <!-- event-driven -->

**Independent Test**: Como Manager Pro, criar secret (verificar vault), revelar (verificar auditoria), revogar (verificar sumiço local+cloud).

---

### P1: Nenhum plaintext para quem não tem permissão ⭐ MVP

**User Story**: As a project, I want impedir qualquer exposição de secret a Non-Managers so that credenciais fiquem protegidas.

**Why P1**: Critério de segurança central; motivo da feature ser gated.

**Acceptance Criteria**:

1. IF um Non-Manager solicita o valor de um secret por qualquer via (request, render, log, export) THEN the system SHALL negar e não retornar o plaintext.  <!-- unwanted-behavior -->
2. The system SHALL manter o valor de secret fora do `.agents` e de qualquer artefato portável.  <!-- ubiquitous -->
3. WHILE um secret está em cache local the system SHALL cifrá-lo em repouso usando o keychain do OS.  <!-- state-driven -->

**Independent Test**: Como Non-Manager, tentar ler secret por API e ver negação; inspecionar `.agents` e confirmar ausência de valor; inspecionar cache local e confirmar cifra.

---

### P1: Uso em runtime sem exposição ⭐ MVP

**User Story**: As an agent/MCP, I want consumir o valor do secret em runtime so that integrações funcionem, sem expor o valor ao usuário.

**Why P1**: Secret existe para ser usado; separa "revelar" de "injetar".

**Acceptance Criteria**:

1. WHERE o usuário tem permissão e plano Pro, WHEN um secret é injetado numa execução THEN the system SHALL fornecer o valor ao runtime sem renderizá-lo na UI.  <!-- optional-feature + event -->
2. IF a injeção ocorre THEN the system SHALL não gravar o valor em log de execução.  <!-- unwanted-behavior -->

**Independent Test**: Executar um MCP que usa o secret e confirmar funcionamento sem o valor aparecer na UI ou em logs.

---

### P2: Gating e downgrade de plano

**User Story**: As the platform, I want gatear secrets no Pro e degradar com segurança so that o valor pago seja respeitado sem perder dados do usuário.

**Why P2**: Importante para o negócio, mas não bloqueia o fluxo principal Pro.

**Acceptance Criteria**:

1. WHERE o projeto não está no plano Pro the system SHALL tornar os secrets read-only (sem criar/editar/revogar).  <!-- optional-feature / state -->
2. WHEN um projeto sofre downgrade de Pro THEN the system SHALL preservar os secrets existentes em modo read-only e não apagá-los.  <!-- event-driven -->

**Independent Test**: Rebaixar o plano e confirmar que criar/editar/revogar é bloqueado e os secrets permanecem.

---

### P2: Verificação de vínculo do projeto Pro

**User Story**: As a desktop user, I want que o Lilka valide meu vínculo antes de baixar secrets so that só projetos autorizados acessem o vault.

**Why P2**: Suporta o acesso local, depende do id no `.agents`.

**Acceptance Criteria**:

1. WHEN um projeto Pro é aberto THEN the system SHALL usar o id do projeto no `.agents` para verificar membership e plano na nuvem antes de baixar qualquer valor.  <!-- event-driven -->
2. IF a verificação de vínculo falha THEN the system SHALL negar o download de secrets e não popular o cache local.  <!-- unwanted-behavior -->

**Independent Test**: Adulterar/remover o vínculo e confirmar que nenhum secret é baixado.

---

## Edge Cases

- IF o vault cloud está indisponível durante uma leitura THEN the system SHALL usar o cache local válido se existir, caso contrário negar sem expor erro com dados sensíveis.  <!-- unwanted-behavior -->
- IF o keychain do OS está indisponível THEN the system SHALL recusar cachear o secret em plaintext.  <!-- unwanted-behavior -->
- WHEN um membro é rebaixado de Manager THEN the system SHALL bloquear seu acesso a secrets no próximo request (ver roles-permissions).  <!-- event-driven -->

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| SEC-01 | P1: Gerencia secrets | T3, T4 | Done |
| SEC-02 | P1: Gerencia secrets | T4 | Done |
| SEC-03 | P1: Gerencia secrets | T4 (metadata-only list) | Done |
| SEC-04 | P1: Gerencia secrets | T4 | Done |
| SEC-05 | P1: Sem plaintext | T4, T5 | Done |
| SEC-06 | P1: Sem plaintext | Design (portable `.agents` manifest) | Done |
| SEC-07 | P1: Sem plaintext | T7, T8 | Done |
| SEC-08 | P1: Uso em runtime | T9 | Done |
| SEC-09 | P1: Uso em runtime | T9 | Done |
| SEC-10 | P2: Gating/downgrade | T1, T2 | Done |
| SEC-11 | P2: Gating/downgrade | T2, T4 (no delete on downgrade) | Done |
| SEC-12 | P2: Verificação de vínculo | T9 | Done |
| SEC-13 | P2: Verificação de vínculo | T9 | Done |
| SEC-14 | Edge: vault indisponível | T4 | Done |
| SEC-15 | Edge: keychain indisponível | T8 | Done |
| SEC-16 | Edge: rebaixamento | T9 | Done |

**Coverage:** 16 total, 16 done (SEC-01..16). SEC-11: read (list/reveal) authorizes by role only, write (create/revoke) requires the `project_secrets` entitlement, so downgrade keeps secrets read-only (AD-011). SEC-06: the portable `.agents` manifest (`PortableManifestSchema`, `.strict()`) carries only the project id (AD-004) and has no field for a secret value — the value is absent by construction and any attempt to embed it fails to parse.

**Spike:** SEC-SPIKE-01 — compartilhamento de projeto Pro sem repositório git, via repositório remoto hospedado no Lilka Cloud (registrado em STATE AD-004; investigação futura, não bloqueia o MVP).

---

## Success Criteria

- [ ] Nenhum secret em plaintext chega a Non-Manager por request, render, log ou export.
- [ ] `.agents` nunca contém valor de secret — apenas o id do projeto.
- [ ] Cache local sempre cifrado via keychain do OS.
- [ ] Downgrade preserva secrets em read-only.
- [ ] Toda revelação de valor gera evento de auditoria.
