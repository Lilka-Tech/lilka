# Matriz de retenção — draft para aprovação do DPO

Estado: **externally-blocked**. Owner: Jurídico/DPO. A implementação não deve prometer deleção/região até esta matriz ser aprovada e exercitada.

| Classe | Default proposto | Export | Deleção | Backup | Conteúdo sensível |
|---|---:|---|---|---|---|
| Webhook payload sanitizado | 30 dias | tenant admin | job diário + solicitação | acompanha PITR | pode conter dado do cliente |
| Logs e eventos de run | 30 dias | tenant admin | job diário + solicitação | acompanha PITR | secrets devem estar redigidos |
| Artifacts de output | 30 dias | tenant member autorizado | object lifecycle + solicitação | versionado | definido pelo pacote/cliente |
| Audit e segurança | 365 dias propostos | export administrativo | somente política aprovada | PITR imutável | ator, IP truncado, ação |
| Ledger, order, payment e payout | prazo fiscal a definir | buyer/seller conforme papel | compensar, não apagar histórico financeiro | PITR | PII mínima e provider ids |
| Secrets | enquanto binding ativo | nunca | revogação imediata no vault | nunca em backup comum | valor secreto |
| API keys | até revogação/expiração | apenas metadata | hash pode ser retido em auditoria | PITR | nunca valor plaintext |

Evidência necessária para concluir CLOUD-092: parecer aprovado, regiões/subprocessors/model providers publicados, export/delete executados com dois tenants e prova de que retenção financeira prevalece apenas onde legalmente exigida.
