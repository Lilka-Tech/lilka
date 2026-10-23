# Perfil nativo V31 — diagnóstico intrusivo, não aceitação de performance

O root executou `/usr/bin/sample` durante dois segundos no backend Bun privado observado, PID38782, com identidade/start previamente verificados. `sample-manifest.json` registra alvo, execução e fases antes/depois; `backend-terminal.sample.txt` preserva o relatório bruto. Esta análise documental não iniciou apps ou testes.

## Janela observada

A campanha4bxrDQ confirmou6004partes RAW duráveis em32511,47ms e canonical terminal em33983ms, intervalo aproximado1,47s. A coleta cruza esse restante de terminalização e cerca de0,53s posteriores, já envolvendo UI. Não isola uma única função ou query. O próprio profiler pode alterar escalonamento e latência; os tempos desta campanha são diagnósticos intrusivos e não constituem aprovação de performance.

## O que o stack mostra

O main thread tem1492amostras;928estão em `kevent64` (~62,2% das amostras desse thread). Vários threads Bun Pool, Heap Helper e JIT aguardam locks/condições. O SQLite nativo aparece em `sqlite3_step`, `sqlite3VdbeExec`, B-tree, preparação e leitura/escrita. No resumo de topo há161amostras em `pwrite`,146em `pread` e13em `fsync`.

Há espera por mutex em workers SQLite: por exemplo, Bun Pool2 tem367amostras de `Statement::Work_All` na cadeia de `__psynch_mutexwait`. Essas amostras são espera por lock, não execução de CPU SQL. O conjunto é compatível com finalização durável e serialização de operações enquanto outros threads aguardam. Não identifica qual statement, transação, trigger ou caller JS produziu cada amostra.

## Limitações

- **Não somar counts de threads como porcentagem de CPU.** O sampler observa simultaneamente threads ativos e adormecidos; o agregado de waits não é tempo de CPU, utilização de um core ou duração serial.
- Bun/JIT aparece majoritariamente como `???`, sem funções JavaScript ou IDs de query. Não é possível atribuir percentuais a `capture`, predecessor, reader, redaction ou outro método JS a partir deste arquivo.
- A janela cruza terminalização e UI; não mede somente o visitor nem toda a fase de persistência.
- Physical footprint `282.3M` e peak `448.4M` (unidades como reportadas pelo sample) são valores reportados para esse processo/janela. Não equivalem a heap JS, RSS, memória do conjunto inteiro, energia ou demonstração de ausência de leak.
- O perfil V31 **não explica retrospectivamente** a fase terminal CPU-bound de22,6s da V30. As comparações privadas de SQL/TypeORM e essa observação packaged são evidências separadas.
- Não há baseline estatístico, repetição suficiente para p95, equivalência de flags de produção ou medição térmica/GPU/ventoinhas nesta coleta.

Na preparação deste documento, a campanha packaged ainda executava exportações/reaberturas. JSON e Markdown iniciais haviam passado segundo o root; o caso completo, cleanup e gates posteriores permaneciam pendentes. Nenhum PASS integral de L2, SC ou plano é inferido deste perfil.
