---
id: 71111111-1111-4111-8111-111111111101
name: review-pr
description: Revisa diff atual verificando arquitetura, testes, paridade de i18n e guardrails de DI.
---

Analise o `git diff` atual do projeto Lilka e entregue um relatório objetivo cobrindo:
1. Regressões arquiteturais ou acoplamentos indevidos entre `client/` e `server/`.
2. Imports de DI no NestJS (nunca `import type` em parâmetros de constructor injetados em runtime).
3. Paridade das chaves de i18n entre `en.ts`, `pt.ts` e `es.ts`.
4. Cobertura de testes unitários isolados em `mkdtemp` (sem ler `~/.agents` ou `./.agents` live).
5. Riscos de segurança (segredos, path traversal, comandos destrutivos).
