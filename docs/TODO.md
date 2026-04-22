# TODO — trabalho pendente da wave de destrave de backend

Última atualização: 2026-04-22.

Origem: wave de 2026-04-21 que destravou as 18 features pendentes de backend
(commits `a63aafbc` → `00981653` na branch `dev`). 18/18 entregues + 8 review
findings aplicados. O que segue é o que **conscientemente** ficou de fora
porque é escopo de epic dedicado, não hardening.

## Epics maiores (precisam de roadmap próprio)

### E1 — Scout background scheduler

- **Estado atual**: classificação roda on-demand em `listFolderEnriched`
  (regex → LLM fallback).
- **Gap**: Tier-0 2026-04-21 pediu execução em background por padrão. Hoje
  depende do usuário abrir a pasta.
- **O que falta**:
  - Worker (BullMQ ou `node-cron`) que varre paths watched em intervalo fixo
  - Fila de classificação persistente + backoff para falhas de LLM
  - Re-classify-on-change via `chokidar` ou equivalente
  - Priorização (pastas visualizadas recentemente primeiro)
- **Pré-requisitos**: decidir worker runtime (mesmo processo? worker thread?
  processo filho?). Afeta `scout-classifier.adapter.ts`,
  `list-folder-enriched.use-case.ts`, novo `scout-scheduler.service.ts`.

### E2 — Attachments multimodal ao AI

- **Estado atual**: `attachmentRouter.uploadAttachment` persiste arquivos em
  `~/.lilka/attachments/<uuid>/<name>`, metadata carregada no
  `ConversationMessage.attachments`, UI renderiza chips na bubble do
  usuário.
- **Gap**: o stream de IA não consome os bytes. Modelo vê só o texto.
- **O que falta**:
  - Mudar `ConversationDto.Message.content: string` para
    `Array<{ type: 'text'|'image'|'file', ... }>` (breaking change amplo)
  - Atualizar `streamForAgent` / `streamForAgency` para mapear attachments
    para `ModelMessage` parts (Vercel AI SDK já suporta nativamente em
    `generateText`/`streamText`)
  - Migration de `ConversationEntity.messages` (simple-json) para o formato
    novo + reader compatível com rows antigas
  - UI: `UserMsg` e `AgentMsg` precisam render parts multimodal (imagem
    inline, preview de PDF, etc)
- **Cuidado**: toca literalmente todas as páginas que exibem conversa.
  Playground, SharedConversationPage, MessagesList, etc. Fazer com flag.

### E3 — Stripe (checkout + webhook)

- **Estado atual**: metering interno funciona (TaskEntity tem
  tokens/cost/duration; QueryPlanQuotaUseCase agrega por mês e compara
  com PLAN_LIMITS). UserProfileEntity tem `plan: free|pro|team`.
- **Gap**: não há pagamento real. `plan` é editável só em SQL direto.
- **O que falta**:
  - Stripe SDK + chaves (test/prod) em `EnvAdapter`
  - Endpoints: `billingRouter.createCheckoutSession`,
    `billingRouter.cancelSubscription`
  - Webhook handler (`POST /webhook/stripe`) fora do tRPC — precisa de
    endpoint HTTP raw no NestJS
  - Sincronização `plan` do UserProfile com estado da subscription
  - UI: botões de upgrade/downgrade na SettingsOverlay
  - Cenário cancelamento/dunning: downgrade para free ao término do período
- **Pré-requisito não-técnico**: conta Stripe, produtos/preços cadastrados,
  domínio para webhook (não funciona em localhost sem ngrok/stripe-cli).

## Melhorias in-code documentadas

### Multi-tenant scoping

- `TaskEntity.userProfileId` já existe (wave 2026-04-21) mas rows legacy
  têm null. `QueryPlanQuotaUseCase` trata null como "do perfil corrente"
  (ver JSDoc do use case).
- **Quando multi-user chegar**: script de backfill que mapeia rows com
  null para o dono correto, depois remover o fallback `IsNull()`.
- `AgentUsageCard` → `taskRouter.queryAgentUsage` também não filtra por
  userProfileId. Adicionar junto.
- `AttachmentEntity` também não tem userProfileId — anexar o campo e
  popular via o mesmo padrão.

### Tokens de usage

- `finishChunk.usage` é lido em `ExecuteTaskUseCase.accumulateUsage`, mas
  o shape da Vercel AI SDK mudou entre versões. Verificar cobertura de
  `inputTokens`/`outputTokens` vs `promptTokens`/`completionTokens` em
  providers específicos (Anthropic, OpenAI, openrouter).
