# E07 — Operação e observabilidade

## Objetivo

Dar aos clientes visibilidade de suas automações e à operação Lilka meios de diagnosticar, limitar, reconciliar e interromper o serviço.

## Resultado esperado

Cada evento pode ser seguido de ingress a callback, custos são reconciliáveis e incidentes possuem runbooks e kill switches.

## Decisões

- correlation ids atravessam delivery, run, attempt, sandbox e callback;
- logs de cliente e logs internos possuem visibilidade e retenção diferentes;
- SLOs medem ingress, dispatch, execução e callback separadamente;
- DLQs são superfícies operacionais, não depósitos silenciosos;
- todo kill switch gera audit event.

## Cards

[CLOUD-060–067](../cards/E07-operacao-observabilidade-cards.md)

## Critério de conclusão

Dashboard e alertas identificam falha ponta a ponta e os runbooks de replay, suspensão e recuperação são exercitados em DEV.
