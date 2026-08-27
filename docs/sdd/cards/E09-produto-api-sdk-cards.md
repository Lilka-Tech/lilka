# E09 — Cards de produto, API e SDK

## CLOUD-080 — Seletor e administração de tenant

**Resultado:** usuário entende em qual cliente está trabalhando.

**Escopo:** tenant switcher; criação de organização; membros/papéis; tenant ativo persistido; estados suspenso/read-only; deep links.

**Aceite:** troca atualiza todas as queries/caches; ações destrutivas exibem tenant; duas janelas não misturam dados; RBAC refletido sem ser única barreira.

**Dependências:** E01.

## CLOUD-081 — Tela de plano, uso e cobrança

**Resultado:** cliente assina, acompanha limites e administra cobrança.

**Escopo:** Free/Pro comparison; checkout/portal; subscription status; usage/budget; grace period; upgrade CTAs; billing role.

**Aceite:** números vêm do ledger; estados pending/past_due/cancelled são claros; usuário bloqueado entende ação; UI não promete acesso antes do webhook financeiro.

**Dependências:** E02.

## CLOUD-082 — Wizard de deployment cloud

**Resultado:** pacote vira deployment ativo com configuração válida.

**Escopo:** selecionar agente/agência/version; capabilities; preflight; secrets; limits; test run; activate; revision history/rollback.

**Aceite:** não permite ativar com erro; permissões são legíveis; test run usa revisão; rollback mostra impacto nos endpoints.

**Dependências:** E03, E06, CLOUD-043.

## CLOUD-083 — Gestão e teste de webhooks

**Resultado:** cliente cria N endpoints e valida configuração.

**Escopo:** lista/CRUD; URL/secret one-time; provider preset; mapper preview; sample payload; delivery history; rotate/disable; copy snippets.

**Aceite:** fluxo Datadog funciona; segredo não reaparece; limites do plano visíveis; teste diferencia delivery aceita de run concluída.

**Dependências:** E04, CLOUD-062.

## CLOUD-084 — Experiência de runs, logs e artifacts

**Resultado:** cliente acompanha, cancela e investiga execuções.

**Escopo:** filtros; lifecycle timeline; streaming/replay; usage/cost; input sanitizado; logs; terminal outcome; artifacts; cancel/retry.

**Aceite:** refresh/reconexão mantém estado; retry cria provenance; viewer é read-only; erro aponta estágio e correlation id.

**Dependências:** E05, E07.

## CLOUD-085 — API keys e escopos

**Resultado:** sistemas disparam e consultam runs sem sessão humana.

**Escopo:** token prefix/hash; scopes; tenant; expiry; rotate/revoke; last used; rate limits; service account actor.

**Aceite:** valor mostrado uma vez; scope insuficiente falha; token revogado deixa de funcionar; logs/audit identificam key sem revelar valor.

**Dependências:** CLOUD-002, CLOUD-003, CLOUD-043.

## CLOUD-086 — API pública e documentação versionada

**Resultado:** contratos externos são estáveis e integráveis.

**Escopo:** REST `/v1`; schemas; pagination; idempotency; error envelope; OpenAPI; examples Datadog/callback; deprecation policy.

**Aceite:** contract tests; exemplos executáveis; tenant nunca é livre no body; breaking change exige nova versão; `202`/polling documentados.

**Dependências:** CLOUD-030, CLOUD-040, CLOUD-085.

## CLOUD-087 — SDK TypeScript e CLI mínima

**Resultado:** integração cliente encapsula autenticação e detalhes repetitivos.

**Escopo:** create/get/cancel run; endpoints; idempotency; polling/stream; callback signature verification; typed errors; CLI smoke commands.

**Aceite:** pacote publicado com semver; testes contra API real DEV; exemplo recebe callback válido e rejeita assinatura inválida; nenhuma secret vai para output padrão.

**Dependências:** CLOUD-037, CLOUD-086.
