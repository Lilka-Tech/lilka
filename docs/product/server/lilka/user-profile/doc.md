# user-profile

## Purpose
Manter o perfil local singleton usado para identidade, plano, quota e scoping de dados.

## Responsibilities
- Criar ou carregar o perfil local singleton
- Vincular/desvincular identidade Auth0
- Expor plano e quota mensal
- Guardar estado de assinatura Stripe
- Backfill de ownership para rows legadas sem `userProfileId`

## Domain Rules
- Um único perfil por instância local
- Rows legadas sem owner podem ser tratadas como pertencentes ao perfil corrente até backfill
- `plan` é sincronizado por billing/webhook quando Stripe está configurado

## User Stories
TBD: user stories ainda não formalizadas para este módulo.
