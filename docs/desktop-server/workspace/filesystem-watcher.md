# Filesystem Watcher

## 1. Propósito

Gerencia **watchers** de pastas — subscriptions tRPC para eventos de mudança (create/change/delete) em paths do projeto.

## 2. Entidades principais

**`FilesystemWatcherEntity`** (`filesystem-watcher/domain/entities/filesystem-watcher.entity.ts`):

- `id`, `projectId`, `path`, `recursive`
- Configuração de debounce/filtros
- Estado ativo/inativo

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryWatchers` | Query | Lista watchers |
| `queryWatcherById` | Query | Detalhe |
| `createWatcher` | Mutation | Cria watcher |
| `updateWatcher` | Mutation | Atualiza |
| `deleteWatcher` | Mutation | Remove |
| `subscribeFolderChanges` | Subscription | Stream de eventos de pasta |

## 4. Fluxos de execução

1. Cliente registra watcher para path do workspace.
2. Adapter OS (chokidar/similar) emite eventos normalizados.
3. Subscription entrega eventos ao cliente para refresh de UI ou triggers.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Filesystem | paths validados |
| Projects | escopo |
| Client workspace-files | consumidor principal |

## 6. Arquivos-chave

- `src/server/lilka/filesystem-watcher/filesystem-watcher.module.ts`
- `src/server/lilka/filesystem-watcher/inbound/routers/filesystem-watcher.router.ts`
- `src/server/lilka/filesystem-watcher/domain/entities/filesystem-watcher.entity.ts`
