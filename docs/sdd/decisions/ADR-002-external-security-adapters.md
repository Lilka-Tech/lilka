# ADR-002 — Gates para secrets, BYOK, OAuth e egress de produção

## Status

Aceita para o MVP self-hosted/trusted. Não autoriza execução multi-tenant não confiável.

## Contexto

Os cards CLOUD-052–055 atravessam limites que não podem ser comprovados apenas por código local: identidade e auditoria de um managed Vault/KMS, contratos reais dos provedores de modelo, OAuth por fornecedor e enforcement de rede fora do processo. Um adapter em memória, um mock HTTP ou validação de URL não equivalem a esses controles em produção.

## Decisão

- O modo padrão do runner continua fail-closed.
- O modo `portable-trusted` exige allowlists explícitas de tenant e digest e não é considerado sandbox.
- O adapter `EncryptedFileVault` é permitido somente em instalação single-node/trusted, com volume privado, backup cifrado e master key externa. Produção multi-node exige adapter managed Vault/KMS e teste de rotação/revogação.
- BYOK só pode ser habilitado para uma combinação provider/model explicitamente cadastrada. O teste de credencial nunca persiste a chave; lançamento exige teste real de autenticação, rate limit, timeout, usage e redaction para cada provider.
- OAuth cloud exige implementação específica por provider, state assinado tenant-bound, PKCE quando suportado, tokens no vault, refresh single-flight e revogação comprovada. O helper genérico atual não torna nenhum conector OAuth pronto.
- Validação de URL dentro do processo é defesa adicional, não fronteira de egress. Execução multi-tenant exige proxy externo deny-by-default, resolução DNS pinada, revalidação de redirects e bloqueio de redes privadas/metadata demonstrado por testes de rede.

## Gates de conclusão

| Card | Evidência obrigatória para `done` |
|---|---|
| CLOUD-052 | token workload chega ao sandbox real, expira/revoga e canary não aparece em logs, trace, callback ou artifact |
| CLOUD-053 | provider real completa inferência allowlisted e atribui usage/custo ao tenant sem persistir conteúdo ou chave |
| CLOUD-054 | callback, refresh concorrente, scopes e revogação passam E2E para cada conector declarado suportado |
| CLOUD-055 | teste através do proxy bloqueia IP literal, DNS privado/rebinding, metadata e redirect; destino allowlisted permanece funcional |

Até essas evidências existirem, a matriz deve manter os cards como `in-progress` ou `externally-blocked`, nunca `done`.
