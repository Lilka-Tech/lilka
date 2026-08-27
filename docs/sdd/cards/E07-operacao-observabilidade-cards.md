# E07 — Cards de operação e observabilidade

## CLOUD-060 — Propagar correlation e audit context

**Resultado:** qualquer operação pode ser rastreada ponta a ponta.

**Escopo:** request/delivery/run/attempt/callback ids; tenant/user/deployment; structured logger; trace headers; audit event schema.

**Aceite:** busca por run encontra todos os componentes; logs sem tenant são alertados; IDs externos não sobrescrevem internos; campos sensíveis são redigidos.

**Dependências:** CLOUD-002, CLOUD-040.

## CLOUD-061 — Métricas, dashboards e SLOs

**Resultado:** saúde e capacidade são mensuradas por estágio.

**Escopo:** ingest latency, queue lag, dispatch, cold start, run duration, terminal rate, callback, sandbox leak, quota e custo; dashboards global/tenant-safe.

**Aceite:** SLI/SLO tem definição e query; métricas não usam tenant como cardinalidade ilimitada sem controle; alertas testados; synthetic run valida caminho completo.

**Dependências:** CLOUD-032, CLOUD-042, CLOUD-044, CLOUD-047.

## CLOUD-062 — Logs e traces para clientes

**Resultado:** cliente diagnostica sua run sem acesso a logs internos ou secrets.

**Escopo:** projeção sanitizada; paginação/cursor; levels; retention; download; trace timeline; autorização.

**Aceite:** dois tenants não compartilham eventos; redaction test usa canary secrets; truncamento é explícito; legacy/provider errors são normalizados.

**Dependências:** CLOUD-047, CLOUD-052, CLOUD-060.

## CLOUD-063 — Console operacional interno e kill switches

**Resultado:** suporte suspende tenant, endpoint, deployment, artifact ou backend rapidamente.

**Escopo:** operações privilegiadas; reason/ticket; expiração opcional; propagação ao ingress/dispatcher; break-glass; auditoria.

**Aceite:** suspensão bloqueia nova execução em segundos; não apaga evidência; acesso é separado de admin de tenant; ação/reversão ficam auditadas.

**Dependências:** CLOUD-013, CLOUD-025, CLOUD-031, CLOUD-043.

## CLOUD-064 — DLQs e replay controlado

**Resultado:** falhas de ingress, queue, worker, billing e callback são recuperáveis.

**Escopo:** DLQ por estágio; reason taxonomy; inspect/retry/discard; dedupe; batch limitado; RBAC; métricas.

**Aceite:** replay não duplica run/payment/usage; poison item não entra em loop; discard exige motivo; backlog gera alerta.

**Dependências:** CLOUD-012, CLOUD-036, CLOUD-042, CLOUD-037.

## CLOUD-065 — Reconciliação de runs, sandboxes e uso

**Resultado:** estado divergente converge automaticamente.

**Escopo:** jobs para leases stale, sandbox órfão, run terminal sem usage, reservation leak e provider inventory; correções auditadas.

**Aceite:** fixtures de inconsistência convergem; job é idempotente; não encerra sandbox com lease saudável; discrepância financeira vira alerta.

**Dependências:** CLOUD-014, CLOUD-044, CLOUD-045.

## CLOUD-066 — Retenção, exportação e exclusão

**Resultado:** dados têm lifecycle previsível por tipo e plano.

**Escopo:** policies para payload, logs, artifacts, audit e financeiro; TTL jobs; export tenant; account deletion; legal hold.

**Aceite:** blob e metadado seguem política; registros financeiros/audit não são apagados indevidamente; export não contém outro tenant; exclusão é verificável.

**Dependências:** CLOUD-032, CLOUD-048, CLOUD-062.

## CLOUD-067 — Runbooks e testes de caos

**Resultado:** equipe sabe reagir a falha real.

**Escopo:** worker crash, fila parada, Stripe atrasado, vault indisponível, sandbox leak, provider outage, budget runaway; exercícios DEV/staging.

**Aceite:** cada cenário tem detecção, contenção, recuperação e comunicação; tempos medidos; gaps viram cards; nenhum processo órfão após testes.

**Dependências:** CLOUD-061, CLOUD-063, CLOUD-064, CLOUD-065.
