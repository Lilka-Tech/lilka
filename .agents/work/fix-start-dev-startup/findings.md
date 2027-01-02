# Findings & Walkthrough — Correção do erro ao rodar `bun run start:dev`

## Causa raiz confirmada

1. **`DIAGNOSTIC_STORAGE_SCHEMA_CHANGED` no boot do servidor Lilka (`[0]`):**
   - O commit `736973956` adicionou `credentialId?: string | null` em `ExecutionModelCallEntity`.
   - Em bancos SQLite existentes (`~/.config/lilkatech/lilka/lilka.db`), `ensureAdditiveSqliteSchema` adicionou a coluna via `ALTER TABLE`, mas `migrateDiagnosticStorageBudget` lançava `Error('DIAGNOSTIC_STORAGE_SCHEMA_CHANGED')` para qualquer diferença de `columnSignature`, impedindo a inicialização do servidor na porta `3000`.
2. **Falha de dependency scan no Vite de `coding-agents/ui` (`[3]`):**
   - `development-commands.json` executava `bunx vite --config src/server/apps/coding-agents/ui/vite.config.ts` a partir da raiz do monorepo com Vite 8, sem `root` configurado no subpacote, fazendo varredura em `src/client/lilka` (imports `@/client/lilka/...` não resolvidos).
3. **Watcher recursivo em `src/server`:**
   - `supervise-lilka-server.mjs` não ignorava diretórios gerados/dependências (`node_modules`, `dist`, `dist-coding-agents`) dentro de `src/server`.

## Alterações implementadas

- `src/server/lilka/messages/journal/application/services/diagnostic-storage-budget.ts`:
  - Adicionada validação `parseAdditivePreviousSignature` e reconciliação atômica `reconcileAdditiveTableSchema` dentro da transação serializada de `migrateDiagnosticStorageBudget`.
  - Evoluções estritamente aditivas (todas as colunas previamente contabilizadas continuam presentes na tabela) recalculam o delta exato de `usedBytes`/`usedRows`, atualizam `diagnostic_storage_accounted_table.columnSignature` e removem/recriam os triggers SQLite afetados (incluindo `lilka_budget_terminal_owner_*` para `trace_event_entity`).
  - Deriva destrutiva (colunas removidas/renomeadas) ou metadados corrompidos continuam falhando em modo fail-closed com `DIAGNOSTIC_STORAGE_SCHEMA_CHANGED`.
- `src/infrastructure/tooling/development-commands.json`:
  - Processo `[3]` alterado para `bun run --cwd src/server/apps/coding-agents/ui dev`, executando o Vite próprio do subpacote com o `root` correto.
- `src/infrastructure/tooling/supervise-lilka-server.mjs`:
  - Filtro no watcher recursivo ignorando `node_modules`, `dist` e `dist-coding-agents`.
- `test/integration/server/lilka/promoted-from-unit/bootstrap/initialize-lilka-data-source.integration.test.ts`:
  - Adicionados 3 testes de integração cobrindo upgrade aditivo real (`credentialId`), coluna aditiva com `DEFAULT` não-vazio + recriação de triggers em `trace_event_entity`, e comportamento fail-closed em deriva destrutiva ou assinatura inválida.

## Validação executada

- **Testes automatizados (`bun test`):** 37 passed, 0 failed (253 assertions) em `initialize-lilka-data-source.integration.test.ts`, `execution-trace.service.test.ts`, `generate-conversation-committed-prefix.integration.test.ts` e `config-smoke.test.ts`.
- **Typecheck (`bun run typecheck`):** passou sem erros.
- **Lint (`biome check` nos 4 arquivos modificados):** 0 erros.
- **Smoke test real de `bun run start:dev`:**
  - `http://127.0.0.1:3000/health` → `database: "ready"` (`bootstrapMs: 551`).
  - `http://127.0.0.1:3001/health` → `status: "ok"`.
  - `http://127.0.0.1:5174/` (`coding-agents/ui`) → HTTP 200 com `VITE v5.4.11` sem erros de dependency scan nem warnings.
  - `http://127.0.0.1:5179/` (website) → HTTP 200.
  - `http://127.0.0.1:5173/` (client) → HTTP 200 e `[electron-dev] ready; watching Electron sources`.
  - Conferido no SQLite local (`~/.config/lilkatech/lilka/lilka.db`): `columnSignature` e trigger `lilka_budget_execution_model_call_entity_insert` atualizados com `"credentialId"` e contadores preservados (`usedBytes: 236367`, `usedRows: 78`).
