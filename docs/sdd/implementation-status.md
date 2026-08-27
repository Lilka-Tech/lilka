# Matriz de implementação CLOUD

Atualizado em 2026-08-27. Esta matriz é a fonte de verdade operacional dos 75 cards. `implemented-needs-e2e` e `in-progress` são deliberadamente estados não terminais: um card só muda para `done` com todos os critérios e evidências do próprio card. `externally-blocked` exige responsável e gate explícito; `rejected-with-decision` exige ADR.

## Evidências comuns

- `E-DB`: migrations PostgreSQL `1000`–`1600`, incluindo tenancy, billing, execution, marketplace, integridade, callbacks, checkpoints de meter e lifecycle de dados.
- `E-API`: módulos `src/server/api/{tenancy,billing,cloud,marketplace}` e endpoints REST v1 tenant-scoped.
- `E-RUN`: `src/server/runner`, job contract compartilhado, claim `SKIP LOCKED`, lease, heartbeat, recovery, runtime portátil trusted sem desktop/SQLite e imagens separadas.
- `E-TEST`: typecheck e 32 testes cloud/runner/marketplace (127 assertions) executados via `test:bounded`.
- `E-GATE`: `CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false`; runner falha fechado, exceto modo `trusted-smoke` allowlisted.
- `E-TENANCY-UNIT`: 6 testes focados cobrem matriz RBAC, resolução fail-closed, tenant ausente/desconhecido e bloqueio de secrets para `billing`.
- `E-TENANCY-INT`: 3 testes SQLite integrados cobrem provisionamento pessoal idempotente, isolamento de projetos entre dois tenants, transições Free/Pro/cancelado, evento financeiro antigo, ledger segregado e reservas de concorrência.
- `E-STRIPE-UNIT`: 4 testes cobrem persist-before-apply, duplicata processada, retry de duplicata falha, DLQ após limite e proibição de replay cross-tenant; o adapter valida raw body/assinatura e usa chaves de idempotência distintas por operação.
- `E-ISOLATION-INT`: harness SQLite usa IDs conhecidos de outro tenant e comprova bloqueio/ausência em deployments, runs, event streams, artifacts, secrets e webhooks; projetos compartilhados preservam a exceção explícita por membership.
- `E-USAGE-METER`: testes cobrem warning em 80%, critical no hard cap, reset mensal, payload Stripe Meter com identificador estável e checkpoint idempotente que remove eventos já exportados do cursor.
- `E-SEC`: vault local persistente AES-256-GCM com escrita atômica e AAD, gestão tenant-scoped sem retorno de plaintext, token workload one-shot, OAuth state assinado/single-flight, BYOK probe sem persistência e egress HTTPS allowlisted.
- `E-PG`: cadeia completa de 8 migrations aplicada em PostgreSQL 16 efêmero; migrations `1400`, `1500` e `1600` tiveram rollback/reaplicação; integração prova claim exclusivo, terminal único, rejeição de schema incompatível, fairness, reconciliação auditada e lifecycle tenant-scoped.
- `E-CALLBACK`: worker materializa runs terminais, usa lease/recovery, HMAC, proteção SSRF, retry exponencial, DLQ e replay tenant-scoped sem criar nova run.
- `E-OBS`: compose validado e publicado na VPS para OTel Collector, Prometheus, Grafana e Loki com retenção e limites; health/readiness reais estão registrados em `docs/sdd/evidence/vps-control-plane-hardening-2026-08-27.md`.
- `E-OPS`: kill switches tenant/deployment/artifact são auditados, bloqueiam criação e claim; na VPS, o runner usa login SQL próprio, não recebe `DATABASE_URL`, lê `cloud_run` e tem DDL negado. O firewall ativo permite somente 22/80/443 antes do drop default.
- `E-PG-TENANCY-BILLING`: PostgreSQL 16 efêmero aplica `0000`–`1400`, prova ausência da tabela de meter, aplica somente `1500`, faz rollback/reapply; também prova corrida de último owner e limites atômicos de runs/triggers.
- `E-HTTP-TENANCY`: aplicação Nest/Fastify real sobre PostgreSQL prova `401/403/404/200`, tenant suspenso, usuário em dois tenants, header tenant-scoped e payload incapaz de sobrescrever o tenant; logs redigem bearer token.
- `E-CHAOS`: exercício DEV documentado em `docs/sdd/evidence/cloud-chaos-drill-2026-08-27.md`; 31 testes/95 assertions mais 6 testes PostgreSQL/23 assertions, com inspeção final sem processos ou containers órfãos.
- `E-MARKETPLACE`: 18 testes focados/80 assertions cobrem transações, refund/dispute/payout/moderação, entitlement unificado, API/SDK/CLI, UI operacional e scripts de release; typecheck e build client passaram via `test:bounded`.

