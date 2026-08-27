# Registro de gates externos

| Card | Estado | Responsável | Evidência para desbloquear |
|---|---|---|---|
| CLOUD-071/073/074/076/081 | externally-blocked | Payments/Finance | capabilities da conta Connect test, Checkout com webhook assinado, reconciliação de refund/dispute/payout e decisão de países suportados |
| CLOUD-090/091 | externally-blocked | Security independente | decisão de isolamento substituindo o runner trusted, pentest do boundary multi-tenant, relatório e zero crítico aberto |
| CLOUD-092 | externally-blocked | Jurídico/DPO | Privacy Policy, DPA, subprocessors, regiões e matriz de retenção aprovados; export/delete exercitados |
| CLOUD-093 | externally-blocked | Jurídico | termos Cloud/Marketplace/AUP/licenças/refund/takedown versionados e estratégia de reconsentimento |
| CLOUD-094 | externally-blocked | Fiscal/contábil | países suportados, entidade, impostos/invoice/KYC, charge type, reserva e chargeback aprovados |
| CLOUD-095 | externally-blocked | Ops/SRE | backup PostgreSQL identificável, JSON do restore isolado e RPO/RTO medidos |
| CLOUD-096 | externally-blocked | Platform/SRE | digest promovido em staging, JSON do canary terminal e registro do rollback ensaiado |
| CLOUD-097 | externally-blocked | Produto/Ops | três design partners nomeados, owners/on-call, gates anteriores fechados e ata go/no-go |

Nenhum desses itens pode ser convertido em `done` por código ou teste local. A feature flag de marketplace pago e execução não confiável permanece desligada até as evidências acima serem anexadas.
