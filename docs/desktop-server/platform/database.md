# Database

## 1. Propósito

Infraestrutura **SQLite local** — integridade, WAL checkpoint e carregamento obrigatório da extensão **`sqlite-vec`** para busca vetorial de Knowledge Labs.

## 2. Entidades principais

Não define entidades de domínio — entidades são registradas por módulos via `TypeOrmModule.forFeature()`. Config global em `app.module.ts`:

- Path: `LILKA_DATABASE_PATH` ou `~/.lilka/lilka.db`
- WAL enabled, `synchronize` apenas DB novo; migrations versionadas otherwise

Serviços:

- **`SqliteIntegrityService`** — checks e manutenção
- **`SqliteVecExtensionService`** — load extension; falha loud se indisponível

## 3. Procedures tRPC

Nenhuma — módulo puramente de infraestrutura injetável.

## 4. Fluxos de execução

1. NestJS boot → TypeORM conecta SQLite.
2. `SqliteVecExtensionService` carrega binário nativo por plataforma.
3. Knowledge Labs cria/usar tabela virtual `vec0` (`knowledge_chunk_vec`).
4. Model/dimension change → reconciliation drop/recreate vector store.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Knowledge Labs | vector KNN |
| Todos os módulos | persistência TypeORM |
| Bootstrap | readiness via `DatabaseReadinessService` |

## 6. Arquivos-chave

- `src/server/lilka/database/database.module.ts`
- `src/server/lilka/database/sqlite-vec.service.ts`
- `src/server/lilka/database/sqlite-integrity.service.ts`
- `src/server/lilka/app.module.ts` — TypeORM config
