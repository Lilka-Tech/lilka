# E02 — Cards de billing, planos e quotas

## CLOUD-010 — Modelar planos, customers, subscriptions e entitlements

**Resultado:** acesso cloud pode ser calculado sem consultar Stripe a cada request.

**Escopo:** entidades e repositories; catálogo de planos versionado; status/grace period; capabilities e limites; vínculo tenant ↔ customer.

**Aceite:** Free e Pro produzem entitlements diferentes; mudança de plano preserva histórico; tenant suspenso nunca recebe entitlement efetivo.

**Dependências:** CLOUD-001, CLOUD-004.

## CLOUD-011 — Implementar checkout e portal de assinatura

**Resultado:** owner/billing assina e administra Pro.

**Escopo:** Stripe Checkout, customer idempotente, success/cancel URLs, portal session, metadata com tenant, restrição RBAC.

**Aceite:** checkout teste vincula o tenant correto; chamadas repetidas não criam customers conflitantes; usuário sem papel falha; nenhuma URL concede acesso por si só.

**Dependências:** CLOUD-003, CLOUD-010.

## CLOUD-012 — Processar e reconciliar webhooks Stripe

**Resultado:** eventos financeiros atualizam assinatura exatamente uma vez e fora de ordem com segurança.

**Escopo:** endpoint raw-body, verificação de assinatura, inbox de eventos, handlers idempotentes, ordering/reconciliation job, replay administrativo.

**Aceite:** eventos duplicados e fora de ordem convergem; assinatura inválida não persiste mutação; falhas vão para retry/DLQ; auditoria mantém provider event id.

**Dependências:** CLOUD-010.

## CLOUD-013 — Autorizar capabilities pagas

**Resultado:** Free não cria/ativa webhook nem inicia run cloud.

**Escopo:** `EntitlementPolicy`; checks em create/activate/trigger/run; grace period; suspensão; mensagens de erro e upgrade path.

**Aceite:** bloqueio existe no backend mesmo com chamada direta; recurso histórico continua consultável; cancelamento impede nova demanda sem matar run já aceita salvo política explícita.

**Dependências:** CLOUD-010, CLOUD-012.

## CLOUD-014 — Criar usage ledger e agregação

**Resultado:** todo consumo é mensurável e reconciliável.

**Escopo:** eventos imutáveis de run/compute/memory/token/egress; idempotency key; agregados por tenant/período; correções; export para billing meter.

**Aceite:** retry não duplica uso; soma reconcilia com runs terminais; evento tardio entra no período correto; ajuste mantém trilha original.

**Dependências:** CLOUD-010, CLOUD-040.

## CLOUD-015 — Aplicar quotas, concorrência e budgets

**Resultado:** custo e abuso ficam limitados por plano e configuração do cliente.

**Escopo:** limites de endpoints, triggers, runs concorrentes, compute e budget; reservas atômicas; hard/soft limits; alertas; liberação em terminal/recovery.

**Aceite:** requests concorrentes não ultrapassam limite; reserva abandonada expira; hard cap bloqueia antes da fila; UI/API explica uso, limite e reset.

**Dependências:** CLOUD-013, CLOUD-014.
