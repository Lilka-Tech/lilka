# Lilka Cloud Runner

Worker NestJS (`:3002`) que executa runs cloud via **CloudHarnessExecutionService**.

## Fluxo

1. Job BullMQ (`REDIS_URL`) ou poll Postgres
2. `CloudHarnessContextLoader` — secrets, model, materialize `.lilka`
3. `CloudHarnessToolRegistry` + `CloudHarnessMcpBridge`
4. `CloudHarnessTraversalService` — shared kernel + Postgres

## Módulos

| Caminho | Papel |
|---------|-------|
| `harness/application/` | Orquestração (`CloudHarnessExecutionService`, tools loader) |
| `harness/domain/` | MCP registry/bridge, entities |
| `harness/kernel/` | Traversal cloud, progress, agent step runner |
| `harness/kernel/engine/` | Engine de traversal (quality gate, send_task, traversal) |
| `../shared/cloud/` | Bundle `.lilka`, tar safety |

## Env obrigatório (produção)

- `RUNNER_DATABASE_URL`, `REDIS_URL`
- `CLOUD_ARTIFACT_PATH`, `CLOUD_ARTIFACT_SIGNING_KEY`

## Testes

```bash
bun test test/unit/server/runner/harness/
```

The runner is owned by the coding-agents app; the shared harness lives with it and can be extracted when a second app needs it.


## Trusted single-node execution boundary

The bound `CloudHarnessExecutionService` executes inside the runner container, not a new sandbox per tenant/job. Keep `CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false`; arbitrary multi-tenant execution is refused. Supply explicit comma-separated `RUNNER_TRUSTED_TENANT_IDS` and `RUNNER_TRUSTED_ARTIFACT_DIGESTS`. Both claim/recovery and the real execution entrypoint enforce those lists before context/secrets are loaded. Missing lists leave the worker idle. Approved artifact status does not replace an explicit reviewed digest allowlist.

Hostinger compose shares artifact and encrypted vault storage between the coding-agents API and its runner. Create `${CLOUD_DATA_ROOT:-/opt/lilka-data}/artifacts` and `/vault` as owner10001:10001 with mode0700; both processes run under that UID. The runner mounts the vault read-only and artifacts writable. Use identical artifact-signing and vault-master keys on both services, supplied out of band. Existing storage owned by another UID needs an operator-reviewed permission migration before enabling this compose; do not recursively chown unrelated data.

Apply `src/infrastructure/deploy/postgres/runner-role.sql` after migrations using the database owner and grant the resulting role to a dedicated runtime login. Runner uses a minimal usage-ledger binding; it does not import the API billing module or run Stripe reconciliation. `/health` proves process availability; `/ready` and `/metrics` expose trust/loop readiness separately. A queued run or healthy process is not proof of execution.

## Non-sensitive live fixture

`test/scripts/cloud-harness-live-fixture.ts prepare` requires existing isolated tenant/user/project IDs and a credential-free HTTPS model origin. It writes a small reviewed agency bundle and expected marker/provider response. `seed` requires the owner's PostgreSQL connection and configured artifact/vault storage, verifies project ownership, publishes through the production package validator and creates only that fixture's deployment/revision/model-secret. It never enqueues, changes a plan, grants a role or enables trust. Read `fixture-ready.json`, configure only its tenant/digest, then enqueue via the authenticated API with a stable key.

`test/scripts/cloud-api-validation-bootstrap.ts` temporarily adds an authenticated deterministic model endpoint to the real API module. It expires after 15 minutes, defaults to three calls and accepts an optional delay limited to 10 seconds for cancellation tests. Final deployment must use the normal API entrypoint and omit the fixture endpoint. This exercises real worker/lease/traversal/storage/token accounting without using personal data or implying a real LLM was called. Delete/disable the fixture proxy and revoke its synthetic credential after acceptance. Bundle storage uses owner-scoped SHA256 integrity checks; signed download tokens protect result retrieval. Do not describe the bundle itself as cryptographically signed.

## Dedicated tenant Runner

For a new isolated tenant, set `RUNNER_TENANT_ID` and set `RUNNER_TRUSTED_TENANT_IDS` to that tenant alone. Apply `runner-role.sql` and `runner-tenant-isolation.sql` after API migrations. Create an unprivileged login that inherits only `lilka_runner`, and register that login and tenant ID in `lilka_runner_security.identity`. Use the tenant login as `RUNNER_DATABASE_URL`; the API uses its own login. Do not grant the tenant login ownership, elevated roles, or access to the identity table.

- **Queue:** provision an independent Redis endpoint on the tenant network. Give the Runner only that endpoint in `REDIS_URL`. Configure the API's `CLOUD_TENANT_REDIS_URLS` map with tenant IDs and their endpoints. An unmapped tenant never falls back to the shared Redis when the map is set; the Postgres outbox remains authoritative.
- **Vault:** mount only the tenant's vault directory, read-only, and give the Runner only its 32-byte key in `CLOUD_VAULT_MASTER_KEY`. The API mounts the parent directory and receives the `CLOUD_TENANT_VAULT_KEYS` map of tenant IDs to base64-encoded keys.
- **Artifacts:** mount only the tenant's artifact directory in the Runner. The API mounts the parent directory with `CLOUD_TENANT_ARTIFACT_PARTITIONS=true`. Do not set that flag on the Runner: its root is already the tenant partition.

The old shared layout is not migrated by these settings. Validate on fresh test tenants before planning any existing-data migration.
