# E06 — Cards de secrets e conectores

## CLOUD-050 — Integrar secret vault e metadados tenant-scoped

**Resultado:** credenciais são cifradas fora das tabelas de aplicação.

**Escopo:** adapter de vault; `SecretMetadata`; create/list/delete/rotate; nomes por tenant; key/version ref; RBAC e auditoria.

**Aceite:** API nunca retorna valor após criação; banco não contém plaintext; tenant cruzado falha; rotação cria versão; logs redigem request fields.

**Dependências:** CLOUD-003, CLOUD-004.

## CLOUD-051 — Bindings de secrets em deployment

**Resultado:** nomes lógicos do pacote são resolvidos por tenant/ambiente.

**Escopo:** `SecretBinding`; required/optional; validation; revisão do deployment; missing/rotated/revoked state; UI-safe metadata.

**Aceite:** pacote não escolhe secret de outro tenant; binding ausente bloqueia ativação; rotação pode ser adotada sem republicar artifact; histórico não revela valor.

**Dependências:** CLOUD-020, CLOUD-050.

## CLOUD-052 — Entregar secrets de curta duração ao sandbox

**Resultado:** worker injeta somente credenciais autorizadas e minimiza exposição.

**Escopo:** token workload-scoped; broker fetch; env/file injection conforme policy; cleanup; redaction dictionary; impedir leitura após terminal.

**Aceite:** sandbox recebe apenas bindings declarados; token não funciona para outra run/tenant; teardown remove material; trace/callback/log não contém canary secret.

**Dependências:** CLOUD-050, CLOUD-051, CLOUD-045.

## CLOUD-053 — BYOK para provedores de modelo

**Resultado:** cliente paga diretamente sua inferência no MVP.

**Escopo:** providers cloud-supported; credencial por tenant; model allowlist; teste de conexão seguro; rate-limit/error mapping; usage sem guardar conteúdo sensível.

**Aceite:** run usa provider/model autorizado; chave inválida falha com erro acionável; teste não persiste chave; uso e custo estimado são atribuídos ao tenant.

**Dependências:** CLOUD-050, CLOUD-052.

## CLOUD-054 — OAuth/conectores multi-tenant cloud

**Resultado:** integrações externas possuem owner, scopes e lifecycle explícitos.

**Escopo:** redirect state tenant-bound; token vault; refresh; revogação; scopes; connector binding; separar conexões locais e cloud.

**Aceite:** callback não troca tenant; refresh concorrente é seguro; revogação bloqueia novas calls; consent mostra scopes; tokens não entram em snapshots.

**Dependências:** CLOUD-050, CLOUD-002.

## CLOUD-055 — Política de egress e SSRF

**Resultado:** pacote/conector só alcança destinos permitidos.

**Escopo:** domain/CIDR allowlist; DNS rebinding defense; bloquear localhost/private/metadata; proxy/audit; política por deployment e connector.

**Aceite:** testes cobrem IP literal, redirect, DNS privado e metadata; domínio permitido funciona; alteração de allowlist cria revisão/auditoria; default é restritivo.

**Dependências:** CLOUD-020, CLOUD-045.
