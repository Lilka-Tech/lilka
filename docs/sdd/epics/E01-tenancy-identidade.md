# E01 — Tenancy e identidade

## Objetivo

Transformar a API remota de um modelo centrado em usuário/projeto em uma plataforma com clientes independentes. Um tenant representa a fronteira de cobrança, dados, recursos, quotas, secrets e auditoria; usuários podem participar de vários tenants.

## Resultado esperado

Dois clientes conseguem usar a mesma instalação sem consultar, alterar, executar ou faturar recursos um do outro. O contexto autenticado resolve tenant e membership antes de chegar aos casos de uso.

## Decisões

- entidade canônica: `Tenant`, inicialmente do tipo `personal` ou `organization`;
- toda conta recebe tenant pessoal na primeira autenticação;
- projetos, deployments, endpoints, runs, secrets, subscriptions, orders e entitlements pertencem a tenant;
- RBAC inicial: `owner`, `admin`, `member`, `billing` e `viewer`;
- IDs públicos são opacos; saber um ID não concede acesso.

## Cards

[CLOUD-001–006](../cards/E01-tenancy-identidade-cards.md)

## Critério de conclusão

Suite de integração cria dois tenants e demonstra isolamento positivo e negativo para todos os recursos remotos migrados.
