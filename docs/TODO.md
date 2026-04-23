# TODO — trabalho pendente da wave de destrave de backend

Última atualização: 2026-04-23.

Origem: wave de 2026-04-21 que destravou as 18 features pendentes de backend
(commits `a63aafbc` → `00981653` na branch `dev`). 18/18 entregues + 8 review
findings aplicados. O que segue é o que **conscientemente** ficou de fora
porque é escopo de epic dedicado, não hardening.

## Resolvido na wave 2026-04-23 (polish + seed + ADR)

Spec: `docs/specs/2026-04-23-lilka-100-polish-design.md`.
Plan: `docs/plans/2026-04-23-lilka-100-polish.md`.

- **Fase 0** — WIP de monorepo-architecture commitado em 3 commits
  lógicos (isolation / cleanup / tooling) nos hashes `81d9959a`,
  `5f1ba275`, `caea26f8`. Inclui fix de 45 testes órfãos/desatualizados.
- **Fase 1** — Seed script demo-ready (`bun run seed`) em `fbbd84d2`.
  1 seller, 4 skills, 5 agents, 2 agencies, 6 listings. Idempotente.
- **Fase 2** — Sidebar Cowork (`PlacesRail`) com identidade visual
  Lilka em `b4539d1e`. `EmptyState` canônico em `components/ui/` +
  aplicações em Marketplace e Agências em `2555a6e7`.
- **Fase 3** — ADR-0001 formalizando a separação Cowork vs Code em
  `docs/adr/0001-cowork-vs-code-separados.md`.

Limitações conhecidas documentadas no seed commit (`fbbd84d2`):
UserProfile é singleton no domain atual, `plan` não é mutável via
use-case existente (demo default é `free`), e skills seedam só
metadados (conteúdo via SkillFileSync service).

Fora desta wave (mantido neste backlog): E1 Scout scheduler, E2
Attachments multimodal, E3 Stripe checkout. Seguem abaixo.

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

_(Nenhuma. PA1 foi resolvido.)_

### ✅ PA1 — `ImportPackageUseCase` (resolvido 2026-04-22)

O use-case foi isolado do domínio: cria 5 contratos abstratos
(`skill-importer`, `agent-importer`, `command-importer`, `step-importer`,
`agency-importer`) em `packages/domain/contracts/` + 5 adapters em
`packages/outbound/adapters/`. O mapper obsoleto
(`PackageImportMapperContract` + `PackageImportMapper`) foi removido —
cada adapter encapsula sua própria construção de entidade.

Transação atômica preservada via novo type alias `TransactionContext`
(= `EntityManager`) em `domain/contracts/transaction-context.type.ts`.
`DataSource.transaction(fn)` abre o scope no use-case; o `ctx` viaja
como parâmetro de cada método dos contratos; rollback automático em
throw.

Nenhum `forwardRef()`. Nenhum módulo upstream precisou exportar
repositórios (adapters usam `ctx.getRepository(Entity)` diretamente —
padrão permitido porque adapters vivem em outbound). Net: +93 / -266
linhas (refactor enxugou o use-case significativamente).

Verificação (passou):
`grep -rn "from '@/server/lilka/\(agents\|skills\|commands\|steps\|agencies\|models\|tools\)/domain/entities" src/server/lilka/packages/domain/use-cases`
— zero matches.

## Processo

- Nenhum finding aberto no momento — o review do wave 2026-04-21 foi
  integralmente endereçado em `00981653` ou promovido para esta lista.
- Novo review recomendado antes de iniciar qualquer um dos 3 epics (E1-E3)
  — o diff de cada um é grande o bastante para merecer pass independente.
