# E04 — Cards de webhooks

## CLOUD-030 — Modelar endpoint, delivery e mapping

**Resultado:** tenant mantém N endpoints independentes apontando para deployments.

**Escopo:** entidades `WebhookEndpoint` e `WebhookDelivery`; public id; deployment revision; provider; schema/mapping; status; retention; callback config.

**Aceite:** um deployment pode ter vários endpoints; endpoint pertence a um tenant; deleção lógica preserva deliveries; limite do plano é respeitado.

**Dependências:** CLOUD-004, CLOUD-013, CLOUD-023.

## CLOUD-031 — CRUD, ativação e rotação de endpoint

**Resultado:** cliente administra ciclo de vida sem intervenção Lilka.

**Escopo:** criar/listar/editar/desativar; secret gerado forte e mostrado uma vez; armazenar hash; rotação com janela opcional; RBAC/auditoria.

**Aceite:** secret não pode ser recuperado; rotação invalida anterior conforme janela; viewer não altera; endpoint sem preflight válido não ativa.

**Dependências:** CLOUD-030, CLOUD-024.

## CLOUD-032 — Construir ingress público durável

**Resultado:** eventos são aceitos rapidamente sem acoplar a duração da agência.

**Escopo:** rota pública, limite de tamanho, content type, persistência do delivery, object storage/TTL, `202`, correlation id, rate limit inicial.

**Aceite:** só retorna `202` após persistência; indisponibilidade do storage falha sem perder silenciosamente; p95 medido; request não executa agente inline.

**Dependências:** CLOUD-030, CLOUD-060.

## CLOUD-033 — Autenticar emissores e proteger contra replay

**Resultado:** apenas eventos legítimos e recentes entram na fila.

**Escopo:** bearer/secret genérico; assinatura HMAC e timestamp; adapter de verificação por provider; nonce/event id; comparação constant-time.

**Aceite:** assinatura, timestamp e secret inválidos falham; replay retorna resultado idempotente/rejeição definida; logs não contêm credencial; algoritmo é versionado.

**Dependências:** CLOUD-031, CLOUD-032.

## CLOUD-034 — Implementar schema e mapper seguro de payload

**Resultado:** evento externo vira input canônico sem virar instrução privilegiada.

**Escopo:** JSON schema; extração por paths permitidos; templates com escaping; tamanho por campo; preview/test; separação entre system mission e event data.

**Aceite:** campo ausente gera erro claro/default; payload não altera deployment/tools; preview corresponde à run; mapper versionado fica registrado no delivery.

**Dependências:** CLOUD-030.

## CLOUD-035 — Preset Datadog

**Resultado:** design partner configura monitor → agência com poucos campos.

**Escopo:** verificação suportada pelo Datadog; schema e mapping de título, serviço, ambiente, prioridade, body e links; fixture; documentação e teste real.

**Aceite:** payload representativo produz input canônico esperado; duplicação usa event id; segredo/assinatura funciona; teste end-to-end cria run e mantém link para delivery.

**Dependências:** CLOUD-033, CLOUD-034, CLOUD-043.

**Limite de responsabilidade:** a Lilka recebe e processa o webhook, mas não cria nem administra monitores na conta Datadog do cliente. O aceite pode ser comprovado pelo teste do endpoint com um payload compatível com o preset; não depende de credencial ou conta Datadog externa.

## CLOUD-036 — Idempotência e política de retry do trigger

**Resultado:** um evento lógico cria no máximo uma run, mesmo com retries concorrentes.

**Escopo:** chave por endpoint/provider; constraint transacional; estados; retry técnico; poison delivery; replay manual autorizado.

**Aceite:** concorrência cria uma run; retry retorna referência original; replay manual cria nova tentativa com provenance explícita; falha permanente não faz loop infinito.

**Dependências:** CLOUD-032, CLOUD-043.

## CLOUD-037 — Callback assinado e delivery de resultado

**Resultado:** sistema cliente recebe resultado terminal com confiabilidade.

**Escopo:** URL allowlist/SSRF protection; secret e HMAC; payload versionado; retries/backoff; callback deliveries/DLQ; teste manual.

**Aceite:** completed/failed/cancelled geram callback; retry não altera run; destinos privados/metadata são bloqueados; assinatura pode ser verificada pelo SDK.

**Dependências:** CLOUD-033, CLOUD-046, CLOUD-064.
