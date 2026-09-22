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

---

## Addendum: escopo de usuário, compartilhamento, tiers e UI (reconciliação)

Esta feature foi estendida além do escopo original (project-only). O modelo agora cobre:

### Escopo de usuário (user-scoped secrets)

Secrets deixam de ser exclusivamente por projeto: um secret pode ter `scope = 'project' | 'user'`
(`ProjectSecretMetadataEntity.scope`, default `project` para compatibilidade). Secrets de escopo
`user` são pessoais e utilizáveis por qualquer agente/script do usuário. A autorização de escopo
`user` usa `CurrentTenantContract` (membership do tenant) em vez do papel de projeto; escrita
(create/revoke) exige o entitlement `project_secrets`, leitura (list/reveal) exige apenas membership.

### Tiers Plus e Pro

O billing passa a semear dois planos pagos:
- **Plus** (`cloud_runs`) — execução na nuvem.
- **Pro** (`cloud_runs`, `webhooks`, `project_secrets`, `cloud_sharing`) — superset do Plus que
  gerencia secrets e habilita compartilhamento.

### Compartilhamento no tenant (resolve SEC-SPIKE-01)

`SecretShareEntity` + `SecretShareService` implementam compartilhamento **dentro do tenant**: só o
dono de um secret `user` compartilha com outro membro; o donatário revela pelo caminho auditado
(`revealById`, `shared: true`). Compartilhar/descompartilhar exigem `cloud_sharing`. Isso substitui a
investigação registrada como SEC-SPIKE-01 (compartilhamento sem git) pelo compartilhamento in-tenant.

### Injeção em runtime (reutilizável)

`SecretRuntimeResolverService` (desktop) resolve `${NOME}` no ambiente de execução na ordem
project → user → shared, puxando valores do cache local via `LinkVerificationService` sem logar. É o
análogo, para secrets Lilka, do `PluginMcpSecretResolverService` que já resolvia secrets de plugin.

### UI

Aba **Secrets** no Console (`SecretsTab`): lista mascarada, criar, revelar sob demanda, revogar,
lista "compartilhados comigo" e diálogo de compartilhamento — tier-gated por `useSubscription`.

### Novos requisitos rastreáveis

| Requirement ID | Descrição | Status |
| -------------- | --------- | ------ |
| SEC-17 | Secrets de escopo `user` são criáveis/reveláveis/revogáveis pelo dono, gated como o project scope | Done |
| SEC-18 | Plus concede `cloud_runs`; Pro é superset com `project_secrets` + `cloud_sharing` | Done |
| SEC-19 | Compartilhamento in-tenant: só o dono compartilha; donatário revela por caminho auditado; gated por `cloud_sharing` | Done |
| SEC-20 | Runtime injeta `${NOME}` (project→user→shared) sem renderizar/logar o valor | Done |
| SEC-21 | UI de gestão + compartilhamento, tier-gated, com lista mascarada e reveal sob demanda | Done |

---

## Fase 3: escopo `user-in-project` e precedência de resolução

### Contexto

Hoje existem `project` (equipe) e `user` (pessoal global). Falta um escopo intermediário: secrets
pessoais escopados a um projeto — cada usuário mantém um conjunto próprio de secrets **por projeto**
que participa. Além disso, a resolução em runtime precisa de uma precedência determinística entre os
três escopos.

### Decisões (confirmadas pelo usuário)

| Assumption / decisão | Escolha | Racional | Confirmado? |
| --------------------- | ------- | -------- | ----------- |
| Manter o escopo `user` global | Sim, os três coexistem | Usuário pediu 1=b (ambos) | y |
| Chave do `user_project` | `(scope, ownerId=userId, projectId, name)` reusando a coluna `projectId` | Evita migração de coluna nova; unicidade por usuário+projeto+nome | y |
| Precedência de runtime | project → user_project → user | Governança da equipe vence; pessoal-no-projeto acima do global | y |
| Sobrescrita de nome | Secret de projeto sobrescreve o pessoal de mesmo nome | Governança da equipe prevalece (decisão registrada) | y |
| Autorização de escrita `user_project` | O próprio usuário (qualquer membro do projeto), não exige Manager | Usuário pediu 3=a | y |
| Autorização de leitura de membership | Ser membro do projeto basta para gerenciar os próprios secrets nele | Consistente com AD-001/AD-002 | y |

**Open questions:** none.

### User Stories

#### P1: Usuário mantém secrets pessoais por projeto ⭐ MVP

**User Story**: As a membro de um projeto, I want manter meus próprios secrets dentro daquele
projeto so that eu use credenciais pessoais isoladas por projeto sem misturá-las com as globais nem
com as da equipe.

**Acceptance Criteria**:

1. WHERE o usuário é membro do projeto, WHEN ele cria um secret de escopo `user_project` THEN the system SHALL armazená-lo chaveado por `(userId, projectId, name)` no vault cloud.  <!-- optional-feature + event -->
2. WHEN um usuário lista seus secrets `user_project` de um projeto THEN the system SHALL retornar apenas os secrets daquele par (usuário, projeto), mascarados.  <!-- event-driven -->
3. IF um usuário tenta ler um secret `user_project` de outro usuário no mesmo projeto THEN the system SHALL negar e não retornar o plaintext.  <!-- unwanted-behavior -->
4. WHEN o mesmo nome de secret `user_project` é criado por um usuário em dois projetos distintos THEN the system SHALL manter os dois secrets independentes.  <!-- event-driven -->