| Card | Estado | Evidência atual / requisito para fechar |
|---|---|---|
| CLOUD-001 | done | E-TENANCY-INT/E-PG-TENANCY-BILLING: tenant pessoal idempotente, migration incremental preservada, listagem por membership e FK impede apagar owner pessoal sem regra explícita. |
| CLOUD-002 | done | E-HTTP-TENANCY prova tenant inexistente, suspenso, sem membership, usuário em dois tenants e payload sem autoridade sobre tenant. |
| CLOUD-003 | done | E-TENANCY-UNIT cobre matriz positiva/negativa integral; E-PG-TENANCY-BILLING prova último owner concorrente; convite/aceite/remoção/papel persistem auditoria. |
| CLOUD-004 | done | E-TENANCY-INT/E-ISOLATION-INT/E-HTTP-TENANCY cobrem IDs conhecidos, list/count/search e recursos persistidos; `shared` exige membership explícito. |
| CLOUD-005 | done | Console exibe/persiste tenant ativo, injeta-o em toda chamada Cloud, recarrega ao alternar, falha sem token e logout limpa o contexto remoto. |
| CLOUD-006 | done | Harness combinado cobre projetos, streams, artifacts, secrets, webhooks, marketplace, IDs enumerados e PostgreSQL; repositories tenant-scoped estão sob regressão. |
| CLOUD-010 | done | E-DB/E-TENANCY-INT validam catálogo versionado Free/Pro, histórico, grace/cancelamento e suspensão deny-all; seed de planos é idempotente sob concorrência. |
| CLOUD-011 | externally-blocked | Responsável: Produto Billing + Engenharia Stripe. Implementação interna de Checkout/Portal, metadata, customer idempotente e RBAC está pronta; gate: credenciais/Price de test mode e evidência de sessão hospedada vinculada ao tenant, repetição sem customer conflitante e retorno sem entitlement. |
| CLOUD-012 | done | E-STRIPE-UNIT cobre assinatura raw, inbox, duplicata/out-of-order, retry/DLQ, replay e reconciliação; endpoint sandbox registrado entregou eventos Stripe reais com `200`, persistência antes da aplicação e convergência sem retry infinito para fixtures sem tenant. |
| CLOUD-013 | done | Gates backend diretos protegem criação/ativação/trigger webhook e runs; cancelamento remove nova demanda sem cancelar run aceita e recursos históricos seguem consultáveis. |
| CLOUD-014 | done | E-TENANCY-INT/E-USAGE-METER validam ledger imutável/idempotente, período do evento, correções rastreáveis, agregação e export/checkpoint de meter. |
| CLOUD-015 | done | E-PG-TENANCY-BILLING prova concorrência atômica de runs e triggers mensais; endpoint/compute/budget bloqueiam antes da fila, stale expira e API expõe uso, alertas, limites e reset. |
| CLOUD-020 | done | Schema v1 executável e contrato documentado; desconhecidos falham, defaults são restritivos e pacote local não vira cloud-compatible implicitamente. |
| CLOUD-021 | done | Builder captura agente/agência, ordena steps, prompts, skills, tools e model requirements; canonicalização/digest/dependências/secrets são testados. |
| CLOUD-022 | done | Pipeline persiste relatório, inventory/SBOM-lite e estados approved/rejected/quarantined; revisão manual exige motivo e gera auditoria. |
| CLOUD-023 | done | Deployments/revisões imutáveis e REST tenant-scoped; runs fixam revision+digest e E-PG valida persistência. |
| CLOUD-024 | done | Toda ativação e criação revalidam artifact, kill switch e bindings tenant-scoped; provider indisponível falha antes do model call. |
| CLOUD-025 | done | Promotion/rollback serializam deployment, preservam histórico e geram auditoria; kill switch bloqueia API, webhook e claim. |
| CLOUD-030 | done | Endpoint, delivery, mapping, retention e callback tenant-scoped persistidos; múltiplos endpoints e quota são cobertos pelo domínio. |
| CLOUD-031 | done | CRUD, disable, preview e rotação one-shot tenant-scoped; ativação exige revision ativa e RBAC fica na borda REST. |
| CLOUD-032 | done | Ingress limita payload no parser/API, persiste delivery antes do `202`, não executa inline e retenção é reconciliada por lifecycle. |
| CLOUD-033 | done | Bearer forte com hash, rotação/overlap, comparação segura e idempotência por event id/digest; callback usa HMAC versionado. |
| CLOUD-034 | done | Mapper versionado restringe paths/tamanho, separa input de mission e preview usa o mesmo transform da run. |
| CLOUD-035 | externally-blocked | Owner: Platform/Ops. A Lilka não administra Datadog do cliente; gate: publicar API/runner trusted e provar com o teste do próprio endpoint que um payload compatível com o preset Datadog cria uma run e preserva o delivery link. Não exige conta ou credencial Datadog. |
| CLOUD-036 | done | Constraint endpoint+key e transação garantem uma run; duplicata retorna original, poison vai a DLQ limitada e replay é auditável. |
| CLOUD-037 | externally-blocked | Owner: Platform/Ops. Gate: endpoint externo controlado acessível no ambiente. Evidência: completed/failed/cancelled, retry, HMAC SDK e DLQ/replay passam HTTP E2E. E-CALLBACK cobre o domínio local. |
| CLOUD-040 | done | State machine, provenance, digest/input ref, attempts, usage e terminal imutável cobertos por unitários e E-PG. |
| CLOUD-041 | rejected-with-decision | ADR-001 rejeita seleção prematura de provider remoto no trusted beta; contrato continua substituível e nova avaliação é gate obrigatório do produto não confiável. |
| CLOUD-042 | done | E-PG prova outbox/`SKIP LOCKED`, dois claimers, fairness e schema incompatível fail-closed; retry/DLQ são duráveis. |
| CLOUD-043 | done | Entitlement, deployment, kill switch e quota são validados server-side; quota+run+outbox e idempotência são transacionais e testados. |
| CLOUD-044 | done | E-PG e unitários provam lease exclusivo, heartbeat, stale recovery, cancel/deadline e terminalização única. |
| CLOUD-045 | rejected-with-decision | ADR-001: Docker compartilhado não é sandbox multi-tenant; gate exige gVisor/Kata/Firecracker, provider comprovado ou host dedicado. |
| CLOUD-046 | done | Runtime `portable-trusted` executa fixtures agent/agency, ordem, quality gates, capability preflight e usage sem desktop/SQLite; escopo unsafe permanece rejeitado pelo ADR-001. |
| CLOUD-047 | done | Eventos aguardam persistência PostgreSQL, têm cursor/limit, sequência serializada, redaction e limites; cancel e timeout distintos são testados. |
| CLOUD-048 | done | Runner grava blob antes de metadata `ready`; checksum, tamanho/MIME, token curto tenant-bound, cleanup e lifecycle são testados no adapter local trusted. |
| CLOUD-050 | done | Adapter single-node cifra AES-GCM fora do banco; CRUD/rotação/revogação, metadados seguros, tenant boundary e auditoria estão implementados. Managed Vault é requisito apenas do produto unsafe/multi-node no ADR-002. |
| CLOUD-051 | done | Bindings lógicos tenant-scoped são persistidos e resolvidos pelo runner; missing/revoked bloqueia preflight e rotação dispensa republicação. |
| CLOUD-052 | externally-blocked | Owner: Sandbox Platform + Security. Gate: provider de isolamento aprovado no ADR-001. Evidência: workload token/bindings chegam somente à run correta, cleanup terminal e canary ausente de log/trace/callback/artifact. |
| CLOUD-053 | externally-blocked | Owner: Model Integrations. Gate: credencial/provider/model reais em ambiente de teste. Evidência: inferência allowlisted, invalid key/rate limit e usage/cost tenant-scoped; probe/model adapter local já passam. |
| CLOUD-054 | externally-blocked | Owner: Connector Integrations. Gate: registrar ao menos um OAuth app real. Evidência: callback tenant-bound, consent/scopes, refresh concorrente e revogação E2E; state/single-flight local já passam. |
| CLOUD-055 | externally-blocked | Owner: Platform Security. Gate: proxy de egress externo do sandbox. Evidência: IP literal, redirect, DNS privado/rebinding e metadata bloqueados através do proxy, com allowlisted host funcional e auditoria. |
| CLOUD-060 | done | Correlation ID interno é gerado e propagado em delivery/run/job/events/callback/audit; IDs externos ficam no payload e não substituem o interno; redaction compartilhada é coberta por E-CHAOS. |
| CLOUD-061 | externally-blocked | Responsável: Ops/SRE; E-OBS agora comprova deploy e saúde de OTel/Prometheus/Grafana/Loki na VPS, com retenção e limites. Gate restante: dashboards/alertas exercitados e synthetic run terminal antes do go-live. |
| CLOUD-062 | done | Timeline paginada/cursor, isolamento de dois tenants, limites/truncamento e redaction de chaves/canary secrets em outcome/event/callback são cobertos por E-ISOLATION-INT, E-RUN e E-CHAOS. |
| CLOUD-063 | externally-blocked | Responsável: Ops/SRE; E-OPS comprova firewall 22/80/443+drop e role SQL exclusiva do runner com DDL negado na VPS. Gate restante: identidade break-glass, operação global e canário de kill switch cronometrado. |
| CLOUD-064 | done | E-CALLBACK/E-STRIPE-UNIT/E-CHAOS cobrem DLQs, reason taxonomy, limite, replay/discard tenant-scoped, poison sem loop e ausência de duplicação de run/payment/usage. |
| CLOUD-065 | done | E-PG prova reconciliação idempotente de usage e reservation terminal, com correção auditada e flag de alerta financeiro; lease stale converge e sandbox externo é vedado por ADR-001. |
| CLOUD-066 | done | Migration `1600`, job agendado e E-PG cobrem retenção, export tenant-isolado sem secrets, exclusão verificável de dados/blobs/vault, preservação financeira/audit e bloqueio por legal hold. |
| CLOUD-067 | done | E-CHAOS cobre worker/lease, fila/DLQ, Stripe atrasado, Vault/token, provider timeout, budget, callback, tempos medidos e ausência de órfãos; staging permanece gate de promoção CLOUD-096. |
| CLOUD-070 | done | Listing/version, minor units, moeda, digest, permissões e licença são imutáveis e cobertos por E-MARKETPLACE. |
| CLOUD-071 | externally-blocked | Seller tenant-scoped, aceite e gate de publicação estão implementados; Payments/Finance deve fornecer capabilities Connect test e decisão regional no gate `stripe-marketplace`. |
| CLOUD-072 | done | Fee policy versionada, snapshot, arredondamento e minimum são cobertos por E-MARKETPLACE. |
| CLOUD-073 | externally-blocked | Order, preço server-side e snapshot comercial idempotentes estão testados; Checkout Connect real exige `signedCheckoutWebhook` no gate `stripe-marketplace`. |
| CLOUD-074 | externally-blocked | Confirmação exactly-once e entitlement são transacionais; falta evidência de webhook Stripe assinado no gate `stripe-marketplace`. |
| CLOUD-075 | done | Sale, processor fee, refund e payout produzem lançamentos balanceados/compensatórios cobertos por E-MARKETPLACE. |
| CLOUD-076 | externally-blocked | Reserva, payout idempotente, sucesso e falha compensatória estão testados; Connect e reconciliação reais exigem evidência no gate `stripe-marketplace`. |
| CLOUD-077 | done | Refund/dispute são idempotentes; revoke/suspend e dispute ganho reativam entitlement e ledger reverso em E-MARKETPLACE. |
| CLOUD-078 | done | Entitlement tenant-scoped é revalidado em download, criação/ativação de revisão e toda run por ref/version/digest. |
| CLOUD-079 | done | Report, takedown, appeal e reinstatement persistem evidência, aplicam estados terminais e bloqueiam acesso. |
| CLOUD-080 | done | API de tenants, seletor persistido e sincronização multi-window do tenant ativo estão implementados e testados. |
| CLOUD-081 | externally-blocked | UI de plano, usage/custo, checkout e portal está implementada; redirects e retorno reais dependem da conta Stripe no gate `stripe-marketplace`. |
| CLOUD-082 | done | Wizard cria deployment/revisão por digest e bindings, ativa, testa e executa rollback; erros preservam código/correlation ID. |
| CLOUD-083 | done | Wizard Datadog cria endpoint, revela secret uma vez, oferece preview, rotação, disable e histórico sem payload bruto. |
| CLOUD-084 | done | Lista e detalhe de runs cobrem polling terminal, cancel/retry, timeline, attempts, artifacts, usage e custo estimado. |
| CLOUD-085 | done | API keys one-time tenant-scoped têm hash, scopes, expiry, revoke e last-used; REST deriva o tenant exclusivamente da key. |
| CLOUD-086 | done | REST `/v1`, OpenAPI 3.1 e filtro global entregam envelope estável com code/message/correlationId. |
| CLOUD-087 | done | Pacote SDK semver e CLI cobrem create/get/cancel/wait, idempotência, erros tipados e verificação de assinatura. |
| CLOUD-090 | rejected-with-decision | E-GATE: produção não confiável bloqueada até isolamento superior aprovado. |
| CLOUD-091 | externally-blocked | Suite interna ganhou tenant/API-key, entitlement unificado, replay/callback e workflow bounded+audit+SBOM; gate machine-readable exige pentest, decisão de isolamento e zero crítico. |
| CLOUD-092 | externally-blocked | Responsável: Jurídico/DPO; requer política aprovada e matriz de retenção por região. |
| CLOUD-093 | externally-blocked | Responsável: Jurídico; requer termos cloud/marketplace/licenças aprovados. |
| CLOUD-094 | externally-blocked | Responsável: Fiscal/contábil; requer validação regional Stripe Billing+Connect e emissão fiscal. |
| CLOUD-095 | externally-blocked | Script valida hash/listagem, recusa DB ativa/ambígua e restaura fail-closed com JSON cronometrado; SRE deve fornecer backup/alvo isolado e RPO/RTO no gate `restore-drill`. |
| CLOUD-096 | externally-blocked | CI, audit/SBOM e canary público exigem terminal success e evidência cronometrada; Platform/SRE deve promover o digest e ensaiar rollback no gate `staging-rollout`. |
| CLOUD-097 | externally-blocked | Responsável: Produto/Ops; requer 3 design partners e todos os gates críticos anteriores. |

## Gate atual de lançamento

A API/control plane e o runner trusted podem evoluir na VPS. Venda de execução multi-tenant não confiável está proibida enquanto CLOUD-090/091 não forem substituídos por uma decisão de isolamento aprovada e evidência independente. Checkout não concede entitlement; apenas evento Stripe confirmado poderá fazê-lo quando CLOUD-012/074 forem concluídos.
