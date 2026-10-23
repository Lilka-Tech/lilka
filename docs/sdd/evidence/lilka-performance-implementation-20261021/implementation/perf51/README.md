# PERF-51 — cancelamento cooperativo do turno ACP

## Falha confirmada antes da correção

O aplicativo V26 real produziu `human-request → human-cancel-wire-matched → SIGTERM → exit0`, sem `session/cancel` e sem confirmação de turno cancelado. Evidência: `/private/tmp/lilka-quality-LrGx0H/artifacts`, cleanup externo `24/0`. O fluxo anterior só emitia a notificação durante compaction. Encerrar o processo não demonstrava cancelamento cooperativo.

## Contrato implementado

- O owner do turno reserva crédito antes de `session/prompt`; fica inativo até a escrita síncrona. Falha de preflight não despacha prompt nem cancelamento sintético.
- `AcpPromptCursor` conserva uma única leitura real pendente. Abort cancela o waiter; o drain reutiliza a mesma leitura.
- Cancelamento ativo envia uma única notificação `session/cancel`, com crédito antes de serializar e callback real de escrita. O drain aceita somente ACK cancelado do mesmo request, não executa ferramentas/perguntas e não entrega tail.
- A janela cooperativa é de 500 ms, limitada a 32 frames, 64 KiB por frame e 256 KiB no total. Ao encerrá-la, a implementação bloqueia novas leituras antes da terminação owned.
- O fim da janela não libera memória, stdin ou admissão. Leituras, callbacks de escrita, humano pendente e saída real do processo precisam assentar. Callback bloqueado pode ser descartado apenas com comprovação de stdin fechado/destruído, fila zerada e saída owned.
- O handler humano tenta uma resposta uma única vez. Em `consumer.return()` sem signal abort, o finally enfileira a resposta de cancelamento e arma a escalada antes de aguardar callback. Não repete uma escrita de resultado ambígua.
- Resposta normal do prompt desarma cancelamento tardio e preserva sessão warm bem-sucedida. Uma sessão cancelada é encerrada.
- Falha de prova de terminação continua observável e conserva crédito. Retry de cleanup reutiliza o cursor cercado e não repete notificação/inferência. Um evento real de saída permite nova prova owned; não se usa `child.kill()` como prova de saída.

A janela de 500 ms limita a espera cooperativa; não é autorização para abandonar um driver ou callback ainda vivo. Se a prova de cleanup continuar falhando, a execução permanece failclosed.

## Verificação local final

Comando executado sob H01 privado por arquivo:

```sh
bun --no-env-file /tmp/lilka-performance-implementation-20261021/run-focused-root.mjs \
  test/unit/server/lilka/modules/messages/outbound/adapters/acp-cooperative-cancel.test.ts \
  test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts \
  test/harness/desktop/scenarios/backend/acp-bounded-reader.test.ts
```

Resultado: **87 testes, 0 falhas**, registrados em `focused-final.log`/`focused-final.json`:

- Cancelamento: 12 testes, `/private/tmp/lilka-quality-tVUiCk/artifacts`.
- Adapter restante: 67 testes, `/private/tmp/lilka-quality-8uOW2Y/artifacts`.
- Reader PERF-52: 8 testes, `/private/tmp/lilka-quality-pTpF7h/artifacts`.

Os testes usam subprocessos reais locais e nenhum provider/modelo externo. Cobrem wire humano+session cancel+ACK, consumer return sem abort, quatro inferências ocupadas e quinta bloqueada até cleanup real, callback de escrita retido após saída, preflight sem dispatch, uma falha transitória de terminação seguida de saída/prova nova, ausência de segunda notificação e preservação de warm turn concluído. A extração dos testes de sandbox nativo preserva a lane macOS privada separada, executada por desktop: 3 PASS em `/private/tmp/lilka-quality-zcPJ5l/artifacts`.

Revisão independente: desktop examinou cursor, ordering de admissão, preflight e retry; frontend encontrou e depois aprovou a correção do callback humano bloqueado. Essas evidências são locais. O CI V26 é antecedente e não valida esta fonte. A evidência V27 abaixo acrescenta aceite específico empacotado; não declara o plano integral concluído.

## Escopo relacionado PERF-52

O setup/runtime e a discovery usam o mesmo reader bounded. `streams.acpRawReader` publica seu stage real de 16 MiB dentro do agregado de 32 MiB. Isso contabiliza payloads de framing sob ownership; não representa todo heap/RSS do processo nem todas as estruturas de parse. O erro de frame preserva seu código na mensagem e dentro de `AggregateError.errors`, impedindo fallback de provider para capacidade local.

## Retake empacotado V27 — aceite específico

A campanha `candidate-v27-local-acp-policy` terminou com exit 0, artefatos originais `/private/tmp/lilka-quality-TYJjwz/artifacts`. A sequência estrita registrada é:

`session/prompt → human-request → session/cancel → human-cancel-wire-matched → human-session-cancel-observed → turn-complete(cancelled:true) → SIGTERM → exit0`.

Isso confirma no aplicativo empacotado o cancelamento cooperativo que faltava no V26. A fixture exige a resposta humana exata e a notificação real; SIGTERM não substitui nenhuma delas. A campanha também passou retry de initialize, erro terminal de auth, resposta humana na UI e rejeição stale, setup deadline com zero prompts, cancelamento após erro de initialize, fallback ACP→modelo local e rejeição de target Router incompatível. O caso cancel-vs-retry declara seu limite: não prova que o cancel venceu um retry já concedido.

Source fingerprint do receipt V27: `4dfd8cbe68cb2cb85ba726d934121d97004926c4ddd05e9799ed31b7b84656aa`. O root registrou CI V27 r2 com 173 arquivos/951 testes PASS, input attestation preservada (`desktop-ci-results-v27-r2.json`). A correção das fixtures de diagnóstico que omitiram `acpRawReader` ocorreu somente no harness antes desse retake.

Cleanup externo desta campanha: 31 processos owned, zero restantes. Essa contagem prova o conjunto rastreado pelo supervisor, não todos os hooks nativos. O relatório marca performance inconclusiva para esta campanha funcional; não é um benchmark do cancelamento nem aceite de todo o plano.
