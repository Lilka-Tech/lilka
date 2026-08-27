# Evidência — hardening do control plane na VPS (2026-08-27)

Ambiente: VPS Hostinger, API pública `api.lilka.tech`, runner em modo `trusted-smoke`.

## Evidência observada

- API pública respondeu `200` em `/health` e `/ready`; readiness confirmou PostgreSQL saudável.
- Runner reiniciado e saudável, sem porta publicada, com `CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false`.
- OTel Collector, Prometheus, Loki e Grafana subiram no mesmo network Docker. Prometheus respondeu ready, Loki respondeu ready, Grafana respondeu healthy e o processo do collector permaneceu running.
- Firewall Hostinger `lilka-production` ativado com allow de SSH/22, HTTP/80 e HTTPS/443 e drop default para o restante. A API pública continuou saudável após a ativação.
- A role login `lilka_runner_runtime` recebeu somente a role `lilka_runner`. O container do runner usa `RUNNER_DATABASE_URL` com esse usuário e não recebe `DATABASE_URL` da API.
- Prova SQL positiva: `SELECT count(*) FROM cloud_run` executou com a role do runner.
- Prova SQL negativa: tentativa de `CREATE TABLE runner_forbidden` foi negada pelo PostgreSQL.
- O endpoint Stripe sandbox registrado entregou eventos de assinatura reais com resposta `200`; a inbox persiste antes de aplicar e ignora fixtures sem `tenant_id` sem provocar retry infinito.

## Gates que permanecem

- CLOUD-061: criar/importar dashboards, configurar alertas e executar synthetic run terminal na VPS.
- CLOUD-063: provisionar identidade break-glass e cronometrar o efeito dos kill switches na VPS.
- CLOUD-090/091: execução multi-tenant não confiável continua bloqueada até isolamento superior ao Docker compartilhado e revisão independente.
