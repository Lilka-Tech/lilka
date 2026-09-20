# Git Status

## 1. Propósito

Expõe **estado Git** do workspace — branch atual, status por repositório, overview por projeto e listagem de branches. Read-only via libgit2/git CLI adapters.

## 2. Entidades principais

**`GitStatusEntity`** — cache opcional de status; respostas principais são DTOs (`StatusResponse`, `ProjectGitOverviewResponse`).

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryCurrentBranch` | Query | Branch ativa em path |
| `queryGitStatus` | Query | Status porcelain em path |
| `queryWorkspaceGitStatus` | Query | Status do workspace selecionado |
| `queryProjectGitOverview` | Query | Overview multi-repo do projeto |
| `queryRepositoryBranches` | Query | Branches de um repositório |

## 4. Fluxos de execução

1. UI de projetos/worktrees consulta overview ao abrir workspace.
2. Tools Git (`git_status`, etc.) usam os mesmos use-cases.
3. Harness reconciliation consulta estado para eventos Git.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Projects | `syncProjectGitOrigins`, origens |
| Worktrees | status por worktree |
| Tools | ferramentas git operacionais |
| Harness | eventos e reconciliação |

## 6. Arquivos-chave

- `src/server/lilka/git-status/git-status.module.ts`
- `src/server/lilka/git-status/inbound/routers/git-status.router.ts`
- `src/server/lilka/git-status/domain/use-cases/`
