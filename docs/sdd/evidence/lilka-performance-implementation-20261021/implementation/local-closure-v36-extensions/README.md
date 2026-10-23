# Fechamento local adicional V36

Produto com sourceFingerprint `3f03bd76e7c7780ca72b8f2746b791d2bd89e153030d679feb7fd47079510f96`, app `1d4b75ea3d5171e76053f1874a3515e1a2b1e61896efe2cca54c782640bc5f9c` e server `598a0361047cf58ef1b1a9966ee99e836df69e6ca195d2357ae86a38a6df39f4`. Nenhum source de produto mudou durante esta extensão. Não houve instalação nem uso de modelos/ACPs externos.

| Diretório | Resultado e escopo |
|---|---|
| cold-representative-passed | 1.028 skills/8.056 arquivos/45.119.058 bytes antes do primeiro app; oito intervalos CPU; processo8/0 e HTTP0sockets |
| cold-large-passed | 2.056/16.112/90.238.116 bytes; mesmos oráculos/cleanup |
| memory-passed | Três scopes, outbox SIGKILL, evento perdido e noop11s; processo28/0 |
| replay-passed | A→AB/gap/replay HTTP/retired-envelope/rotaABA; dispatch2 e processo15/0 |
| memory-negative-path | Fixture violava contrato de subpastas Markdown; preservado |
| memory-negative-principal-oracle | Teste presumiu CONFLICT; produto rejeitou corretamente com INTERNAL_SERVER_ERROR e mensagem exata; preservado |
| replay-negative-ws-cursor-oracle | Teste presumiu novo input WS; tRPC conserva o original e recupera pelo journal HTTP; preservado |
| cold-negative-http-cleanup | Oráculos empacotados passaram; CLI falhou no closeAllConnections→close do servidor de fixture; negativo do comando, sem aprovar a campanha final |

`archive-sha256-initial.json` e `archive-sha256-replay.json` registram 50 arquivos RAW sem reescrita; `archive-sha256-ci.json` registra609 arquivos adicionais de CI/logs. Os paths internos dos relatórios conservam os ambientes privados originais; os manifestos mapeiam para cópias locais. Os hashes de cópia protegem integridade, não são assinatura de executor ou prova estatística.

`ci-desktop-ci-results.json`: **202 arquivos/1.147 testes/0 falhas**, inputs unchanged. `ci-files-index.json` liga cada arquivo ao output e receipt copiados. `typecheck-v36-extension-final.log`: typecheck global com exit0 observado pelo root, sem novas exclusões/supressões. `current-input-attestation.json` reconfere202 testes/2.158 inputs de suporte contra o CI. O CI199/1.135 da campanha base é histórico; o produto é o mesmo, os bytes do harness foram ampliados e não são declarados idênticos.

`audit-extensions-v36-with-ci-final.json`: **301 checks/0 falhas**. O auditor lê apenas arquivos arquivados, não relança app/testes nem reabre os bancos privados já removidos. A partir da raiz:

```sh
python3 docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/audit-extensions-v36.py --ci-proof docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/ci-desktop-ci-results.json --output /tmp/lilka-extension-new-audit.json
```

O output deve ser novo; não sobrescreve. R1/r2 do auditor e o teste negativo com CI199 foram preservados; R4 semCI e o relatório final comCI passaram.

CPU cold é instrumentada e inclusiva por processo entre os limites exatos da primeira/última invocação da fase. Inclui outras threads, intervalos e trabalho aninhados, não pode ser somada como custo exclusivo nem usada como comparação de latência. NULL→projetoHOME é a única transformação canônica admitida e está registrada explicitamente. `closed=false` no probe é snapshot antes da terminação; o zero de processos vem do supervisor, não desse campo.

Replay: o snapshot inicial comprova2páginas/6parts; o ledger final4páginas/11parts. Páginas são batches inteiros e a ressubscrição WS mantém0; o cursor real é HTTP. A prova não inventa paginação parcial da UI. Memória preserva dois scopes enabled assentados e um projeto disabled pendente/não projetado; não se deve drenar o disabled para deixar o relatório verde. Query/reconcile counts e entrega de foco OS não foram medidos.

**Não é aceite integral do plano.** H01 não implementa allowlist geral de loopback; normal Chromium, plataformas/captura nativas e gates de latência permanecem abertos. As novas provas não mudam os resultados dos soaks/R02 nem removem warnings.
