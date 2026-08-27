# Mapa de épicos

| Épico | Resultado de negócio | Cards | Dependências |
|---|---|---|---|
| [E01](./E01-tenancy-identidade.md) | Vários clientes isolados e membros autorizados | CLOUD-001–006 | — |
| [E02](./E02-billing-quotas.md) | Apenas clientes pagos usam cloud/webhooks dentro dos limites | CLOUD-010–015 | E01 |
| [E03](./E03-publicacao-cloud.md) | Agentes/agências versionados podem ser implantados na nuvem | CLOUD-020–025 | E01 |
| [E04](./E04-webhooks.md) | Cada cliente cria N webhooks que disparam agentes/agências | CLOUD-030–037 | E01, E02, E03, E06 |
| [E05](./E05-execution-plane.md) | Runs são executadas com isolamento, recuperação e medição | CLOUD-040–048 | E01, E02, E03 |
| [E06](./E06-secrets-conectores.md) | Integrações cloud usam credenciais seguras por tenant | CLOUD-050–055 | E01 |
| [E07](./E07-operacao-observabilidade.md) | Plataforma é operável, auditável e resiliente | CLOUD-060–067 | E04, E05 |
| [E08](./E08-marketplace-pago.md) | Criadores vendem pacotes e Lilka retém comissão | CLOUD-070–079 | E01, E02, E03 |
| [E09](./E09-produto-api-sdk.md) | Clientes configuram e consomem tudo sem operação manual | CLOUD-080–087 | E01–E08 |
| [E10](./E10-seguranca-compliance-lancamento.md) | Beta pode receber clientes e dinheiro com riscos controlados | CLOUD-090–097 | E01–E09 |

## Marcos

### M0 — Fundação multi-tenant

E01 concluído e testes provando isolamento entre dois tenants.

### M1 — Cloud alpha interna

E02, E03, E05 e E06 permitem uma execução manual versionada em sandbox usando BYOK.

### M2 — Private beta de webhooks

E04, E07 e parte de E09 permitem Datadog → webhook → agência → callback para design partners pagos.

### M3 — Marketplace pago

E08 e a experiência correspondente de E09 permitem uma venda real, entitlement e payout reconciliados.

### M4 — Lançamento controlado

E10 concluído, SLOs medidos e runbooks exercitados.
