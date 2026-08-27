# Runbooks de operação cloud

Estes runbooks usam sempre `correlationId` para ligar delivery, run, attempt, sandbox e callback. Toda contenção ou recuperação deve registrar ator, motivo, ticket e resultado em `cloud_audit_event`.

O login do runner deve herdar exclusivamente a role `lilka_runner` definida em `ops/postgres/runner-role.sql`. Nunca reutilizar a credencial da API ou do owner das migrations.

## Fila parada

**Detecção:** queue lag cresce, dispatch rate cai e ingress continua saudável. **Contenção:** suspender ingress do deployment afetado quando o backlog ameaça a retenção; não descartar deliveries. **Recuperação:** restaurar consumidores, confirmar leases e executar replay limitado da DLQ preservando idempotency keys. **Encerramento:** comparar accepted deliveries, runs e usage ledger.

## Worker crash ou sandbox órfão

**Detecção:** lease stale, heartbeat ausente ou sandbox presente sem attempt ativo. **Contenção:** kill switch no backend/sandbox provider se o padrão for sistêmico. **Recuperação:** reconciliador encerra apenas sandboxes sem lease saudável; o attempt retorna à fila dentro do limite de retry. Confirmar que material de secrets foi revogado no terminal.

## Vault indisponível

**Detecção:** falhas do secret broker, sem exposição do nome/valor nos logs de cliente. **Contenção:** interromper dispatch de deployments com bindings; ingress pode continuar enquanto houver retenção. **Recuperação:** validar vault e KMS, reabrir dispatch gradualmente e nunca reutilizar workload tokens já emitidos.

## Callback em falha

**Detecção:** taxa terminal saudável com erro/latência de callback. **Contenção:** manter run terminal imutável e mover callback poison para DLQ. **Recuperação:** validar allowlist/DNS, então replay assinado com o mesmo run e nova callback delivery. Redirects permanecem proibidos.

## Budget runaway ou provider outage

**Detecção:** custo/quota por minuto ou erro normalizado do provider excede alerta. **Contenção:** kill switch de tenant, deployment ou provider, com expiração e ticket. **Recuperação:** reconciliar reservation/usage antes de levantar a suspensão; executar synthetic run limitado.

## Exercício em DEV/staging

Para cada cenário, registrar tempo de detecção, contenção e recuperação; confirmar ausência de processos/sandboxes órfãos; validar redaction com canary secret; transformar cada gap em card antes de considerar o exercício concluído.

## Restore e canary de release

O restore nunca aponta para o banco ativo e o nome do alvo deve conter `restore` ou `drill`:

```bash
LILKA_BACKUP_PATH=/backup/lilka.dump LILKA_RESTORE_TARGET_URL=postgres://.../lilka_restore_drill bun run cloud:restore-drill
```

O arquivo JSON emitido em `artifacts/restore-drills` registra duração e exit code para calcular RTO. Após promoção em staging, rode o canary com uma key dedicada e scopes mínimos; sucesso exige run terminal `succeeded`:

```bash
LILKA_CLOUD_URL=https://staging.example LILKA_CANARY_API_KEY=... LILKA_CANARY_DEPLOYMENT_ID=... bun run cloud:canary
```

Antes de produção, `bun run cloud:verify-gates` deve retornar zero. O estado versionado é deliberadamente bloqueante enquanto evidências externas não forem anexadas e aprovadas.
