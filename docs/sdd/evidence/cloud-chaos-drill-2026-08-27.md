# Evidência — exercício de caos cloud em DEV

Data: 2026-08-27. Ambiente: desenvolvimento local isolado, PostgreSQL 16 efêmero. Duração da bateria de falhas: 650 ms; integração PostgreSQL: 436 ms.

| Cenário | Detecção e contenção | Recuperação comprovada |
|---|---|---|
| worker crash/lease stale | heartbeat ausente e lease expirada | novo owner cria attempt distinto; terminal permanece único |
| fila/poison job | schema incompatível e tentativas máximas | fail-closed, DLQ durável e replay limitado sem nova run |
| Stripe atrasado/fora de ordem | inbox persiste antes de aplicar | retry de evento falho, duplicata no-op e DLQ após limite |
| Vault indisponível/token vazado | binding falha fechado; canary passa pela redação | token one-shot, revogação e valor ausente de eventos/callback |
| provider timeout/outage | deadline e erro normalizado | `timed_out` distinto de `failed`; cancel persistido é respeitado |
| budget runaway | hard quota é verificada antes da reserva | kill switch bloqueia execução; reconciliação libera reserva e audita usage recuperado |
| callback poison | retry limitado e reason code | DLQ tenant-scoped, replay assinado sem duplicar run |

Comandos bounded executados:

```text
bun run test:bounded -- bun test test/unit/server/runner/cloud-job.contract.test.ts test/unit/server/api/cloud/cloud-runtime-security.test.ts test/unit/server/api/cloud/cloud-security.test.ts test/unit/server/api/cloud/callback-and-operations.test.ts test/unit/server/marketplace/billing/stripe-event.service.test.ts test/unit/server/marketplace/billing/entitlement-and-quota.test.ts test/unit/server/marketplace/cloud/cloud-execution.test.ts
# 31 pass, 0 fail, 95 assertions

DATABASE_URL=postgresql://... bun run test:bounded -- bun test test/integration/server/cloud/postgres-runner.integration.test.ts
# 6 pass, 0 fail, 23 assertions
```

Após os exercícios, a inspeção de processos e containers não encontrou `bun test`, Electron, Vite, runner ou container `lilka-cloud-*` órfão. O exercício de staging continua como gate de promoção de CLOUD-096, sem invalidar o runbook e a recuperação exercitados em DEV.
