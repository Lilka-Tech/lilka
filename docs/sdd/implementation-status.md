# Matriz de implementação CLOUD

Atualizado em 2026-08-27. Esta matriz é a fonte de verdade operacional dos 75 cards. `implemented-needs-e2e` e `in-progress` são deliberadamente estados não terminais: um card só muda para `done` com todos os critérios e evidências do próprio card. `externally-blocked` exige responsável e gate explícito; `rejected-with-decision` exige ADR.

## Evidências comuns

- `E-DB`: migrations PostgreSQL `1000`–`1400`, incluindo tenancy, billing, execution, marketplace, integridade e callbacks.
- `E-API`: módulos `src/server/api/{tenancy,billing,cloud,marketplace}` e endpoints REST v1 tenant-scoped.
- `E-RUN`: `src/server/runner`, job contract compartilhado, claim `SKIP LOCKED`, lease, heartbeat, recovery e imagens separadas.
- `E-TEST`: typecheck, build do runner e 18 testes cloud/runner/marketplace executados via `test:bounded`.
- `E-GATE`: `CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false`; runner falha fechado, exceto modo `trusted-smoke` allowlisted.
- `E-TENANCY-UNIT`: 6 testes focados cobrem matriz RBAC, resolução fail-closed, tenant ausente/desconhecido e bloqueio de secrets para `billing`.
- `E-TENANCY-INT`: 3 testes SQLite integrados cobrem provisionamento pessoal idempotente, isolamento de projetos entre dois tenants, transições Free/Pro/cancelado, evento financeiro antigo, ledger segregado e reservas de concorrência.
- `E-STRIPE-UNIT`: 4 testes cobrem persist-before-apply, duplicata processada, retry de duplicata falha, DLQ após limite e proibição de replay cross-tenant; o adapter valida raw body/assinatura e usa chaves de idempotência distintas por operação.
- `E-SEC`: vault local persistente AES-256-GCM com escrita atômica e AAD, gestão tenant-scoped sem retorno de plaintext, token workload one-shot, OAuth state assinado/single-flight, BYOK probe sem persistência e egress HTTPS allowlisted.
- `E-PG`: cadeia completa de 6 migrations aplicada em PostgreSQL 16 efêmero; migration `1400` teve rollback e reaplicação reais bem-sucedidos.
- `E-CALLBACK`: worker materializa runs terminais, usa lease/recovery, HMAC, proteção SSRF, retry exponencial, DLQ e replay tenant-scoped sem criar nova run.
- `E-OBS`: compose validado para OTel Collector, Prometheus, Grafana e Loki com retenção; runner expõe métricas Prometheus.

