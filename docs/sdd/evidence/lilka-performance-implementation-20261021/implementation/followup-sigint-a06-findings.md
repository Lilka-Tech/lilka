# Follow-up H05 / A06 — fatos, correções e limites

Esta nota registra findings posteriores à V13. Não altera o ledger de resultados nem transfere aprovações V13 para um build posterior. O root continua responsável por typecheck, CI e execução packaged da revisão final.

## H05: interrupção do orquestrador

**Falha observada:** SIGINT no CLI encerrava o processo com o comportamento padrão, sem executar o finally; seis processos owned ficaram vivos. **Evidência:** `/private/tmp/lilka-quality-TmLXYk/artifacts/interruption-rescue.json`, produzido pelo root ao resgatar a árvore com identidade de PID/start e ancestry, TERM→KILL, confirmando zero restantes.

**Correção:** `runner/cancellation.mjs` instala SIGINT/SIGTERM cooperativos até o callback completo e seus finally terminarem; remove apenas seus próprios handlers. `runPackagedScenario(options.signal)` propaga abort para o cenário, recusa pre-aborted antes do primeiro spawn, mantém cleanup aguardado e registra cancelled, inclusive durante teardown. Um resultado tardio não sobrescreve cancelamento como PASS. O CLI precisa encaminhar o signal e manter fixtures/plataforma/ambiente no finally externo; a integração é responsabilidade do root/owner do CLI.

**Prova local:** 26 testes / 133 assertions em três arquivos, `/tmp/lilka-harness-sigint-final.log`; após limpeza do timer do teste, dois testes focados passaram em `/tmp/lilka-harness-sigint-timer-cleanup.log`. Um orquestrador Node real recebeu SIGINT e depois SIGTERM; aguardou o filho resistente encerrar e o marcador de fixture-close; a sentinela externa permaneceu viva. Nenhum Electron foi iniciado por esses contratos. SIGKILL externo não executa cleanup JavaScript; supervisão externa e evidência de resgate continuam necessárias nesse caso.

## A06: restart de perguntas pendentes

**Falha confirmada:** `readDurableDialogue` não tinha caller de recovery e apenas sintetizava interrupted_restart; o banco continuava pending. O runId de diálogo pode representar geração líder ou team e não deve ser inferido como chave de conversation-generation-run.

**Correção do backend:** gate único por DataSource e conexão SQLite concreta, chamado por onModuleInit e antes da primeira persistência/leitura. O gate é cacheado antes do primeiro await; no restart real da conexão ele é renovado. Em transação, apenas pending/outcomeNULL vira cancelled/interrupted_restart, sem hidratar payload ou chamar modelos. Perguntas atuais não entram no banco antes do gate; outra instância do coordinator na mesma conexão não revarre perguntas vivas. Terminais existentes permanecem imutáveis. Leituras de pending atual retornam outcome null, sem inventar restart.

**Limite:** a premissa é um backend proprietário por data root. Cache de conexão não constitui fencing entre dois processos independentes usando o mesmo arquivo.

## A06: budgets globais SQL e RAM

**Lacuna confirmada:** limites somente por run não impediam muitos runs de acumular diálogos/context-counters; essas duas tabelas estavam fora das seis tabelas da quota diagnóstica anterior.

**SQL:** `dialogue-storage-budget.ts` aplica 64 MiB / 100 mil linhas lógicas globais, com hard ceilings e opções menores para fixtures. Conta IDs/payload UTF-8, 256 bytes de overhead por pergunta e max(128, bytes do outcome), preservando uma reserva terminal aceita com o pending. O contador numérico de contexto custa somente seus metadados e identidade, pois não armazena novamente o corpo do contexto. Um ledger de custo por linha e triggers BEFORE/AFTER mantêm accounting incremental em INSERT/UPSERT/REPLACE/UPDATE/DELETE; SUM de conteúdo acontece na instalação inicial, não por write normal. Há índice por runId e índice parcial para pending. Não há autopurge.

Dados legados já acima do teto são preservados: crescimento é recusado, reduções/zero delta e terminal reservado continuam permitidos. Falhas e rollback não avançam o contador. Esse limite é lógico, não tamanho físico de SQLite/WAL/índices ou isolamento contra um administrador que altere deliberadamente os metadados internos do contador. Campos inválidos, inconsistências detectadas e triggers ausentes falham explicitamente.

**Prova SQL local:** oito testes / 40 assertions, incluindo duas conexões concorrentes, rollback/injeção, oversized IDs/outcome, cancelamento no teto, warm/reopen sem rescan, legado acima do teto, corrupção detectada, UPSERT/REPLACE com recursive triggers ligado/desligado. Log `/tmp/lilka-dialogue-global-storage.log`. Conjunto SQL + boot + RAM de então: 14 testes / 73 assertions em `/tmp/lilka-dialogue-storage-boot-final.log`; os testes posteriores do backend ampliaram esse conjunto.

**RAM e ownership:** stage dialogue de 8 MiB dentro do aggregate de 32 MiB, com limites de scopes/questions. A revisão independente identificou e o backend corrigiu: rollback concorrente de contexto não pode apagar a contribuição de outro produtor; falha ao reservar o primeiro payload não deixa scope vazio; destroy bloqueia ownership nova; getter SQL em voo precisa permanecer no pending e rejeitar retorno após owner fechar; read anterior bem-sucedido precisa manter seu crédito se uma leitura posterior falhar.

O incremento final `beginContextUse` mantém o owner ativo até o finally real de `generateLeaderAnswer`, além de writers/readers SQL. Isso cobre a janela entre cancelAll e settlement efetivo do answer stream. Fragmentos de resposta são cobrados antes da concatenação e limitados; reconstrução do prompt é cobrada antes das cópias. Release é idempotente e exige pending/users zerados. A revisão read-only final não encontrou novo bloqueio material nesse incremento. O backend reportou 70 testes / 311 assertions em `/tmp/lilka-a06-owner-final.log`, artefatos PdWMR9; execução e evidência pertencem ao backend.

## Próximo gate

Executar typecheck/CI e a variante packaged A06 pendente→crash literal→restart, verificando o terminal SQL antes de nova pergunta, provenance preservada, nenhum redispatch oculto e contadores reais voltando ao estado esperado. Depois reiniciar soak com checkpoints efetivos e cleanup confirmado. Contratos verdes não substituem essas execuções. Sandbox Chromium normal, PTY nativo, download/capture e Windows Job Objects continuam limites separados.
