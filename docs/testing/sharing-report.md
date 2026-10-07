# Validação multi-instância — 2026-09-19

Docker: rodadas completas de 31 cenários passaram. A rodada ampliada confirmou a correção de metadados e encontrou uma diferença de IDs locais na policy que impedia resolver conflitos de agents; a correção e a nova execução completa estão em andamento. O resultado executável fica em `reports/sharing/scenarios.json`; logs, healthchecks e mounts ficam no mesmo diretório.

## Harness e fronteira

`test/e2e/sharing` sobe dois servidores Nest reais, `lilka-a` e `lilka-b`, com contas, homes, SQLite, credenciais, caches e índices independentes. Os volumes comuns são somente o projeto e `.agents`. Um terceiro serviço fornece inferência externa determinística; a ferramenta `calculate`, o runtime ai-memory, a geração, persistência e sincronização são reais. Não há dependência do Vane nem montagem do home ou `.env` do desenvolvedor.

Compartilhados: definições de agents/agencies e versões, Skills de projeto, conversas duráveis com autoria/tool calls, Knowledge text/code e seus vínculos, memória de projeto via bridge e recursos do marketplace instalados ou copiados para o projeto. Privados: autenticação, segredos, endpoints, SQLite, checkpoints, índices, memória pessoal, Knowledge derivado/default, recibos/downloads pessoais do marketplace e seleção local de checkout. A matriz detalhada está em [sharing.md](sharing.md).

## Defeitos e correções