| Card | Estado | Evidência atual / requisito para fechar |
|---|---|---|
| CLOUD-001 | implemented-needs-e2e | E-DB/E-API/E-TENANCY-INT; tenant pessoal é idempotente em integração, mas falta migration E2E PostgreSQL com base legada. |
| CLOUD-002 | implemented-needs-e2e | E-TENANCY-UNIT; header explícito, tenant ativo e membership falham fechados; falta suite HTTP/REST completa. |
| CLOUD-003 | implemented-needs-e2e | E-TENANCY-UNIT; matriz base e restrições de owner implementadas; faltam concorrência de último owner e matriz HTTP integral. |
| CLOUD-004 | in-progress | E-TENANCY-INT prova isolamento positivo/negativo de projeto; auditoria de todos os caches/repositories legados permanece pendente. |
| CLOUD-005 | in-progress | Contratos de identidade existem; switcher desktop e fluxo completo pendentes. |
| CLOUD-006 | in-progress | E-TENANCY-UNIT/E-TENANCY-INT cobrem contexto e projetos; faltam streams, artifacts, secrets e marketplace no mesmo harness. |
| CLOUD-010 | implemented-needs-e2e | E-DB/E-TENANCY-INT validam Free/Pro, cancelamento e rejeição de evento antigo; falta Stripe test mode. |
| CLOUD-011 | implemented-needs-e2e | Checkout, customer idempotente, portal e RBAC existem; falta validação hospedada em Stripe test mode. |
| CLOUD-012 | implemented-needs-e2e | E-STRIPE-UNIT cobre raw signature, inbox, ordering, retry, replay tenant-scoped e DLQ; reconciliador é agendado no lifecycle da API; falta Stripe test mode. |
| CLOUD-013 | implemented-needs-e2e | Capability gate aplicado em webhooks/runs; falta cobertura de todos os canais. |
| CLOUD-014 | implemented-needs-e2e | E-TENANCY-INT valida idempotência e agregação tenant/período; export do billing meter permanece pendente. |
| CLOUD-015 | implemented-needs-e2e | Reserva serializa por advisory lock no PostgreSQL e integração valida hard limit/liberação; faltam corrida PostgreSQL real e alertas soft. |
| CLOUD-020 | implemented-needs-e2e | Manifesto compartilhado; falta compatibilidade real com todos os pacotes. |
| CLOUD-021 | in-progress | Snapshot/digest persistidos; gerador completo agente/agência pendente. |
| CLOUD-022 | in-progress | Validation report persistido; SBOM/scanners e quarentena pendentes. |
| CLOUD-023 | implemented-needs-e2e | Deployments/revisions persistidos e REST; falta Postgres E2E. |
| CLOUD-024 | in-progress | Checks básicos de artifact/policy; bindings/Vault/model preflight pendentes. |
| CLOUD-025 | implemented-needs-e2e | Activate/rollback/disable implementados; falta concorrência e kill-switch E2E. |
| CLOUD-030 | implemented-needs-e2e | Endpoint/delivery/mapping persistidos. |
| CLOUD-031 | implemented-needs-e2e | CRUD, disable, test e rotação tenant-scoped. |
| CLOUD-032 | implemented-needs-e2e | Ingress persiste antes do `202`; falta carga e storage de payload grande. |
| CLOUD-033 | implemented-needs-e2e | HMAC/timestamp/rotação; falta suite de replay concorrente. |
| CLOUD-034 | implemented-needs-e2e | Mapper restrito e preview; falta schema engine completo. |
| CLOUD-035 | implemented-needs-e2e | Preset Datadog dispara outbox real; falta E2E assinado na VPS. |
| CLOUD-036 | implemented-needs-e2e | Idempotência endpoint+key transacional; retry operacional pendente. |
| CLOUD-037 | implemented-needs-e2e | E-CALLBACK e SDK validam assinatura/replay; falta E2E HTTP com callback externo controlado. |
| CLOUD-040 | implemented-needs-e2e | Run/attempt/event/outbox e state machine compartilhada. |
| CLOUD-041 | implemented-needs-e2e | Porta de execução fail-closed e trusted-smoke; benchmark real pendente. |
| CLOUD-042 | implemented-needs-e2e | Outbox PostgreSQL e claim `SKIP LOCKED`; falta teste real concorrente. |
| CLOUD-043 | implemented-needs-e2e | Quota+run+outbox na mesma transação e claim CAS. |
| CLOUD-044 | implemented-needs-e2e | Worker loop, lease, heartbeat, recovery e shutdown. |
| CLOUD-045 | rejected-with-decision | Docker compartilhado não é sandbox multi-tenant; ADR/gate exige gVisor/Kata/Firecracker ou host dedicado. |
| CLOUD-046 | in-progress | Job usa snapshot/digest, mas runtime real agente/agência ainda não foi desacoplado do desktop/SQLite. |
| CLOUD-047 | in-progress | Cancel polling e deadline abortam a porta do runner com outcomes distintos; streaming durável e kill comprovado no provider real pendentes. |
| CLOUD-048 | implemented-needs-e2e | Metadados persistidos e adapter local atômico com checksum/token tenant-bound; S3/MinIO, malware scan e retenção E2E pendentes. |
| CLOUD-050 | implemented-needs-e2e | E-SEC: CRUD/rotação/revogação tenant-scoped e adapter local cifrado fora do banco; managed Vault/KMS e REST E2E pendentes. |
| CLOUD-051 | implemented-needs-e2e | Bindings persistidos e resolução cruza tenant+revision+declaração; preflight PostgreSQL/Vault E2E pendente. |
| CLOUD-052 | in-progress | E-SEC: token workload one-shot e resolução mínima; entrega pelo runner e cleanup no sandbox real pendentes. |
| CLOUD-053 | in-progress | E-SEC: allowlist e probe BYOK sem persistir chave; model adapter real e usage/cost remoto pendentes. |
| CLOUD-054 | in-progress | E-SEC: OAuth state assinado tenant-bound e refresh single-flight; persistência, callback e revogação por provider pendentes. |
| CLOUD-055 | in-progress | E-SEC: HTTPS, credenciais, allowlist, IP privado/metadata e DNS bloqueados; proxy pinado, redirects e auditoria por revisão pendentes. |
| CLOUD-060 | implemented-needs-e2e | Correlation ID propagado em delivery/run/job/events. |
| CLOUD-061 | implemented-needs-e2e | E-OBS: stack e retenção configuradas, `/metrics` Prometheus no runner; dashboards/SLOs e smoke na VPS pendentes. |
| CLOUD-062 | in-progress | Eventos/timeline consultáveis; redaction, traces e storage de logs pendentes. |
| CLOUD-063 | in-progress | Kill-switch modelado e disable; console operacional pendente. |
| CLOUD-064 | implemented-needs-e2e | E-CALLBACK: DLQ, retry limit, replay/discard tenant-scoped e provenance persistidos; falta caos PostgreSQL concorrente. |
| CLOUD-065 | in-progress | Recovery de lease existe; reconciliador uso/sandbox pendente. |
| CLOUD-066 | in-progress | Job agendado expira reservations e redige payloads conforme retenção; export/delete completo de tenant/artifacts pendente. |
| CLOUD-067 | in-progress | Runbook/gates documentados; ensaios de caos pendentes. |
| CLOUD-070 | implemented-needs-e2e | Listing version, minor units, moeda, digest, permissões e licença imutável persistidos; fluxo SQLite testado. |
| CLOUD-071 | in-progress | Seller tenant-scoped, aceite e gate de publicação implementados; onboarding/capabilities Connect reais dependem de CLOUD-094. |
| CLOUD-072 | implemented-needs-e2e | Fee policy versionada, snapshot e arredondamento/minimum cobertos por testes. |
| CLOUD-073 | implemented-needs-e2e | Order, preço server-side e snapshot comercial idempotentes testados; Checkout Connect real pendente. |
| CLOUD-074 | in-progress | Confirmação exactly-once e entitlement transacionais testados; webhook Stripe assinado real pendente. |
| CLOUD-075 | implemented-needs-e2e | Sale/processor fee/refund/payout balanceados e compensatórios testados em SQLite; reconciliação Stripe/Postgres pendente. |
| CLOUD-076 | in-progress | Saldo disponível e payout idempotente testados; execução/falha/reconciliação Connect pendentes. |
| CLOUD-077 | implemented-needs-e2e | Refund/dispute idempotentes, ledger compensatório e revoke/suspend testados; evento Stripe real pendente. |
| CLOUD-078 | in-progress | Entitlement service existe; enforcement em todo download/run pendente. |
| CLOUD-079 | implemented-needs-e2e | Caso de moderação persistido; workflow/takedown operacional pendente. |
| CLOUD-080 | implemented-needs-e2e | API de tenants e seletor persistido no console Cloud implementados; teste multi-window/E2E pendente. |
| CLOUD-081 | in-progress | APIs/domínio parciais; UI e redirects Stripe pendentes. |
| CLOUD-082 | in-progress | REST de deployment e inventário no console Cloud prontos; wizard preflight/secrets/test/rollback guiado pendente. |
| CLOUD-083 | in-progress | REST e inventário de endpoints no console Cloud prontos; mapper preview/sample/delivery history UI pendentes. |
| CLOUD-084 | in-progress | REST e inventário de runs no console Cloud prontos; streaming/timeline/cancel/retry UI pendentes. |
| CLOUD-085 | implemented-needs-e2e | Emissão one-time, hash, scopes, expiry/revoke/last-used e tenant derivado da key testados; rate limit/audit E2E pendentes. |
| CLOUD-086 | implemented-needs-e2e | Rotas públicas `/v1`, contrato e OpenAPI 3.1 versionados; envelope uniforme e exemplos executáveis DEV pendentes. |
| CLOUD-087 | implemented-needs-e2e | SDK TS e CLI mínima cobrem create/get/cancel/wait, idempotência, erro tipado e assinatura; publicação semver e DEV real pendentes. |
| CLOUD-090 | rejected-with-decision | E-GATE: produção não confiável bloqueada até isolamento superior aprovado. |
| CLOUD-091 | externally-blocked | Suite interna ganhou tenant/API-key, replay/callback e workflow bounded+audit+SBOM; responsável Security independente ainda deve executar pentest e emitir relatório sem blocker crítico. |
| CLOUD-092 | externally-blocked | Responsável: Jurídico/DPO; requer política aprovada e matriz de retenção por região. |
| CLOUD-093 | externally-blocked | Responsável: Jurídico; requer termos cloud/marketplace/licenças aprovados. |
| CLOUD-094 | externally-blocked | Responsável: Fiscal/contábil; requer validação regional Stripe Billing+Connect e emissão fiscal. |
| CLOUD-095 | in-progress | Topologia, runbook e matriz de retenção draft definidos; backup/restore real e RPO/RTO ensaiados pendentes. |
| CLOUD-096 | in-progress | Imagens API/runner, compose hardened e CI de testes/audit/SBOM implementados; promoção por digest, canário e rollback ensaiado pendentes. |
| CLOUD-097 | externally-blocked | Responsável: Produto/Ops; requer 3 design partners e todos os gates críticos anteriores. |

## Gate atual de lançamento

A API/control plane e o runner trusted podem evoluir na VPS. Venda de execução multi-tenant não confiável está proibida enquanto CLOUD-090/091 não forem substituídos por uma decisão de isolamento aprovada e evidência independente. Checkout não concede entitlement; apenas evento Stripe confirmado poderá fazê-lo quando CLOUD-012/074 forem concluídos.
