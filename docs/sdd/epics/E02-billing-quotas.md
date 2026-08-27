# E02 — Billing, planos e quotas

## Objetivo

Cobrar assinatura pelo uso de Lilka Cloud e impedir que contas sem entitlement ativo criem/ativem webhooks ou executem runs cloud.

## Resultado esperado

O estado de acesso é derivado de eventos financeiros reconciliáveis, e limites são aplicados antes e durante a execução sem depender apenas do Stripe em tempo real.

## Decisões

- Stripe é processador; o ledger interno é a fonte operacional;
- plano Free não inclui cloud nem webhooks;
- plano Pro começa com franquia, concorrência e hard cap;
- uso é medido internamente por run, compute, tokens e custo, mesmo que o preço inicial seja simples;
- downgrade/cancelamento bloqueia novas execuções após grace period, preservando histórico.

## Cards

[CLOUD-010–015](../cards/E02-billing-quotas-cards.md)

## Critério de conclusão

Uma assinatura em modo de teste pode ser criada, renovada, falhar e cancelar, alterando entitlements e bloqueios de forma idempotente.
