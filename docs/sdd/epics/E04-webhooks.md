# E04 — Webhooks multi-tenant

## Objetivo

Permitir que cada cliente crie quantos endpoints seu plano permitir, vinculando cada endpoint a um agente ou agência implantado.

## Resultado esperado

Datadog e emissores genéricos conseguem disparar runs de forma segura, assíncrona, idempotente e observável.

## Decisões

- webhook aponta para deployment, não diretamente para entidade mutável;
- endpoint possui secret próprio, status, mapper, rate limit e política de retry;
- payload é dado não confiável e passa por schema/mapping antes de compor a missão;
- resposta de ingestão é `202` após persistência durável;
- `delivery`, `run` e `callback delivery` são objetos diferentes.

## Cards

[CLOUD-030–037](../cards/E04-webhooks-cards.md)

## Critério de conclusão

Dois tenants possuem múltiplos endpoints; eventos válidos disparam o deployment correto e eventos cruzados, repetidos ou inválidos são rejeitados/reconciliados corretamente.
