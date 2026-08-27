# ADR-001 — Não vender execução não confiável sobre Docker compartilhado

**Estado:** aceito em 2026-08-27.

## Contexto

A VPS atual hospeda control plane, PostgreSQL e workloads controlados. Namespaces/cgroups/seccomp do Docker reduzem risco, mas não constituem fronteira suficiente para executar código de clientes mutuamente não confiáveis. Escolher Modal, Cloudflare Containers ou outro provider antes do threat model e do teste independente também criaria acoplamento sem evidência comparável.

## Decisão

- O backend `portable-trusted` é permitido somente para tenants e digests explicitamente allowlisted, com `CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false` em produção.
- CLOUD-041 não selecionará provider remoto no primeiro release; essa alternativa é rejeitada para o trusted beta.
- CLOUD-045 não declara Docker compartilhado como sandbox e rejeita execução multi-tenant não confiável na VPS.
- O lançamento não confiável exige um novo ADR comparando gVisor, Kata, Firecracker, hosts dedicados e providers gerenciados com cold start, custo, rede, snapshot, cancelamento, observabilidade e suporte regional.
- A decisão futura precisa de teste independente de escape/isolamento e aprovação dos gates CLOUD-090/091. O contrato versionado de job permanece independente do provider.

## Consequências

O control plane, webhooks, marketplace e trusted beta podem ser operados na VPS. A Lilka não pode vender execução de pacotes arbitrários até a substituição formal deste ADR. O verificador de gates e a flag fail-closed tornam essa restrição executável, não apenas documental.
