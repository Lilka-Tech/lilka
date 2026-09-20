# Agencies

## 1. Propósito

Gerencia **agencies** — workflows multi-agente modelados como grafos de steps. Contém participantes (agentes), variáveis, regras e steps com entrypoint explícito. Agencies com `behaviorKey` são owned por System Behaviors e ocultas do Workshop.

Semântica de execução (roteamento, quality gates, paralelo): [workflow-model.md](workflow-model.md).

## 2. Entidades principais

**`AgencyEntity`** (`agencies/domain/entities/agency.entity.ts`):

- `id`, `name`, `description`
- `projectId` — projeto dono (**nullable** — agencies de sistema/seed podem não ter projeto)
- `entryStepId` — entrypoint explícito do grafo para execução de tasks
- `behaviorKey` — marca agencies de sistema (ex.: behaviors agency-backed)
- `outputPath`, `outputFormat` — artefatos de saída do workflow
- `parentAgencyId` — hierarquia (sub-agencies)
- Participantes, variáveis, regras de roteamento (JSON/schema no domínio)
- Relação com `StepEntity` (steps do grafo)
- Versões via `AgencyVersionEntity` (módulo agency-versions)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryAgencies` | Query | Lista agencies (exclui behavior-owned) |
| `queryAgenciesByProject` | Query | Lista por projeto |
| `queryAgencyById` | Query | Detalhe de uma agency |
| `queryAgenciesByIds` | Query | Batch por IDs |
| `createAgency` | Mutation | Cria agency |
| `updateAgency` | Mutation | Atualiza (bloqueado se `behaviorKey`) |
| `deleteAgency` | Mutation | Remove agency |
| `copyAgencyToProject` | Mutation | Copia para outro projeto |
| `importMarketplacePackage` | Mutation | Importa pacote do marketplace (agency + artefatos) |

No client: `trpc.agencyRouter.*`

## 4. Fluxos de execução

1. **Design no Workshop** — usuário edita grafo em `/projects/:id/harness/workshop/agencies`; steps via `StepsModule`.
2. **Execução de task** — `TasksModule`/`ExecuteTaskUseCase` percorre steps a partir de `entryStepId`, delegando geração a `MessagesModule`.
3. **Import marketplace** — `ImportMarketplacePackageUseCase` valida pacote, cria agency local e registra instalação no `marketplace-catalog`.
4. **Seed de sistema** — `SystemAgenciesSeed` cria agencies canônicas no bootstrap.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Steps | nós do grafo de execução |
| Tasks | execução de workflows |
| Agents | participantes por step |
| Agency Versions | snapshot/versionamento |
| Marketplace Catalog | instalações importadas |
| System Behaviors | agencies owned (`behaviorKey`) |
| Projects | escopo e links |

## 6. Arquivos-chave

- `src/server/lilka/agencies/agencies.module.ts`
- `src/server/lilka/agencies/inbound/routers/agency.router.ts`
- `src/server/lilka/agencies/domain/entities/agency.entity.ts`
- `src/server/lilka/agencies/domain/use-cases/`
- `src/server/lilka/agencies/outbound/seed/system-agencies.seed.ts`