- Custo não é calculado: `costUsd` fica null até termos tabela de preços
  por modelo (novo campo `ModelEntity.pricePerMTokensIn/Out`).

### Share link

- `forkFromShare` tem cap de 10 forks por share. Para uso público real,
  adicionar rate limit por IP (não só por share).
- `resolveShareLink` retorna JSON do snapshot em uma query — para
  conversas longas isso fica caro. Paginar quando messagesSnapshot > 100.

### Zod refinements

- `LilkaPackageSchema.superRefine` agora short-circuita. Mesma refatoração
  vale pensar para outros schemas compostos (`ConversationDto.Message`
  com attachments por ex).

### Scout cursor

- `ScoutCursorEntity.path` é string livre — duas pastas com o mesmo path
  de dois workspaces compartilhariam cursor. OK em single-user; quando
  multi-tenant chegar, adicionar `userProfileId` e compor a unique key.

## Pendências de conformidade arquitetural

### PA1 — `ImportPackageUseCase` ainda cruza módulos no domain

- **Estado atual**: `src/server/lilka/packages/domain/use-cases/import-package.use-case.ts`
  importa **e instancia** entidades TypeORM de 5 módulos externos
  (`AgencyEntity`, `AgentEntity`, `AgentToolPermissionEntity`,
  `CommandEntity`, `SkillEntity`, `SkillFileEntity`, `SkillGroupEntity`,
  `StepEntity`). O contract `PackageImportMapperContract` e o mapper
  `PackageImportMapper` também importam essas entidades.
- **Violação**: spec `monorepo-architecture` — "Cross-module direct
  imports — forbidden. Go through port + adapter." Apenas outbound
  adapters podem cruzar módulos; use-cases de domínio não.
- **Por que foi deferido**: wave 2026-04-21 destravou a fase export-*
  (3 use-cases + 3 contracts + 3 mappers + repo projection para
  `AgencyExportView`/`AgentExportView`/`SkillExportView`/`StepExportView`/
  `CommandExportView`). O fix completo de import-package é estimado
  em ~12-17 arquivos (5 contratos novos + 5 adapters novos + use-case +
  module + exports upstream) e excede o threshold pragmático de escopo.
- **O que falta**:
  - Criar contratos em `packages/domain/contracts/`:
    `agent-importer.contract.ts`, `skill-importer.contract.ts`,
    `command-importer.contract.ts`, `step-importer.contract.ts`,
    `agency-importer.contract.ts` — todos abstract classes, com métodos
    que retornam apenas `{ id: string }` (sem entidades vazando).
  - Criar adapters concretos em `packages/outbound/adapters/`
    (`agent-importer.adapter.ts` etc). Cada adapter injeta o
    repositório do módulo dono (e.g. `AgentsRepository`) e cria a
    entity lá dentro. Adapters podem cruzar módulos.
  - Verificar se os módulos upstream (`AgentsModule`, `SkillsModule`,
    `CommandsModule`, `StepsModule`, `AgenciesModule`) já exportam
    seus repositórios no array `exports:`. Se não, expor.
  - Registrar os adapters como providers em `packages.module.ts` via
    `{ provide: ContractToken, useClass: AdapterImpl }`.
  - Reescrever `import-package.use-case.ts` para chamar
    `this.agentImporter.createAgent(...)` etc, recebendo apenas IDs.
    Remover todos os imports de `*Entity` e `manager.getRepository`
    do use-case (transação passa a ser coordenada via `DataSource`
    compartilhado entre adapters, ou cada adapter recebe o `manager`
    como parâmetro — avaliar na implementação).
  - Aplicar o mesmo refactor ao `PackageImportMapperContract` (hoje
    declara `Partial<AgentEntity>`, `Partial<SkillEntity>` etc nos
    retornos) — passar a declarar tipos `*ImportPayload` próprios do
    domínio, sem `*Entity`.
- **Don'ts**:
  - Não introduzir `forwardRef()`.
  - Não mudar a assinatura pública de `ImportPackageUseCase.execute(pkg)`
    nem do `PackageAdapter.importPackage(json)` — tRPC routes dependem
    disso.
- **Como verificar**:
  `grep -rn "from '@/server/lilka/\(agents\|skills\|commands\|steps\|agencies\)/domain/entities" src/server/lilka/packages/domain/`
  — zero matches ao final. Restante da cadeia (repo, outbound adapters)
  é permitido pela spec.

## Processo

- Nenhum finding aberto no momento — o review do wave 2026-04-21 foi
  integralmente endereçado em `00981653` ou promovido para esta lista.
- Novo review recomendado antes de iniciar qualquer um dos 3 epics (E1-E3)
  — o diff de cada um é grande o bastante para merecer pass independente.
