# Gates de segurança, compliance e lançamento

Este documento é evidência de preparação, não aprovação jurídica, fiscal ou de segurança externa.

## Threat model e controles verificáveis

| Risco | Controle obrigatório | Evidência/gate |
|---|---|---|
| Tenant breakout | tenant derivado da credencial, RBAC no servidor e testes negativos | suíte multi-tenant sem acesso cruzado |
| Replay/injection de webhook | HMAC, janela temporal, idempotência e limite de payload | fixtures de replay e assinatura inválida |
| Escape de sandbox | runtime efêmero, filesystem mínimo, usuário sem privilégio e egress deny-by-default | revisão independente e teste de isolamento |
| Furto de secrets | vault, referências opacas, redaction e valores one-time | canary não aparece em logs/artifacts |
| SSRF | allowlist por deployment e bloqueio de rede privada/metadata | testes IPv4, IPv6, DNS rebinding e redirects |
| Supply chain de pacote | digest imutável, scanner/SBOM e permissões antes da compra | digest executado igual ao analisado |
| Fraude financeira | eventos assinados/idempotentes, ledger compensatório, reservas e moderação | reconciliação com provider em test mode |

## Gates externos bloqueantes

- jurídico aprova Privacy Policy/DPA, termos Cloud/Marketplace, licença, AUP, takedown e reconsentimento;
- contabilidade/jurídico definem entidade, países, merchant/marketplace responsibility, impostos, invoice, KYC, charge type, chargeback e reserva;
- Stripe Connect confirma disponibilidade e capabilities nos países selecionados;
- segurança independente revisa o caminho de isolamento e não deixa finding crítico aberto;
- três design partners, canal e owner de incidente são nomeados.

## Dados e continuidade

Antes do beta deve existir matriz aprovada para payload, logs, artifacts, billing, auditoria e backups, com região, retenção, export e deleção. Um restore isolado mede RPO/RTO; secrets não são restaurados fora do vault. DEV, staging e PRD usam contas, chaves e dados separados.

## Go/no-go operacional

Staging deve exercer assinatura, webhook, sandbox, callback, compra, refund e suspensão. O mesmo digest é promovido por canary. Migrations devem conviver com duas versões durante rollout. Rollback e kill switch global/tenant/listing são ensaiados. Go-live exige zero blocker crítico, owners documentados e decisão assinada; enquanto qualquer gate externo estiver pendente, marketplace pago permanece atrás de feature flag.
