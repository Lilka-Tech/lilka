# Runbooks de operação cloud

Estes runbooks usam sempre `correlationId` para ligar delivery, run, attempt, sandbox e callback. Toda contenção ou recuperação deve registrar ator, motivo, ticket e resultado em `cloud_audit_event`.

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
