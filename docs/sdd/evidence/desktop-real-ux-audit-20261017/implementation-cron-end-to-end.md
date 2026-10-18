# AUT04/AUT05 — scheduler local, retomada e DST

## Resultado verificado

O scheduler real disparou dois crons simultâneos, com backend Nest e executor determinístico local: agência terminou a task `f17a69ca-524b-44a6-be81-e27473738e62` como completed; conversa terminou o run `ae0f2a58-c917-4603-b051-34e6c7bf1fcb` como completed, com duas mensagens. Projeto sintético `625db57d-2cfb-4379-afd8-6c60ef0c309e`. Pausar ambos removeu os registros ativos e nextFireAt; após seis segundos adicionais, lastAttemptAt permaneceu idêntico. Não foi alterado relógio do sistema.

Firefox headless abriu o histórico do cron da agência e clicou Open task: rota apontou para task/agência/projeto corretos, com Completed e resultado sintético visível. O link Conversation abriu a conversa correta com resposta persistida. Artefatos: `aut04-real-scheduler.json`, `aut04-cron-task-inspection.png`, `aut04-cron-conversation-inspection.png` em `output/desktop-real-ux-audit-20261017/`.

## Correções de produto

1. `LinkAgencyToProjectUseCase` associava agência global à lista do projeto sem definir agency.projectId; a política dos triggers corretamente recusava o destino. Agora adota a agência no primeiro projeto e recusa recursos pertencentes ou já ligados a outro projeto. O UnitOfWork existente mantém adoção e vínculo na mesma transação e serializa escritores SQLite. Runtime API confirmou injeção efetiva do AgencyRepository: global `08aa4ee1-8411-4c32-97f3-9f3f8bccd6a4` foi adotada e um cron pausado aceito. O ID completo consta de `aut04-agency-adoption.json`.
2. `node-cron` 4.2.1 retornou janeiro de 2027 para a próxima ocorrência de 02:30 em março de 2026 no limite DST, e pulou a ocorrência de novembro. O adapter conserva validação node-cron e usa `cron-parser` 5.10.0 para calcular o instante real e armar o timer. A mesma ocorrência alimenta a UI. A dependência já existia transitivamente e foi declarada diretamente, sem mudar sua versão. A semântica anterior de AND entre dia do mês e dia da semana permanece preservada.

Política DST testada: horário inexistente avança pelo tamanho do gap (02:30→03:30); horário repetido executa uma vez. O próximo dia retoma o horário local usual. Nomes e ranges, domingo 7→0, getters locais com data UTC diferente e combinação sexta-feira 13 têm regressões específicas. O timer rearma antes do dispatch para permitir pausa pelo próprio callback.

## Testes executados

- Novos testes de scheduler/adoção: 5 pass, 17 assert antes da expansão da matriz de timezone; matriz final de scheduler: 3 pass, 16 assert.
- Regressões de LinkAgency, CronJobManager e FireCronTrigger: 16 pass, 1424 assert.
- Integração SQLite de adoção concorrente por dois projetos: 1 pass, 3 assert; exatamente um projeto adota e vincula.
- Integração SQLite em arquivo, três instâncias Nest sucessivas: 1 pass, 4 assert. Cron one-shot persistido vence enquanto app está fechado, é restaurado pelo mesmo syncRuntime do bootstrap, dispara uma vez e não repete após outro restart. Fixtures desativam synchronize após o primeiro boot para simular schema já migrado; nenhum banco pessoal é usado.
- `bunx tsc --noEmit` e `git diff --check`: clean.

Execuções iniciais distinguíveis: um backend antigo reproduziu a falha de transação que já havia sido corrigida pelo owner do harness; repetir com o código atual removeu essa falha. A agência inicialmente falhou porque o stub não emitia send_task; a fixture foi corrigida para emitir a transição terminal, sem relaxar a regra do produto.

## Cleanup e preservação

A sessão Firefox CLI `lilka-qa-plan` foi fechada. A fixture Vite/Nest 5176/54887, PID 65388, foi encerrada; os diretórios descartáveis da integração de persistência foram removidos. Cloud API 59401 e worker 60148 permaneceram intocados. Comparação read-only contra os sete hashes privados originais retornou allUnchanged=true para providers, ACP, custom tools, plugins, cache/vault local e chave local. A evidência contém somente resultados booleanos, sem valores ou hashes.
