# Roles & Permissions Specification

## Problem Statement

Um projeto Lilka pode ser compartilhado entre pessoas, mas não há hoje um modelo de autorização que controle quem convida membros, edita config do projeto e vê/gerencia secrets. Sem isso, não é seguro habilitar secrets (feature #2) nem colaboração. Precisamos de um modelo mínimo e resiliente, válido tanto na nuvem quanto localmente.

## Goals

- [ ] Um projeto tem exatamente dois papéis (Manager, Non-Manager) com fronteiras de permissão claras e testáveis.
- [ ] Permissões sensíveis (convite, alteração de papel, config, secrets) são negadas a Non-Manager em 100% das tentativas.
- [ ] O papel efetivo governa ações locais e cloud a partir da mesma fonte (membership do projeto).

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Papel "Criador"/owner distinto e transferência de ownership | Simplificação do MVP; Manager cobre o caso |
| Papéis custom definidos pelo usuário | Complexidade de editor/validação de privilégio; futuro |
| Granularidade por recurso (code:write vs docs:write) | Não requerido; Manager edita tudo, Non-Manager também edita conteúdo |
| Invalidação de sessão / push de rebaixamento em tempo real | Enforcement na requisição é suficiente (AD-002) |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Onde vive o papel | No membership projeto↔usuário (contexto cloud/tenancy) | Mesma pessoa pode ter papéis diferentes por projeto | y |
| Non-Manager pode editar código/docs | Sim | Colaboração de conteúdo é o caso comum; restrição é só sobre convites/secrets/config/papéis | y |
| Momento do enforcement | Na execução da ação (sem tempo real) | Resiliência e simplicidade (AD-002) | y |
| Papel default de quem cria | Manager | Criador precisa gerenciar o projeto | y |

**Open questions:** none — all resolved or logged above.

---

## User Stories

### P1: Manager gerencia papéis de membros ⭐ MVP

**User Story**: As a Manager, I want atribuir e alterar o papel de qualquer membro so that eu controle quem administra o projeto.

**Why P1**: É o núcleo do controle de acesso; sem ele nada mais é enforceável.

**Acceptance Criteria**:

1. WHEN um Manager altera o papel de um membro THEN the system SHALL persistir o novo papel no membership do projeto.  <!-- event-driven -->
2. IF um Non-Manager tenta alterar o papel de qualquer membro THEN the system SHALL rejeitar a ação com erro de autorização e não modificar nenhum papel.  <!-- unwanted-behavior -->
3. WHEN um projeto é criado THEN the system SHALL atribuir o papel Manager ao criador.  <!-- event-driven -->
4. The system SHALL permitir a um Manager promover um Non-Manager a Manager e rebaixar outro Manager a Non-Manager.  <!-- ubiquitous -->

**Independent Test**: Criar projeto (criador vira Manager), promover um Non-Manager, tentar a mesma promoção como Non-Manager e ver rejeição.

---

### P1: Fronteira de permissão para ações sensíveis ⭐ MVP

**User Story**: As a project, I want negar convites, config e secrets a Non-Managers so that dados sensíveis e administração fiquem protegidos.

**Why P1**: Define o que cada papel pode fazer; pré-requisito para secrets (#2).

**Acceptance Criteria**:

1. IF um Non-Manager tenta convidar ou remover um membro THEN the system SHALL rejeitar a ação com erro de autorização.  <!-- unwanted-behavior -->
2. IF um Non-Manager tenta ver ou gerenciar secrets THEN the system SHALL rejeitar a ação com erro de autorização.  <!-- unwanted-behavior -->
3. IF um Non-Manager tenta editar a config do projeto THEN the system SHALL rejeitar a ação com erro de autorização.  <!-- unwanted-behavior -->
4. WHEN um Manager convida um membro, edita config ou gerencia secrets THEN the system SHALL executar a ação.  <!-- event-driven -->

**Independent Test**: Como Non-Manager, tentar convite, config e leitura de secret — todos negados; como Manager, todos permitidos.

---

### P1: Enforcement na requisição ⭐ MVP

**User Story**: As a project, I want avaliar a permissão no momento da ação so that mudanças de papel tenham efeito imediato sem infraestrutura de tempo real.

**Why P1**: Garante que rebaixamento não deixe janela aberta; critério de aceite central da feature.

**Acceptance Criteria**:

1. WHEN um membro tem seu papel rebaixado de Manager para Non-Manager THEN the system SHALL negar a próxima ação sensível desse membro que exija papel Manager.  <!-- event-driven -->
2. The system SHALL avaliar o papel do autor no momento de cada ação sensível, não em um cache de sessão anterior.  <!-- ubiquitous -->

**Independent Test**: Abrir sessão como Manager, rebaixar via outra sessão, tentar alterar secret/convite e observar rejeição sem novo login.

---

### P2: Enforcement local espelha o papel do projeto

**User Story**: As a desktop user, I want que ações locais sensíveis respeitem meu papel no projeto so that a segurança valha também offline/local.

**Why P2**: Importante para secrets locais, mas depende da verificação de vínculo (#2/AD-004).

**Acceptance Criteria**:

1. WHEN um projeto Pro é aberto no desktop THEN the system SHALL resolver o papel efetivo do usuário a partir do vínculo do projeto.  <!-- event-driven -->
2. WHILE o usuário é Non-Manager no projeto the system SHALL negar acesso local a secrets.  <!-- state-driven -->

**Independent Test**: Abrir projeto como Non-Manager no desktop e confirmar que a seção de secrets local é inacessível.

---

## Edge Cases

- IF a resolução do papel do usuário falha (vínculo indisponível) THEN the system SHALL tratar o usuário como sem permissão sensível (fail-closed).  <!-- unwanted-behavior -->
- IF um Manager tenta se rebaixar sendo o único Manager THEN the system SHALL rejeitar para não deixar o projeto sem administrador.  <!-- unwanted-behavior -->
- WHEN um membro é removido do projeto THEN the system SHALL revogar o papel e o acesso associado.  <!-- event-driven -->

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| ROLE-01 | P1: Gerenciar papéis | Execute | Done (T3, T8) |
| ROLE-02 | P1: Gerenciar papéis | Execute | Done (T5) |
| ROLE-03 | P1: Gerenciar papéis | Execute | Done (T4) |
| ROLE-04 | P1: Gerenciar papéis | Execute | Done (T5) |
| ROLE-05 | P1: Fronteira de permissão | Execute | Done (T1, T6) |
| ROLE-06 | P1: Fronteira de permissão | Execute | Done (T1, T6) |
| ROLE-07 | P1: Fronteira de permissão | Execute | Done (T1) |
| ROLE-08 | P1: Fronteira de permissão | Execute | Done (T1) |
| ROLE-09 | P1: Enforcement na requisição | Execute | Done (T2) |
| ROLE-10 | P1: Enforcement na requisição | Execute | Done (T2) |
| ROLE-11 | P2: Enforcement local | Execute | Deferred (secrets/desktop) |
| ROLE-12 | P2: Enforcement local | Execute | Deferred (secrets/desktop) |
| ROLE-13 | Edge: fail-closed | Execute | Done (T2) |
| ROLE-14 | Edge: último Manager | Execute | Done (T5) |
| ROLE-15 | Edge: remoção de membro | Execute | Done (T5) |

**Coverage:** 15 total, 13 verified in this feature, 2 deferred (ROLE-11, ROLE-12 — local/desktop enforcement is delivered by the secrets feature via link verification + local gating (SEC-08/09/12/13/16) plus desktop work; see design.md "local `lilka/projects` has no role/auth layer" risk row, out of scope here).

---

## Success Criteria

- [ ] 100% das ações sensíveis por Non-Manager são negadas.
- [ ] Rebaixamento tem efeito no próximo request sem novo login.
- [ ] Um projeto nunca fica sem ao menos um Manager.
