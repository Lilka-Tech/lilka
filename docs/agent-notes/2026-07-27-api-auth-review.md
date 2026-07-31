# Revisão: API remota Lilka — auth Google, Postgres, refresh token

**Data:** 2026-07-27

## Veredito

Aprovado com correções aplicadas. Pendências documentadas para deploy/Codex.

## Corrigido

- Migrations TypeORM com import estático + `migrate.ts` no Docker
- Redact de Authorization nos logs
- Logout revoga refresh token corretamente
- `signOut` sem Bearer header
- `API_JWT_SECRET` mínimo 32 chars
- TIMESTAMPTZ + pgcrypto na migration

## Pendente (alta)

- CORS allowlist
- Detecção de reuso de refresh token
- OAuth desktop para Electron empacotado
- Rate limiting em auth
- Limite body sync > 1MB

## Deploy

Ver `docs/deployment/codex-api-production-setup.md`
