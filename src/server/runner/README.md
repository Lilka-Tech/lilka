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
| `../shared/harness-kernel/` | Engine compartilhado (quality gate, send_task, traversal) |
| `../shared/cloud/` | Bundle `.lilka`, tar safety |

## Env obrigatório (produção)

- `DATABASE_URL`, `REDIS_URL`
- `CLOUD_ARTIFACT_PATH`, `CLOUD_ARTIFACT_SIGNING_KEY`

## Testes

```bash
bun test test/unit/server/runner/harness/
```

Documentação expandida (local): `docs/cloud-api/runtime/` (`harness-kernel.md`, `runner.md`, `cloud-control-plane.md`).