| Falha observada | Causa | Correção e regressão |
| --- | --- | --- |
| Recursos desapareciam ou ficavam desatualizados entre instalações | Checkpoint comum, ausência de atualização externa e vínculos de projeto ausentes | Checkpoints privados, polling por fingerprint e importação automática; E2E A↔B e `portable-multi-installation` |
| Corrigir um conflito persistente podia deixar o projeto esperando até cinco minutos | Backoff era consultado antes de verificar mudanças reais e não distinguia escrita do usuário de escrita do reconciliador | Mudança real de arquivo ou mutação externa cancela o cooldown; estado igual e escritas internas mantêm a proteção contra loop; regressões com filesystem, adapter/SQLite e relógio controlado |
| Steps apareciam sem pai durante importação | Leitura na mesma conexão SQLite antes do fim da transação | Coordenar leituras locais e mutações estruturais; regressão SQLite com barreira e E2E de grafo |
| Histórico conflitava/perdia referência entre bancos | IDs locais confundidos com portáteis, sequências concorrentes e mensagens não finalizadas | Referências locais resolvidas, journal com sequência sob lock e somente mensagens duráveis; integração com dois SQLite |
| Crash podia abandonar lock ou append parcial | Lock por arquivo sentinela e append sem recuperação | Lock liberado pelo kernel, marcador durável de append, fsync/rename; SIGKILL real e leitores concorrentes |
| Conversa importada não podia continuar pela UI | Checkout local obrigatório sem controle de seleção | Seletor explícito, DOM e browser E2E com envio real |
| Resposta podia aparecer antes da pergunta | Timestamps SQLite arredondados para segundos | Persistência com milissegundos; teste de adapter e ordem após reload no browser/Docker |
| Renomear/arquivar conversa podia regredir ou ser desfeito por seleção privada de checkout | Atualizações usavam o relógio SQLite com precisão de segundos; atividade privada e metadados públicos dividiam a mesma revisão | Relógio público separado, atualização local monotônica e baseline privado para detectar edições concorrentes; 11 regressões com SQLite real, incluindo CAS, migração parcial e edições com timestamps diferentes |
| Segunda Skill/clone travava toda sincronização | Fila de filesystem não reentrante em importação de múltiplos pacotes | Ownership reentrante, rollback dos dois pacotes e proteção de callbacks tardios |
| Knowledge não chegava à outra instalação | Definições apenas no SQLite local | Documentos portáteis de labs/text/code, IDs locais e reconstrução de índices; busca real, versões, remoção e isolamento |
| Memória exportada não podia ser restaurada corretamente | Namespace com ID local, ausência de API de import e limitações do reindex | Bridge por caminho lógico, API de import, runtime real para atualização e recuperação de restore interrompido |
| Restart falhava por trigger duplicado | Behavior também exportado como trigger genérico sem agencyRef | Remover representação duplicada, proteger import legado e reparar somente órfãos identificados; seed executado duas vezes e volume antigo recuperado |
| Restart gerava conflito sem alteração funcional | Migração preenchia sequência equivalente ao modelo primário | Projeção canônica equivalente antes/depois da migração; digest antigo preservado, sem reset de checkpoint |
| Resolver um conflito com a mesma configuração não convergia | A policy exportava o ID local do engine junto da referência portátil; A e B produziam digests distintos | Canonicalizar identidades exportadas pela referência portátil, preservando a resolução do engine local; regressão entre instalações com IDs distintos e resolução pela API |
| Sincronização podia observar bootstrap incompleto | Início por atraso fixo, sem saber se seeds terminaram | Marcador explícito de bootstrap concluído; regressão que não libera sync após falha de seed |
| Status concorrente falhava com referência portátil duplicada | Lookup e inserção de mapping não compartilhavam o coordenador SQLite do import | Resolução e mutações serializadas por conexão; regressão com 24 chamadas concorrentes em SQLite real |
| Arquivo inseguro bloqueava também a tela de diagnóstico | Status reinspecionava requirements após já detectar erro de sync | Retornar `incompatible` e `portable.sync.error`; testes com symlink real, schema incompatível e dependência não suportada, preservando os arquivos |
| Manifesto externo v999 era substituído por v1 durante sync | Publicação aceitava bytes novos sem validar schema nem versão lida | Validar schema e bytes esperados imediatamente antes de publicar; barreiras determinísticas com edição válida/v999 e checkpoint privado intacto |
| Filtro de Skills ignorava projeto solicitado | Router descartava campos já aceitos no DTO | Encaminhar filtros; isolamento entre projetos pela API |
| Agent podia chegar sem dependência executável | Filtro de snapshot descartava referências sem codec portátil | Recusar compartilhamento explicitamente antes de publicar; regressões negativas de MCP/custom tools/plugin e cenário Docker de MCP |
| Advisor privado com vínculo antigo podia escapar da checagem de escopo | Closure ignorava advisors já presentes nos links do projeto | Validar ownership antes da deduplicação; regressão com helper global/de outro projeto e round-trip de policy |
| Skill pessoal vinculada a um agent podia ser publicada indiretamente | Closure do snapshot incluía Skills de qualquer projeto/instalação | Exigir Skill do projeto compartilhado e clone explícito das demais; regressão negativa antes/depois e orientação no erro |
| Crash podia deixar uma Skill composta de versões diferentes | Publicação e remoção eram atômicas por arquivo, mas não pelo pacote | Staging completo, journal, troca de diretório e recuperação antes da leitura; seis regressões com processo encerrado por SIGKILL |

A auditoria do harness também corrigiu a aceitação de respostas após o prazo de convergência (quatro regressões com relógio controlado) e separou imagem/relatórios por namespace. Na compatibilidade de browser, um fixture de retry tentava finalizar por uma rota proibida; o grafo passou a ter um step terminal autorizado, preservando as verificações de dois attempts e feedback e acrescentando conclusão bem-sucedida.

## Execução e evidência

Comando reproduzível: `bun run test:e2e:sharing`. Lifecycle separado: `bun test/e2e/sharing/run.mjs setup|start|test|stop|cleanup`. Para depuração: `LILKA_SHARING_KEEP=1 bun run test:e2e:sharing`.

Checks executados:

