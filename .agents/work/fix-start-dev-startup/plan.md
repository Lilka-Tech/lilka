# Plano de Execução — Correção do erro ao rodar `bun run start:dev`

## Objetivo

Corrigir a falha de inicialização do `bun run start:dev` em bancos SQLite já existentes — causada pela incompatibilidade entre migração aditiva de colunas (`ensureAdditiveSqliteSchema`) e a verificação rígida de assinatura em `migrateDiagnosticStorageBudget` (`DIAGNOSTIC_STORAGE_SCHEMA_CHANGED`) — e corrigir os erros paralelos do Vite de `coding-agents/ui` e do watcher do supervisor durante o boot.

## Contexto e decisão técnica

No Lilka, bancos SQLite locais já existentes (`~/.config/lilkatech/lilka/lilka.db`) evoluem de forma não-destrutiva via `ensureAdditiveSqliteSchema` (`ALTER TABLE ... ADD COLUMN`), evitando reconstrução de tabelas e preservando triggers SQLite. Em seguida, `migrateDiagnosticStorageBudget` instala triggers de contabilização lógica de bytes/linhas nas tabelas de diagnóstico e armazena o `columnSignature` em `diagnostic_storage_accounted_table`.

Quando uma entidade de diagnóstico ganha uma nova coluna (como `ExecutionModelCallEntity.credentialId` no commit `736973956`), `migrateDiagnosticStorageBudget` hoje falha com `DIAGNOSTIC_STORAGE_SCHEMA_CHANGED`, bloqueando tanto o `start:dev` quanto upgrades do app instalado. A solução correta é reconciliar automaticamente evoluções **estritamente aditivas** dentro da mesma transação serializada, mantendo comportamento **fail-closed** (`DIAGNOSTIC_STORAGE_SCHEMA_CHANGED`) para deriva destrutiva (colunas removidas/renomeadas) ou metadados corrompidos.

## Fases e alterações propostas

### Fase 1 — Reconciliação aditiva no orçamento de diagnóstico

#### [MODIFY] `src/server/lilka/messages/journal/application/services/diagnostic-storage-budget.ts`

1. Tornar `cost()` seguro caso `columns` seja vazio (`columns.length ? columns.map(...).join('+') : '0'`).
2. Extrair helper `parseAdditivePreviousSignature(rawSignature: unknown, currentRowColumns: readonly string[])`:
   - Valida que `rawSignature` é string `<= 65536` bytes e JSON válido com `{ columns: string[]; fixed: string[] }` sem duplicatas.
   - Verifica que **todas** as colunas previamente contabilizadas (`prev.columns` e `prev.fixed`) continuam existindo em `currentRowColumns` (evolução estritamente aditiva).
   - Retorna `null` em qualquer deriva destrutiva ou assinatura inválida, preservando `throw Error('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED')`.
3. Extrair helper `reconcileAdditiveTableSchema(manager, table, previous, columns, rowColumns, signature)`:
   - Calcula o delta exato de bytes e linhas na tabela alterada:
     ```ts
     const prevRowColumns = [...previous.columns, ...previous.fixed];
     const [delta] = await manager.query(
       `SELECT COALESCE(SUM((${cost(table, columns, '', rowColumns)})-(${cost(table, previous.columns, '', prevRowColumns)})),0) AS bytes, COALESCE(SUM((${rows(table, columns, '', rowColumns)})-(${rows(table, previous.columns, '', prevRowColumns)})),0) AS count FROM ${q(table)}`,
     );
     ```
   - Valida integridade de `diagnostic_storage_budget` (`Number.isSafeInteger` e novos totais `>= 0`; caso contrário lança `Error('DIAGNOSTIC_STORAGE_COUNTER_INVALID')`).
   - Atualiza `diagnostic_storage_budget` (`usedBytes`, `usedRows`) e `diagnostic_storage_accounted_table.columnSignature`.
   - Remove triggers obsoletos da tabela (`lilka_budget_fixed_${table}_INSERT/UPDATE`, `lilka_budget_${table}_insert/update/delete` e, quando `table === 'trace_event_entity'`, também `lilka_budget_terminal_owner_insert/update`) para que o bloco `CREATE TRIGGER IF NOT EXISTS` seguinte recrie todos os triggers já contabilizando as novas colunas.
