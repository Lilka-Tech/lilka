# Validação da migração de memórias nativas

Data: 2026-10-04. Implementação na branch `codex/native-memory`, em worktree isolado a partir de `fc6d8dd2e71bbe3c86c77ec7448d98240a5b3c1d`. O checkout original e seu banco não foram migrados para validar a feature.

## Entrega por fase

| Fase | Tasks | Implementação e evidência |
|---|---|---|
| 0 | M0.1–M0.2 | Decisões e consumidores registrados no plano; worktree isolado para preservar a frente Action Surface |
| 1 | M1.1–M1.3 | SQLite com revisão, identidade, exclusão, settings por principal, busca paginada e outbox na transação. Testes reais de rollback e concorrência |
| 2 | M2.1–M2.4 | Markdown versionado, raízes canônicas, worker, importação, conflitos e tombstones. Clone fresco/existente, renomeações, falha/reinício, sync desligado/reativado e gate de exportação exercitados |
| 3 | M3.1–M3.4 | Tools nativas, principal por toggle, recuperação explícita por hook, propostas, curadoria, reavaliação e exclusão adaptadas |
| 4 | M4.1–M4.3 | Extração USER/PROJECT após resposta concluída, destino capturado, defaults idempotentes e escolhas antigas preservadas/revisadas. Hook→SQLite→reabertura com evidência real |
| 5 | M5.1–M5.3 | Árvore, principal, editor, busca, paginação, toggles, caminhos, conflitos e migração. Firefox com Nest/SQLite reais; detalhes em `native-memory-ui-validation.md` |
| 6 | M6.1–M6.3 | Prévia, backups com digest, checkpoints retomáveis e ativação durável. Conflitos de legado impedem o corte; alterações posteriores no legado não retomam autoridade |
| 7 | M7.1–M7.2 | Instalador/catalog/processos e APIs de runtime retirados; prompts, traduções, SDDs e testes reconciliados. Apenas leitores de legado e provas de manutenção antigas permanecem |
| Entrega | M7.3 | Validação local e publicação da feature branch; CI, PR, merge e deploy separados desta entrega |

O manifesto de recursos e o JSON de snapshot continuam responsáveis por configuração. Memórias viajam como arquivos no bundle do Harness; ID e tombstone de cada memória estão no próprio codec. SQLite e proveniência privada não entram no arquivo compartilhado.

## Contratos verificados

- PROJECT compartilha dados por projeto; USER resolve conta atual no servidor e usa identidade local estável offline. Asserções de principal rejeitam requests atrasados; não selecionam outra partição.
- `memory.md` é a única principal; demais documentos ficam em subpastas. Mover preserva ID, inclusive A→B→A e receptores que perderam passos intermediários.
- Auditorias acompanham o ID estável depois de mover uma memória; exclusão/reavaliação não atingem a nova geração criada no caminho original.
- Exclusão mantém dedupe sem conteúdo, impedindo que um retry antigo ressuscite o corpo. Tombstones removem título e proveniência; esquecimento confere revisão e readback dos arquivos.
- Falha ou raiz inválida da cópia não elimina o dado SQLite. Status mantém erro/pendência; exportação bloqueia projeção incompleta.
- Principal tem orçamento explícito de 24.000 bytes por escopo. Conteúdo excessivo gera degradação visível no contrato, sem truncamento silencioso. Leitura completa continua disponível por tool.
- Um toggle nativo escolhido explicitamente prevalece sobre hooks legados desativados, inclusive na entidade do projeto usada pela injeção.
- Optouts antigos por agente que não podem ser convertidos num único toggle exigem escolha explícita no layout. O compressor interno não cria um conflito de configuração do usuário.
- As seis tools recebem projeto, task e principal capturados pelo servidor. Parâmetros forjados não selecionam escopo; troca de conta bloqueia operações USER tardias também em modelo, System1, ACP e execução filha.
- Extração usa a curadoria existente com evidência vinculada à execução. Não adiciona recuperação automática das memórias secundárias.

## Verificações locais

- `bun run generate:ci`: contratos tRPC regenerados.
- `bun run typecheck`: passou.
- `bun run build:harness-fs`: biblioteca nativa compilada.
- `bun run build`: cliente desktop, website e runner compilados.
- Suíte ampliada de memórias, hooks, curadoria, histórico, propostas, geração e Harness: 1.007 passaram, 21 condicionais de plataforma, zero falhas em 229 arquivos (4.986 asserções), separando os três arquivos com falhas herdadas descritos abaixo.
- UI: 5 passaram em dois arquivos (24 asserções). Os testes do router estão incluídos na suíte ampliada.
- Testes da biblioteca nativa via `LILKA_CHECKPOINT_NATIVE_BINARY`: leitura SQLite, contenção e objetos Git verificados.
- Inicialização Nest e ToolsModule: passou. O seed antigo de worktrees tentou limpar um terminal legado com mudanças e recebeu a recusa protetora do Git; nenhum force foi executado.

A lista acima é evidência de execução local, após os ajustes finais. Não representa execução completa do CI. O Biome dos 98 arquivos de código e contratos modificados passou sem erros; o lint global continua com os mesmos 31 erros do baseline, sem novos erros.

## Pendências herdadas, reproduzidas no baseline

O baseline foi extraído com `git archive HEAD` em diretório temporário, com as mesmas dependências e a biblioteca nativa, sem mudanças da migração.

- `harness-projection-lifecycle.test.ts`: duas falhas de timeout em coalescência/retry já ocorrem no baseline. A suíte ampliada separou esse arquivo para não atribuir essas falhas à migração; a execução que o inclui continua vermelha.
- `acp-hidden-context.test.ts`: duas falhas na expectativa de rejeitar argumentos privados por HTTP; a ponte atual retira os argumentos e usa contexto do servidor, mas o teste exige HTTP 400. O mesmo resultado ocorre no baseline.
- `cognitive-memory-arguments-history.test.ts`: duas falhas na conversão do schema mock pelo SDK (`schema is not a function`), antes de executar as tools; também reproduzidas no baseline.
- Lint global: 31 erros de formatação/imports já ocorrem no baseline, em arquivos de outras frentes. O lint dos arquivos modificados é verificado separadamente. Não declarar o lint global verde nem alterar essas frentes nesta feature.

## Revisão e publicação

Revisão consolidada das três frentes: armazenamento/projeção, execução/hooks/histórico e UI/API. Achados corrigidos: identidade estável após move; restauração com nova identidade; principal capturado em todos os caminhos de tool dispatch; preservação do projeto do advisor; prevalência do toggle explícito sobre defaults legados. A rodada final cobre esses ajustes.

A publicação usa somente a feature branch `codex/native-memory`, pelo Access Broker. O registro do push é confirmado pela leitura do SHA remoto; não cria PR nem altera a branch principal.

## Limites da evidência

- Não executado CI remoto nem aplicativo Electron empacotado.
- Não executadas capturas Linux/GTK e probes condicionais fora da plataforma disponível.
- Backups e acervo ai-memory antigos são preservados. `nativeCleanup` informa cobertura de banco/cópia; não prova remoção física de Git, backup ou páginas livres do SQLite.
- Não há instalação de hooks em sessões de harness iniciadas fora da Lilka; isso permanece fora do escopo confirmado.
