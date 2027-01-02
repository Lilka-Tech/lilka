# Profiling — Erro ao rodar `bun run start:dev`

## Evidências coletadas

Log de falha em `temp/start-dev.log` (execução de `bun run start:dev` em 2026-12-26 20:05):

1. **Erro fatal no servidor Lilka (`[0]`, `src/server/lilka/main.ts`):**
   - `TypeOrmModule` falha em loop (`Unable to connect to the database. Retrying (1)... (2)... (3)...`) com:
     ```
     Error: DIAGNOSTIC_STORAGE_SCHEMA_CHANGED
         at <anonymous> (src/server/lilka/messages/journal/application/services/diagnostic-storage-budget.ts:111:71)
         at async <anonymous> (src/server/shared/helpers/sqlite-write-coordinator.helper.ts:212:32)
     ```
   - Como o servidor na porta `3000` nunca fica pronto, `[5]` (`wait-for-dev-server.ts`) aguarda indefinidamente e o frontend/Electron nunca sobem.

2. **Erro de dependency scan no Vite do `coding-agents/ui` (`[3]`):**
   - `development-commands.json` executa `bunx vite --config src/server/apps/coding-agents/ui/vite.config.ts` a partir da raiz do monorepo.
   - `src/server/apps/coding-agents/ui/vite.config.ts` não define `root`, então o Vite 8 da raiz assume `root = process.cwd()`, varre `src/client/lilka` e falha no pre-bundling com dezenas de imports `@/client/lilka/...` não resolvidos, além de warnings de depreciação por misturar Vite 8 (raiz) com `@vitejs/plugin-react@4.3.4` (do subpacote `coding-agents/ui`).

3. **Restart espúrio do supervisor no boot (`[0]`):**
   - `[lilka-supervisor] source changed; restarting fresh runtime` dispara logo no início do `start:dev`.
   - `src/infrastructure/tooling/supervise-lilka-server.mjs` observa `src/server` recursivamente sem ignorar `node_modules` ou `dist`, então escritas de cache do Vite em `src/server/apps/coding-agents/ui/node_modules/.vite` reiniciam o servidor Lilka durante a inicialização.

## Causa raiz detalhada do erro fatal

- O commit `736973956` (`feat(oauth,acp,messages): multi-account OAuth/ACP profiles...`) adicionou a coluna `credentialId?: string | null` em `ExecutionModelCallEntity` (`src/server/lilka/messages/journal/domain/entities/execution-model-call.entity.ts`).
- No boot de bancos SQLite já existentes (`~/.config/lilkatech/lilka/lilka.db`), `initializeLilkaDataSource` (`src/server/lilka/bootstrap/initialize-lilka-data-source.ts`) executa em sequência:
  1. `ensureAdditiveSqliteSchema(dataSource)`: adiciona não-destrutivamente colunas novas via `ALTER TABLE ... ADD COLUMN`. No banco local, `"credentialId" varchar` já foi adicionada a `execution_model_call_entity`.
  2. `migrateDiagnosticStorageBudget(dataSource)`: lê `PRAGMA table_info` das tabelas de diagnóstico (`execution_trace_entity`, `execution_model_call_entity`, `trace_event_entity`, `response_part_batch_entity`, `context_snapshot_entity`, `context_snapshot_body_entity`), gera `columnSignature = JSON.stringify({ columns, fixed })` e compara com `diagnostic_storage_accounted_table`.
- Inspecionando `~/.config/lilkatech/lilka/lilka.db` (somente leitura):
  - `diagnostic_storage_accounted_table` guarda para `execution_model_call_entity`:
    `columns: ["idempotencyKey","phase","providerKind","modelId","requestSnapshotId","activeCheckpointId","usage"]` (sem `credentialId`).
  - `PRAGMA table_info(execution_model_call_entity)` já contém `"credentialId:varchar"`.
  - A linha 111 de `diagnostic-storage-budget.ts` faz `if (accounted && accounted.columnSignature !== signature) throw Error('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED')`, sem reconciliar evoluções aditivas de schema.
- O antigo helper específico `reconcileCanonicalTranscriptBudget` havia sido removido no commit `19e125d54`, deixando uma contradição arquitetural: `ensureAdditiveSqliteSchema` permite adicionar colunas em entidades existentes, mas `migrateDiagnosticStorageBudget` quebra o boot sempre que uma coluna é adicionada a qualquer uma das 6 tabelas de diagnóstico (tanto no `start:dev` quanto em upgrades do app desktop instalado).

## Arquivos e blast radius

- `src/server/lilka/messages/journal/application/services/diagnostic-storage-budget.ts` — lógica de orçamento lógico, triggers SQLite e assinatura de schema.
- `src/server/lilka/bootstrap/initialize-lilka-data-source.ts` — único chamador de produção de `migrateDiagnosticStorageBudget`.
- `src/infrastructure/tooling/development-commands.json` — definição do comando `start:dev`.
- `src/infrastructure/tooling/supervise-lilka-server.mjs` — watcher recursivo de `src/server`.
- Testes relacionados:
  - `test/integration/server/lilka/promoted-from-unit/bootstrap/initialize-lilka-data-source.integration.test.ts`
  - `test/unit/server/lilka/modules/execution-traces/domain/services/execution-trace.service.test.ts`
  - `test/integration/server/lilka/promoted-from-unit/messages/generate-conversation-committed-prefix.integration.test.ts`
  - `test/unit/client/lilka/electron/config-smoke.test.ts`