```sh
bun run generate:ci
bun run typecheck
bun run lint
bun run build
cargo test --locked --manifest-path src/infrastructure/native/harness-fs/Cargo.toml
LILKA_TEST_RUNNER=node LILKA_TEST_EXCLUDE_POSTGRES=true LILKA_TEST_EXCLUDE_MEDIA=true LILKA_TEST_EXCLUDE_BENCHMARK=true LILKA_TEST_RUN_MUTATION=false LILKA_TEST_MAX_WORKERS=4 LILKA_REGENERATE_MANIFEST=true LILKA_TEST_SKIP_NATIVE=true bun test/scripts/run-full-suite.mjs
CI=true LILKA_UI_SUITE=full LILKA_TEST_TIMEOUT_MS=1800000 bun run test:bounded -- bunx playwright test --config src/infrastructure/repo/playwright.ci.config.ts
bun run test:portable-journal-scale
actionlint .github/workflows/sharing-e2e.yml
git diff --check
```

Compatibilidade já observada na revisão final de metadados: 1.193/1.193 lotes da suíte ampla, typecheck/lint/build verdes; 225/225 testes de browser antes das últimas alterações paralelas de UI, com nova rodada em andamento após corrigir o fixture de retry; 17 testes Rust; journal de 3 GiB/65.121 registros com aumento de RSS de 63,3 MiB dentro do limite de 96 MiB. Os logs preservam baseline, falhas intermediárias e correções. A suíte ampla usa as exclusões indicadas acima; PostgreSQL, mídia, benchmarks e mutation testing não são reivindicados como executados nessa rodada. Bootstrap/migrações SQLite são exercitados nos containers novos e recriados.

Os cenários Docker incluem A↔B de conversas e metadados, agents/agencies/versões/advisors, Skills, busca/remoção de Knowledge, memória real, marketplace, concorrência, restart individual/simultâneo, SIGKILL, symlinks, mudanças externas, schema inválido, dependências privadas e integridade/foreign keys dos dois bancos.

## Limites e arquivos

O contrato validado é filesystem compartilhado com locks/rename locais; NFS/SMB e resolução de merges Git não foram comprovados. Memória continua export/import explícito. Knowledge externo (arquivo/repo/URL/connector) e notes/artifacts não têm contrato portátil nesta mudança. Advisors do mesmo projeto preservam referências e políticas pelo novo codec; helpers privados/de outros projetos são rejeitados. Agents com MCP/custom tools/plugins sem codec recusam sincronização com erro explícito; não se promete portabilidade desses executáveis. Autenticação criptográfica do catálogo remoto e instalação de plugins não fazem parte do cenário Docker. O workflow CI foi adicionado e validado localmente, sem alegar execução hospedada.

A cobertura de advisors comprova referências e políticas com nomes estáveis de ferramentas built-in. Execução de advisors aninhados com nomes normalizados colidentes permanece não validada; seus aliases usam sufixos de IDs locais e podem exigir mapeamento adicional.

Edições externas do manifesto são detectadas por comparação otimista antes da publicação. Ainda existe um intervalo final entre comparação e rename para escritores que ignoram o lock; não se reivindica CAS distribuído nem atomicidade de todos os documentos juntos. As instalações Lilka cooperantes mantêm o mesmo lock durante o ciclo inteiro.

Arquivos principais: `test/e2e/sharing/*`, `.github/workflows/sharing-e2e.yml`, `package.json`, `harness/portable*`, `harness/history/*`, `harness-projection-refresh.service.ts`, `projects/domain/use-cases/*project-snapshot*`, `database/middlewares/sqlite-query-isolation.middleware.ts`, `knowledge-portable.service.ts`, `project-memory-text-bridge.ts`, `scoped-memory-mcp-gateway.service.ts`, `skill-filesystem.adapter.ts`, `ConversationWorkspacePicker`, adapters de mensagens e regressões em `test/unit`/`test/integration`. A documentação de arquitetura está em `docs/testing/sharing*.md`.

O checkout já continha alterações de outras tarefas; elas foram preservadas. Nenhum commit, push ou publicação foi realizado.


### Native memory migration follow-up — 2026-10-05

The former `project-memory-text-bridge.ts` helper listed in the historical file inventory above was unreferenced after the SQLite/native-memory migration and has been removed. Project Markdown sharing now follows the native store/projection/synchronization services and the Harness synchronization setting; the original report is retained as historical evidence, not a current runtime inventory.
