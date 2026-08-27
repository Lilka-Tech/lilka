# Lilka Cloud API v1

O tenant é derivado da API key; nunca é aceito livremente no corpo. Toda mutação aceita `Idempotency-Key`. Respostas assíncronas usam `202` e retornam `id`, `status`, `correlationId` e `links.self`.

## Recursos iniciais

- `POST /v1/runs`, `GET /v1/runs/{id}`, `POST /v1/runs/{id}/cancel`;
- `GET|POST /v1/endpoints`, `GET|PATCH|DELETE /v1/endpoints/{id}`;
- `GET /v1/usage`.

O envelope de erro é `{ "error": { "code", "message", "correlationId", "details" } }`. Códigos distinguem `authentication_required`, `scope_missing`, `entitlement_required`, `quota_exceeded`, `validation_failed`, `queue_unavailable` e `execution_failed`. Breaking changes exigem `/v2`; campos aditivos e novos códigos podem entrar em `/v1`.

Callbacks usam `Lilka-Timestamp` e `Lilka-Signature: v1=<hex>`, calculada como HMAC-SHA256 de `<timestamp>.<raw-body>`. Consumidores devem aplicar tolerância de cinco minutos e deduplicar o event id.
