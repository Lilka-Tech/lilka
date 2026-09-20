# Projects

## 1. Propósito

**Aggregate root** do workspace Lilka — projetos agrupam agents, agencies, conversas, skills, tools, triggers, Knowledge Labs, workspace Git e sync remoto. Snapshots exportam/importam estado completo do projeto.

## 2. Entidades principais

- **`ProjectEntity`** — `id`, `name`, `description`, paths, configuração
- **`ProjectWorkspaceEntity`** — seleção de workspace/worktree ativo
- **`ProjectSyncMappingEntity`** — vínculo com projeto cloud (`remoteId`, `remoteVersion`)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryProjects` | Query | Lista projetos |
| `queryProjectById` | Query | Detalhe |
| `createProject` | Mutation | Cria (inclui default Knowledge Lab) |
| `updateProject` | Mutation | Atualiza metadados |
| `deleteProject` | Mutation | Remove com política de deleção |
| `linkAgent` / `unlinkAgent` | Mutation | Vincula agente ao projeto |
| `linkAgency` / `unlinkAgency` | Mutation | Vincula agency |
| `addConversation` / `removeConversation` | Mutation | Gerencia conversas |
| `buildProjectSnapshot` | Query | Exporta snapshot JSON |
| `applyProjectSnapshot` | Mutation | Importa snapshot |
| `getProjectSyncState` | Query | Estado de sync cloud |
| `linkProjectToRemote` | Mutation | Associa remoteId |
| `importRemoteProjects` | Mutation | Importa projetos da cloud API |
| `saveRemoteProjects` | Mutation | Persiste seleção remota |
| `queryProjectProviders` | Query | Providers do projeto |
| `queryProjectMcps` | Query | MCPs do projeto |
| `syncProjectGitOrigins` | Mutation | Sincroniza origens Git |
| `updateProjectGitOrigins` | Mutation | Atualiza origens |
| `cloneProjectGitOrigins` | Mutation | Clona origens para path pai |

## 4. Fluxos de execução

1. **Criação** — `CreateProjectUseCase` cria projeto + default Knowledge Lab via `EnsureProjectDefaultKnowledgeLabService`.
2. **Snapshot** — `BuildProjectSnapshotUseCase` serializa agents, agencies, skills, tools, triggers, etc.
3. **Cloud sync** — `ImportRemoteProjectsUseCase` / `linkProjectToRemote` integram com Cloud API `projects`.
4. **Deleção** — `ProjectDeletionPolicy` cascata ou bloqueia conforme dependências.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agents, Agencies, Conversations | links M:N |
| Knowledge Labs | default lab por projeto |
| Harness | estado Git do projeto |
| Worktrees | workspace selection |
| Cloud API Projects | sync bidirecional |
| Marketplace Catalog | instalações scoped |

## 6. Arquivos-chave

- `src/server/lilka/projects/projects.module.ts`
- `src/server/lilka/projects/inbound/routers/project.router.ts`
- `src/server/lilka/projects/domain/entities/project.entity.ts`
- `src/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case.ts`
- `src/server/lilka/projects/domain/services/project-deletion-policy.ts`
