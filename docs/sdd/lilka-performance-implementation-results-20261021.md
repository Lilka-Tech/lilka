# Lilka — implementação final local V38

A implementação do escopo local foi concluída e revisada. A build atual passou no typecheck global, em **209 arquivos / 1197 testes, sem falhas**, e em **35 campanhas do app empacotado** com fixtures. Todas as campanhas atuais usam a allowlist estrita de portas loopback e confirmaram zero processos restantes no teardown. Nenhum modelo ou ACP externo foi usado.

A UI apresenta atividade desde o envio: **Enviando → Preparando/Aguardando modelo → Gerando resposta → Salvando resposta**. A fila mostra sua quantidade real. O usuário aceitou o custo de conclusão ACP observado anteriormente; essa decisão não equivale a uma medição de primeiro token. O cenário empacotado reteve a requisição e a confirmação reais para provar o feedback e o cancelamento durante a espera.

## Entrega e correções finais

- **Execução:** budgets por desktop/time/provider, fila limitada, journal com orçamento, replay durável, cancelamento e restart permanecem implementados e passaram na regressão atual.
- **Interface:** fundos estáticos e sem previews, histórico e detalhes limitados, editor e guests com lifecycle, feedback imediato e fases observadas.
- **Corridas corrigidas nesta rodada:** Stop antes da confirmação; fila durante confirmação pendente; confirmação antiga após A→B→A; envio de fila antiga após navegação durante uma consulta. O cancelamento tardio usa somente o `runId` confirmado e preserva erros/estado até a confirmação real.
- **H01 concluído no perfil macOS:** manifesto privado com SHA, nonce e identidade do run; 121 portas TCP por finalidade; nenhuma permissão `localhost:*` no perfil estrito; bridges Electron/backend e fixtures usam somente suas portas declaradas. Leases duram até o fechamento real; deadlines impedem promover cleanup incerto a sucesso.

O [registro de problemas](evidence/lilka-performance-audit-20261021/issues.json) contém os 60 achados anteriores e as quatro corridas adicionais PERF-61–64, com correções e evidências. Os erros do próprio harness permanecem no [ledger](evidence/lilka-performance-implementation-20261021/implementation/validation-harness-corrections-v32.json); tentativas negativas não foram apagadas ou convertidas em sucesso.

## Validação atual

| Camada | Evidência |
|---|---|
| Fontes e build | Fingerprint `7a6a785886eade989a5d6457db9de757ffa9ccfe8292f08c0965f29f85de39e7`; recibo com hashes do app e servidor |
| Typecheck | Global, sem exclusões ou supressões introduzidas |
| Componentes/contratos | 209 arquivos, 1197 PASS, 0 FAIL; inputs idênticos antes/depois |
| App empacotado | 35 campanhas: HTTP/ACP, fanout40/dois times, diálogo, falhas, fila, cancelamento/restart, journal/replay, memória, histórico, editor, browser e storage |
| UI durante ACP | Envio e confirmação retidos, fases reais, fila, cancelamento antes do ACK e durante initialize, erro de autenticação; zero prompts nos casos cancelados/de erro |
| Isolamento/cleanup | Portas exatas, provas positivas IPv4/IPv6 e sentinelas reais negadas; todas as campanhas atuais encerradas com zero processos restantes |
| Proveniência | 945 cópias verificadas por SHA256; build, relatórios, políticas, manifestos, negativos e saídas do CI preservados |

As sondagens negativas executam em Node sob a política herdada; os processos observados do app usam a mesma política. Isso não representa uma sondagem negativa independente em cada engine, autenticação de endpoint, usuário de SO separado ou prova universal para outras plataformas. O perfil usa `outerSeatbeltOnly`; o sandbox normal do Chromium continua um gate distinto.

Consulte o [resumo V38](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v38/summary.json), o [arquivo verificável](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v38/archive.json), o [estado das tarefas](evidence/lilka-performance-implementation-20261021/implementation/implementation-status.json) e a [revisão de aceite](evidence/lilka-performance-implementation-20261021/implementation/closure-v38-review-and-acceptance.json).

## Medições anteriores e limites do aceite

A comparação V36 permanece histórica: CPU média visível 53,38%→1,22% e footprint somado 932,32→600,80 MiB. O RSS foi inconclusivo. Startup aumentou 244,73 ms e conclusão do primeiro turno ACP aumentou 146,65 ms. São observações do host compartilhado, com limitações de atribuição e sem aceite estatístico de produção. Nenhum desses números foi renomeado como medição V38.

As três soaks independentes de 10/30/60 minutos e as dez comparações pareadas anteriores continuam vinculadas ao produto V36. A regressão V38 valida as mudanças atuais; ela não substitui essas medições por inferência. O [relatório V36 preservado](lilka-performance-implementation-results-v36-preserved.md) mantém os números, intervalos e fontes completos.

Permanecem gates de avaliação: configuração normal de produção/Chromium, execução e isolamento nativos Windows/Linux, PTY/TCC/captura, GPU/energia/temperatura, nova comparação controlada de startup/TTFT, atribuição dos owners e memória com dataset fixo. O [backlog residual](evidence/lilka-performance-implementation-20261021/implementation/residual-analysis-v36.json) direciona essa rodada. As ventoinhas não foram medidas como variável térmica. `/Applications/Lilka.app` e os dados pessoais não foram alterados.

## Reproduzir

```sh
bun run typecheck
bun --no-env-file test/harness/desktop/runner/run-ci-contracts.mjs
bun --no-env-file test/harness/desktop/runner/quality-smoke-cli.mjs dist-electron-out/mac-arm64/Lilka.app /caminho/recibo-da-build.json --outer-seatbelt-only --strict-loopback --local-campaign=optimistic-acp-feedback
```

O recibo deve corresponder à build e aos fontes atuais. Arquivos tipográficos privados exigidos pelo perfil devem ser fornecidos pelo argumento literal `--font-asset` usado nas campanhas arquivadas.
