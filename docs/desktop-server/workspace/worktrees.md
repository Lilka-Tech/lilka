# Worktrees

## 1. Propósito

Gerencia **seleção de workspace Git** — worktrees gerenciados, lineages importados, workspace por owner (conversation/task) e diff de mudanças. Substitui modelo legado de workspace único.

## 2. Entidades principais

Tipos em `domain/workspace-selection.ts`:

- **`WorkspaceSelection`** — membro ativo (path, ref, tipo managed/project/imported)
- **`WorkspaceSelectionMember`** — entrada na lista de worktrees
- DTOs: `ImportedLineage`, `WorkspaceChanges`

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `legacyCleanupStatus` | Query | Status de migração legado |
| `listProjectWorktrees` | Query | Worktrees + selection do projeto |
| `listImportedLineages` | Query | Lineages importados |
| `openImportedLineage` | Mutation | Abre lineage como selection |
| `getOwnerWorkspace` | Query | Selection de conversation/task |
| `setProjectWorkspace` | Mutation | Define workspace padrão do projeto |
| `setOwnerWorkspace` | Mutation | Override por conversation/task |
| `createManagedWorktree` | Mutation | Cria worktree gerenciado |
| `createProjectWorktree` | Mutation | Cria worktree de projeto |
| `queryWorkspaceChanges` | Query | Diff/status da selection |
| `cleanupOrphan` | Mutation | Remove worktree órfão |

## 4. Fluxos de execução

1. Projeto define selection padrão; conversas/tasks podem override.
2. Tasks em execução usam worktree isolado para mudanças em branch dedicada.
3. `WorktreeMigrationSeed` migra workspaces legados no bootstrap.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tasks | execução isolada |
| Git Status | status por worktree |
| Projects | escopo |
| Knowledge Labs | ingestão de repository paths |
| Harness | repositório principal |

## 6. Arquivos-chave

- `src/server/lilka/worktrees/worktrees.module.ts`
- `src/server/lilka/worktrees/inbound/routers/worktree.router.ts`
- `src/server/lilka/worktrees/domain/services/worktree.service.ts`
- `src/server/lilka/worktrees/outbound/seed/worktree-migration.seed.ts`