4. No loop de `migrateDiagnosticStorageBudget`, quando `accounted && accounted.columnSignature !== signature`, chamar `parseAdditivePreviousSignature` + `reconcileAdditiveTableSchema` (lançando `DIAGNOSTIC_STORAGE_SCHEMA_CHANGED` se `parseAdditivePreviousSignature` retornar `null`).

---

### Fase 2 — Corrigir Vite de `coding-agents/ui` e filtro do supervisor no `start:dev`

#### [MODIFY] `src/infrastructure/tooling/development-commands.json`

- Substituir o processo `[3]` em `start:dev`:
  - De: `bunx vite --config src/server/apps/coding-agents/ui/vite.config.ts`
  - Para: `bun run --cwd src/server/apps/coding-agents/ui dev`
- Isso alinha o dev ao script `build:coding-agents:ui` (`package.json`), executando o Vite próprio do subpacote (`vite@5.4.11` + `@vitejs/plugin-react@4.3.4`) com o `root` correto (`src/server/apps/coding-agents/ui`), eliminando tanto a falha de dependency scan em `src/client/lilka` quanto os warnings de incompatibilidade com Vite 8.

#### [MODIFY] `src/infrastructure/tooling/supervise-lilka-server.mjs`

- No `watch(root, { recursive: true }, (_eventType, filename) => ...)`, ignorar eventos sob diretórios gerados/dependências (`node_modules`, `dist`, `dist-coding-agents`) dentro de `src/server`:
  ```js
  if (typeof filename === 'string' && /(^|[\\/])(node_modules|dist|dist-coding-agents)([\\/]|$)/.test(filename)) return;
  ```
- Evita que a escrita de cache `.vite` em `src/server/apps/coding-agents/ui/node_modules/.vite` dispare restart desnecessário do servidor Lilka durante o boot.

---

### Fase 3 — Testes automatizados e validação E2E do `start:dev`

#### [MODIFY] `test/integration/server/lilka/promoted-from-unit/bootstrap/initialize-lilka-data-source.integration.test.ts`

Adicionar testes de integração cobrindo:
1. **Upgrade aditivo real (`ExecutionModelCallEntity.credentialId`)**: banco existente com tabelas de diagnóstico sem `credentialId`, orçamento migrado e linhas gravadas, reaberto via `initializeLilkaDataSource` com entidades atuais → boot bem-sucedido, assinatura atualizada, triggers recriados contabilizando bytes de `credentialId` em `INSERT`/`UPDATE`/`DELETE`.
2. **Coluna aditiva com `DEFAULT` não-vazio**: verifica que o delta de `usedBytes` das linhas pré-existentes é somado corretamente em `diagnostic_storage_budget`.
3. **Reconciliação de `trace_event_entity`**: verifica recriação dos triggers `lilka_budget_terminal_owner_insert/update`.
4. **Fail-closed em deriva destrutiva / assinatura corrompida**: verifica que coluna removida ou JSON inválido continua lançando `DIAGNOSTIC_STORAGE_SCHEMA_CHANGED`.

## Critérios de validação (DoD)

1. Testes unitários e de integração passando:
   - `rtk bun --config=src/infrastructure/repo/configs/bunfig.toml test test/integration/server/lilka/promoted-from-unit/bootstrap/initialize-lilka-data-source.integration.test.ts`
   - `rtk bun --config=src/infrastructure/repo/configs/bunfig.toml test test/unit/server/lilka/modules/execution-traces/domain/services/execution-trace.service.test.ts`
   - `rtk bun --config=src/infrastructure/repo/configs/bunfig.toml test test/integration/server/lilka/promoted-from-unit/messages/generate-conversation-committed-prefix.integration.test.ts`
   - `rtk bun --config=src/infrastructure/repo/configs/bunfig.toml test test/unit/client/lilka/electron/config-smoke.test.ts`
2. Checagens estáticas limpas:
   - `rtk bun run typecheck`
   - `rtk bun run lint`
3. Smoke test real de `bun run start:dev`:
   - Servidor Lilka (`http://127.0.0.1:3000/health`) retorna `database: "ready"` sem `DIAGNOSTIC_STORAGE_SCHEMA_CHANGED`.
   - Vite de `coding-agents/ui` (`http://localhost:5174/`) inicia sem erro de dependency scan nem warnings de plugin.
   - `wait-for-dev-server` conclui com sucesso e inicia cliente/Electron sem restart espúrio do supervisor.