**Independent Test**: dois membros do mesmo projeto criam secrets `user_project` de mesmo nome; cada um só vê o seu; um mesmo usuário cria o mesmo nome em dois projetos e ambos coexistem.

#### P1: Autorização por membership, não por papel ⭐ MVP

**User Story**: As a Non-Manager membro de um projeto, I want gerenciar meus próprios secrets
`user_project` so that eu não dependa de um Manager para minhas credenciais pessoais.

**Acceptance Criteria**:

1. WHERE o chamador é membro do projeto, WHEN ele cria/revoga um secret `user_project` próprio THEN the system SHALL autorizar pela membership do projeto sem exigir o papel de Manager.  <!-- optional-feature + event -->
2. IF um não-membro solicita qualquer operação de secret `user_project` naquele projeto THEN the system SHALL negar.  <!-- unwanted-behavior -->
3. WHERE o tenant não possui o entitlement `project_secrets` the system SHALL bloquear a escrita (create/revoke) mas preservar a leitura (list/reveal).  <!-- optional-feature / state -->

**Independent Test**: um Non-Manager cria/revela/revoga o seu `user_project`; um não-membro é negado; num tenant sem `project_secrets` a escrita é bloqueada e a leitura preservada.

#### P1: Precedência de resolução em runtime ⭐ MVP

**User Story**: As an agent/script rodando num projeto, I want que `${NOME}` resolva na ordem
project → user_project → user so that a governança da equipe prevaleça e o pessoal preencha o que a
equipe não define.

**Acceptance Criteria**:

1. WHERE existe um secret de projeto e um `user_project` com o mesmo nome, WHEN o runtime resolve `${NOME}` THEN the system SHALL injetar o valor do secret de projeto.  <!-- optional-feature + event -->
2. WHERE não existe secret de projeto com o nome mas existe um `user_project`, WHEN o runtime resolve `${NOME}` THEN the system SHALL injetar o valor do `user_project`.  <!-- optional-feature + event -->
3. WHERE não existe project nem `user_project` com o nome mas existe um `user` global, WHEN o runtime resolve `${NOME}` THEN the system SHALL injetar o valor do `user` global.  <!-- optional-feature + event -->
4. WHEN o runtime injeta qualquer valor resolvido THEN the system SHALL não renderizá-lo na UI nem gravá-lo em log.  <!-- event-driven -->

**Independent Test**: com o mesmo `${NOME}` definido nos três escopos, o runtime injeta o do projeto; removendo-o, injeta o `user_project`; removendo esse, injeta o `user` global; nenhum valor aparece em log.

#### P2: UI de secrets pessoais por projeto

**User Story**: As a membro, I want ver e gerenciar meus secrets pessoais do projeto atual na UI
so that eu os administre separados dos globais e dos da equipe.

**Acceptance Criteria**:

1. WHERE há um projeto ativo no contexto, WHEN a aba Secrets é exibida THEN the system SHALL apresentar uma seção "Pessoais neste projeto" além das seções de projeto e pessoais globais.  <!-- optional-feature + event -->
2. WHEN o usuário cria/revela/revoga um secret na seção "Pessoais neste projeto" THEN the system SHALL operar sobre o escopo `user_project` daquele projeto.  <!-- event-driven -->

**Independent Test**: dentro de um projeto, a aba mostra as três seções e as ações da seção pessoal-no-projeto chamam as procedures de `user_project`.

### Edge Cases

- IF o `projectId` de contexto está ausente para uma operação `user_project` THEN the system SHALL rejeitar a operação (o escopo exige um projeto).  <!-- unwanted-behavior -->
- WHEN o usuário perde a membership do projeto THEN the system SHALL negar o acesso aos seus secrets `user_project` daquele projeto no próximo request e fazer evict do cache local.  <!-- event-driven -->

### Novos requisitos rastreáveis

| Requirement ID | Story | Status |
| -------------- | ----- | ------ |
| SEC-22 | P1: mantém secrets por projeto (chave composta userId+projectId+name) | Done |
| SEC-23 | P1: isolamento entre usuários no mesmo projeto (sem plaintext cruzado) | Done |
| SEC-24 | P1: independência do mesmo nome entre projetos | Done |
| SEC-25 | P1: autorização por membership, sem exigir Manager | Done |
| SEC-26 | P1: gating de escrita por `project_secrets`, leitura preservada | Done |
| SEC-27 | P1: precedência de resolução project → user_project → user | Done |
| SEC-28 | P1: injeção sem renderizar/logar valor (reafirma SEC-20 no novo escopo) | Done |
| SEC-29 | Edge: `projectId` ausente rejeita operação `user_project` | Done |
| SEC-30 | Edge: perda de membership nega e faz evict do cache | Done |
| SEC-31 | P2: UI com seção "Pessoais neste projeto" tier-gated | Done |
