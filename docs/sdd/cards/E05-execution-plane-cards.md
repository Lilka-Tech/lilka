# E05 — Cards do execution plane

## CLOUD-040 — Modelar run, attempt e estados

**Resultado:** execução cloud possui lifecycle durável separado de task local.

**Escopo:** `CloudRun`, `RunAttempt`, trigger provenance, artifact/revision, input ref, estados, terminal outcome, usage e error taxonomy.

**Aceite:** state machine rejeita transições inválidas; terminal é imutável salvo reconciliação auditada; run carrega tenant e digest; payload grande fica fora da linha transacional.

**Dependências:** CLOUD-004, CLOUD-023.

## CLOUD-041 — Definir `CloudExecutionBackend` e benchmark

**Resultado:** sandbox provider é substituível e escolhido por evidência.

**Escopo:** contrato create/exec/stream/cancel/destroy; spike Modal e Cloudflare ou alternativa; benchmark de cold start, custo, rede, snapshots, timeout e SDK TS.

**Aceite:** relatório reproduzível recomenda backend; fake backend testa orquestrador; provider ids não vazam para contrato público; limitações viram capability matrix.

**Dependências:** CLOUD-020.

## CLOUD-042 — Provisionar fila e dispatcher multi-tenant

**Resultado:** control plane despacha runs de modo durável e justo.

**Escopo:** queue, message schema versionado, transactional outbox, prioridade, fairness por tenant, delayed retry, DLQ e consumer idempotente.

**Aceite:** commit sem publish é recuperado; mensagem duplicada não duplica attempt; tenant ruidoso não bloqueia todos; schema incompatível falha com diagnóstico.

**Dependências:** CLOUD-040.

## CLOUD-043 — Orquestrar criação/claim de run

**Resultado:** API/webhook cria run apenas após entitlement, quota e deployment válidos.

**Escopo:** `CreateCloudRunUseCase`; reserva de quota; idempotência; outbox; entrada canônica; proveniência; manual/API/webhook triggers.

**Aceite:** toda validação ocorre server-side; falha antes da fila libera reserva; retries retornam a mesma run; evento bloqueado não gera usage.

**Dependências:** CLOUD-013, CLOUD-015, CLOUD-023, CLOUD-040, CLOUD-042.

## CLOUD-044 — Worker, lease, heartbeat e recovery

**Resultado:** runs sobrevivem a crash sem execução paralela indevida.

**Escopo:** claim atômico, lease owner, heartbeat, stale recovery, max attempts, backoff, cancel signal e terminalização idempotente; adaptar semântica existente de tasks.

**Aceite:** dois workers não possuem lease simultâneo; kill test recupera; stale attempt fecha corretamente; terminal/usage são gravados uma vez.

**Dependências:** CLOUD-041, CLOUD-042, CLOUD-043.

## CLOUD-045 — Materializar sandbox e políticas de isolamento

**Resultado:** cada attempt recebe ambiente mínimo e independente.

**Escopo:** image versionada; artifact por digest; filesystem efêmero; UID não root; CPU/RAM/time limits; network policy; bloquear metadata/internal; teardown garantido.

**Aceite:** teste entre tenants não lê arquivos/processos; tentativa de rede fora da allowlist falha; timeout encerra processo/sandbox; teardown órfão é reconciliado.

**Dependências:** CLOUD-041, CLOUD-022, CLOUD-052.

## CLOUD-046 — Adaptar runtime de agente/agência ao worker

**Resultado:** snapshots Lilka executam com comportamento equivalente ao runtime suportado.

**Escopo:** carregar agent/agency/steps/skills/tools; BYOK model adapter; sequential flow e quality gate; trace; sem paths locais implícitos; contrato de output.

**Aceite:** fixtures de agente e agência completam; ordem, retries e final report batem contratos; capability ausente falha antes de model call; runtime não consulta SQLite do desktop.

**Dependências:** CLOUD-021, CLOUD-044, CLOUD-045, CLOUD-051.

## CLOUD-047 — Streaming, cancelamento e timeout

**Resultado:** cliente acompanha e controla run sem comprometer recovery.

**Escopo:** event stream durável; cursor/replay; cancel requested/acknowledged; timeout por step/run; backpressure; limite de logs.

**Aceite:** reconexão não perde eventos persistidos; cancel encerra sandbox; timeout tem código distinto; cliente lento não trava worker; secrets são redigidos.

**Dependências:** CLOUD-044, CLOUD-046.

## CLOUD-048 — Persistir artifacts e resultados da run

**Resultado:** outputs úteis sobrevivem ao sandbox com retenção e autorização.

**Escopo:** object storage por tenant; manifests; checksums; tamanho/MIME; signed download curto; retention/deletion; links em terminal outcome.

**Aceite:** tenant cruzado não gera URL; upload incompleto não aparece; expiração remove blob e mantém metadado; malware/content policy aplicável.

**Dependências:** CLOUD-045, CLOUD-046.
