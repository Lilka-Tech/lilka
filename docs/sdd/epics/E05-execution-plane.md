# E05 — Execution plane isolado

## Objetivo

Executar agentes e agências de múltiplos clientes em sandboxes independentes, com fila, leases, recuperação, cancelamento e medição.

## Resultado esperado

Runs sobrevivem a falhas de worker, não executam duas vezes de forma indevida e não acessam dados, rede ou secrets fora da política do tenant/deployment.

## Decisões

- control plane nunca executa código do pacote;
- backend de sandbox fica atrás de `CloudExecutionBackend`;
- primeira versão usa BYOK e filesystem efêmero;
- fila entrega pelo menos uma vez; domínio torna o processamento idempotente;
- reaproveitar semântica existente de task lease, heartbeat, recovery, trace e usage, adaptada a storage remoto.

## Cards

[CLOUD-040–048](../cards/E05-execution-plane-cards.md)

## Critério de conclusão

Teste E2E mata um worker no meio de uma run, recupera a execução sem dupla cobrança e comprova separação de filesystem/rede entre tenants.
