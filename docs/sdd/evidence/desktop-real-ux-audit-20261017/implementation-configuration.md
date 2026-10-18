# Implementação de configuração, uso, áudio e memória — 17/10/2026

Alterações feitas na branch/workspace corrente, sem commits e sem ler, substituir ou publicar credenciais pessoais. Os testes abaixo usam adapters, SQLite em memória e corpus sintético. Nenhuma captura pessoal foi ativada. Testes de contrato não equivalem a OAuth/provedor real ou UI desktop empacotada; a evidência integrada de QA deve ser anexada pelo responsável pela rodada.

## Estado por tarefa

| Tarefa | Implementação e aceite verificado | Pendência real / camada de QA |
|---|---|---|
| CFG-01 | Diagnóstico `messageRouter.queryExecutorReadiness` usa o runtime efetivo resolvido, é somente leitura, informa `source=configuration` e `tested=false`, rejeita endpoint placeholder/chave ausente e aceita ACP/fallback válido. Composer consulta antes de limpar draft/anexos; servidor revalida antes de alocar run. Escopo de projeto é verificado. Catálogo marca templates sem autenticação. Unitários comprovam ausência de geração fantasma e preservação do draft. | Diagnóstico de configuração não comprova disponibilidade, quota ou autenticação atuais; conectar um backend não implica inference test. QA integrado deve exercitar backend real e recuperação. O contrato ainda não apresenta todas as observações de readiness por recurso/atualidade na UI. |
| CFG-02 | CTA Lilka Free deriva da configuração persistida e vira Gerenciar conexões. Chave candidata permanece em memória até validação do tester existente; falha, timeout e resposta antiga não promovem. Falha após escrita tenta restaurar a chave anterior se não houve edição concorrente. ACP direto valida candidato por handshake antes de atualizar, com timeout e stale guard. OAuth PKCE valida candidato sem fallback e promove em transação mantendo identidade; falha de banco faz rollback; callbacks de outro provider ou supersedidos não promovem. | Tester de API key existente testa endpoint de catálogo e não prova inferência/autenticação para todo catálogo público. Troca real de conta no runtime oficial GitHub Copilot está bloqueada quando já conectado: não há staging de perfil isolado neste contrato e reiniciar login poderia alterar credenciais locais. A implementação não promete rollback de arquivos mantidos por CLIs externos. QA real de substituição exige conta QA dedicada; nenhuma credencial pessoal foi trocada. |
| CFG-03 | Busca ACP controlada também filtra mapeamentos do perfil, normaliza acentos/case, prioriza instalados, mostra vazio e explica que mappings ocultos não são apagados. | QA DOM/teclado e smoke da conexão existente na rodada integrada. |
| CFG-04 | Decisão: interceptor nativo suporta filhos nativos; ACP não ganha conversão artificial em modelId. Discovery não anuncia ferramentas interceptadas quando falta `subagentDiscovery`. Guarda de filhos ACP permanece. Matriz abaixo. | Não implementa ACP→filhos e não declara equipe real por ACP. Filtros do catálogo/grants foram concluídos no lote posterior: sem nova seleção incompatível, grants existentes visíveis e remoção explícita. ACP→filhos permanece intencionalmente sem suporte; nenhum spawn foi simulado. |
| EVT-05 | Métricas de tokens são nullable, zero medido permanece zero; agregação mostra parcela medida e contador `unmeasuredCalls`; custo ausente permanece indisponível. UI explica que modelo exibido é selecionado, não comprovadamente reportado pelo backend. Labels servidor desconhecido deixam de trazer português fixo. | O responsável pela integração corrigiu a projeção ACP: contexto permanece separado de consumo, com `contextUsedTokens` nos metadados. Validar o resultado integrado no relatório raiz. QA com Cursor real e fixture medida continua necessário. |
| CLD-01 | Copy diferencia secrets gerenciados/cloud de locais Free e explica prerequisite remoto específico, sem reaproveitar aviso de Team secrets para administração cloud. Nenhuma compra/credencial foi acionada. | Matriz visual login/link/role/entitlement e fixture DEV autorizada pertencem ao QA integrado; não foi realizado deploy cloud neste lote. |
| QUA-01 | Novas mensagens UI, compaction, scheduler, permissões, scripts, browser, save e recuperação possuem EN/PT/ES; Usage remove rótulos portugueses nativos desconhecidos. | Metadados nativos Appearance e todos os erros de provider ainda não receberam migração completa para códigos/chaves por locale. Não declarar localização integral. |
| QUA-02 | Health diferencia transporte/HTTP/resposta inválida de ffmpeg/Whisper ausente; retry cancela tentativa anterior, tem timeout e não baixa modelo nem solicita microfone. Testa todas as quatro combinações de dependências e erros de transporte/schema. | POST multipart real origin dinâmica e recuperação visual desktop ainda devem ser comprovados na rodada integrada; microfone não foi solicitado. |
| MEM-01 | Binding `chronicleModelId` fica no `HistorySettingEntity` por principal+escopo, com migration aditiva idempotente. Snapshot da agência nativa recebe o modelo sem modificar agente/agência global. Router valida modelo tool-capable/imagem antes de habilitar; configurar binding não ativa captura. UI Chronicles e tool `configure_chronicle_runtime` usam o contrato, com principal capturado e escopo autorizado. Teste de duas contas comprova isolamento e rejeição de principal trocado. | QA de geração/publicação sintética pela UI e modelo real deve ser anexado. Corpus pessoal não foi capturado. Configuração sem modelo é bloqueada, não substituída por clone global. |
| MEM-02 | Query `historyRouter.attributionProjects` retorna somente projetos com proprietário igual ao principal atual. `assertProject` recusa owner NULL ou estrangeiro. UI substitui UUID manual por nome+ID curto, mostra projeto removido, preview origem→destino, consentimento separado e cancelar sem persistir. Armazenamento mostra MiB com bytes exatos. Saving mantém `policy.enabled` original. | QA DOM de seleção e regras app/domain/folder, corpus A/B e projeto removido na rodada integrada. Normalização/canonicalização de pastas continua no guard existente. |

## Matriz de subagents

| Pai | Filho | Estado deliberado |
|---|---|---|
| Loop nativo com contexto discovery | Modelo nativo tool-capable | Caminho existente suportado; não foi reprovado por `modelId` vazio se fallback válido. |
| Loop nativo | ACP | Guarda `external_loop_unsupported` permanece; não converter engine ACP em modelo. |
| ACP via workspace bridge sem interceptor | Ferramentas interceptadas nativas | Excluídas de discovery por falta do executor; não há sucesso simulado. |
| ACP | Tools próprias do provider | Perímetro do CLI/provider; grants Lilka não representam sandbox dessas tools. |

## Testes executados

- `bun test test/unit/server/lilka/free-setup/free-setup-orchestrator.service.test.ts test/unit/server/lilka/modules/models/domain/use-cases/query-ai-usage.use-case.test.ts test/unit/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.test.ts test/unit/client/lilka/features/console/transcription-health.test.ts test/unit/server/lilka/modules/acps/domain/use-cases/update-acp-provider.use-case.test.ts test/unit/server/lilka/modules/oauth-connections/domain/use-cases/connect-oauth.use-case.test.ts test/unit/server/lilka/modules/messages/domain/services/executor-readiness.test.ts test/unit/server/lilka/modules/messages/domain/services/executor-preflight-router.test.ts test/integration/server/lilka/oauth-connections/oauth-candidate-promotion.integration.test.ts` — **49 pass, 0 fail, 113 asserts, 9 arquivos**.
- `bun test test/unit/client/lilka/features/chat/chat-composer-command.dom.test.tsx` — **11 pass, 0 fail, 37 asserts**.
- `bun test test/unit/client/lilka/features/chat/ChatComposerPreparation.dom.test.tsx` — **1 pass, 0 fail, 6 asserts**.
- `bun test test/unit/server/lilka/modules/memories/domain/services/history-curation-runtime-readiness.test.ts test/integration/server/lilka/history-curation.integration.test.ts test/integration/server/lilka/history-curation-stage.integration.test.ts` — **6 pass, 0 fail, 80 asserts**.
- `bun test test/integration/server/lilka/history-source.integration.test.ts test/integration/server/lilka/history-capture-status.integration.test.ts test/integration/server/lilka/history-execution-journal.integration.test.ts` — **7 pass, 0 fail, 122 asserts**.
- `bun test test/unit/server/lilka/modules/messages/outbound/adapters/tool-set-builder.adapter.test.ts` — **31 pass, 0 fail, 95 asserts**; fixture de contexto nativo corrigida para não exigir anúncio de ferramentas inexequíveis.
- `bun run typecheck` — **passou** após geração integrada de contratos.

Os resultados são execuções distintas. Não são uma soma inferida de suíte integrada nem substituem evidência desktop/backend real.

## Revisão independente e correções posteriores

O revisor de browser/AUT identificou três falhas no lote de configuração/memória. Todas foram corrigidas antes do build final:

1. **Troca de conta durante preparação de Crônicas:** o batch agora passa o `chronicleModelId` do setting já capturado e o principal esperado. A validação rejeita mudança de conta antes e depois das consultas; não resolve binding da conta atual para evidência de outra conta.
2. **Troca para modelo sem imagens com Crônicas ativas:** tanto router quanto tool calculam a exigência de imagens a partir da captura e das regras já autorizadas antes de aceitar o novo binding. Falha não persiste o candidato.
3. **Deadline ACP sem encerramento do processo:** `discoverOptions` aceita `AbortSignal`; o timeout aborta e encerra subprocesso/readline. Validação de replacement usa `allowAuthentication=false`, não envia `authenticate` e não dispara login para promover o candidato.

Também foi ampliado o fingerprint da validação da API key para cobrir `name`, `baseUrl` e `authFields`, além da chave. Mudar endpoint durante a validação rejeita a promoção. Não há campo `updatedAt` em `ProviderEntity`; ele não é usado como uma revisão fictícia.

Retestes posteriores:

- `bun test test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts` — **69 pass, 1 skip, 0 fail, 229 asserts**. O skip existente é o caso de sandbox indisponível nesta plataforma; não indica prova de sandbox.
- `bun test test/unit/server/lilka/free-setup/free-setup-orchestrator.service.test.ts test/unit/server/lilka/modules/memories/domain/services/history-curation-runtime-readiness.test.ts test/unit/server/lilka/modules/acps/domain/use-cases/update-acp-provider.use-case.test.ts` — **22 pass, 0 fail, 57 asserts**.
- `bun run typecheck` — **passou** no estado posterior às correções.

Na revisão cruzada de AUT-05 foi identificado que o novo journal exigia `projectId NOT NULL`, embora cron pessoal de histórico use `projectId=null`. O achado foi enviado ao responsável; ele confirmou a correção por migration preservadora e teste de tick pessoal. O aceite final dessa alteração pertence ao relatório AUT/QA integrado.

### Pendências adicionais verificadas

- **Resolvido no lote adicional abaixo:** DTO/editor ACP passaram a expor apenas `envKeys`, com preservação mascarada, remoção explícita e CAS transacional.
- **Resolvido no lote final abaixo:** o candidato API key usa CAS no repositório, com expectedConfiguration no UpdateProviderUseCase e rollback condicional.
- **Resolvido no lote final abaixo:** o catálogo do editor aplica a mesma exigência de interceptor nativo usada pelo discovery, preservando grants e oferecendo alternativa por modelo nativo.


## Lote adicional CFG-02 — redaction e preservação ACP

- Todos os retornos de list/get/create/update/install/test/delete do `AcpRouter` passam por `toAcpProviderResponse`: `envData` é omitido e apenas `envKeys` é devolvido. O helper também remove valores conhecidos de mensagens de diagnóstico. A referência de provider nos DTOs de agentes segue o mesmo contrato de nomes de chaves.
- O editor abre a área de novos valores vazia. Exibe chaves existentes com máscara e checkbox de preservação. Desmarcar remove somente ao salvar; Descartar restaura a seleção e não escreve. Um replacement explícito ganha da referência preservada do mesmo nome.
- `preserveEnvKeys` é opcional: clientes antigos mantêm semântica explícita de replacement quando enviam `envData`. Referências desconhecidas são recusadas antes do probe. As chaves são resolvidas apenas no provider indicado, em memória, e nunca voltam ao cliente.
- `AcpProviderRepository.updateIfUnchanged` faz comparação e commit na mesma transação serializada. Mudança concorrente de configuração recusa o candidato; erro de banco mantém a versão anterior. O teste SQLite cobre promoção, snapshot antigo e rollback de escrita com trigger de falha.
- As tools `list_acp_providers` e `update_acp_provider` usam os mesmos contratos, sem instalação/login. A tool de update preserva nomes de chaves sem precisar ler os valores.
- O log de criação de ACP omite todos os valores de ambiente, independentemente do nome usado para a chave.
- A ação de recuperação do composer usa links do router do app, respeitando `HashRouter` no desktop `file://`.

Validação deste lote:

- Cinco arquivos de testes de redaction/router/tools/update/orchestrator/CAS: **12 pass, 0 fail, 79 asserts** (`/tmp/lilka-acp-redaction-tests.log`).
- `bun test test/unit/client/lilka/features/console/acp-environment-editor.dom.test.tsx`: **1 pass, 0 fail, 8 asserts**, incluindo textarea vazia, preservação mascarada, cancelar sem write e remoção explícita.
- Composer DOM: **11 pass, 0 fail, 37 asserts** após ajuste dos links de recuperação.
- `bun run typecheck`: **passou**; `git diff --check` dos arquivos ACP/UI passou.
- Ao rodar todas as suites antigas ACP no mesmo processo, o mock preexistente de `node:child_process` provocou `Export named 'execFile' not found`. O caso de delete executado isoladamente passou (**3 pass, 0 fail, 4 asserts**); não foi classificado como defeito da aplicação.

O bloqueio de readiness visto no QA de agências foi localizado na fixture: `ModelEntity` possui relation `provider`, mas a fixture salvava a propriedade não mapeada `providerId`, deixando o FK NULL. O responsável pela fixture corrigiu o seed para `provider: { id }`; não houve bypass de runtime de produção. Readiness também passou a tratar credenciais explícitas existentes como configuração utilizável mesmo diante de flag de template antiga, e não presume que todo provider customizado exige API key.


## Fechamento CFG-04, CAS de API keys e QA de Cursor

O catálogo de capacidades agora marca ferramentas interceptadas/advisors como indisponíveis para executor ACP, sem apagar grants existentes. A UI não oferece nova seleção; os grants já salvos ficam visíveis com motivo e alternativa de modelo nativo e podem ser removidos apenas por escolha explícita. O toggle de grupo exclui itens inexequíveis. O backend usa a mesma classificação `isStreamInterceptedToolName` do discovery. Um executor nativo primário com fallback ACP continua tendo catálogo nativo utilizável; a seleção efetiva do runtime mantém os guards do interceptor.

`ProvidersRepository.updateIfUnchanged` fecha a janela de concorrência entre validação e persistência da API key. `UpdateProviderUseCase` recebe a configuração contra a qual o candidato foi validado e faz commit condicional no mesmo transaction guard. Falha posterior de model sync restaura a chave anterior por CAS, inclusive removendo uma primeira chave quando antes não havia nenhuma. Se outro editor já escreveu, o rollback não sobrescreve sua configuração mais nova.

No pré-voo, o projeto de uma conversa existente é derivado da relação persistida quando o cliente ainda não enviou `projectId`. Projeto explícito conflitante é rejeitado; o guard de escopo continua ativo e o projeto derivado segue para a execução.

Retestes finais:

- Catálogo de capacidades: **16 pass, 0 fail, 63 asserts**.
- DOM de grants ACP: **2 pass, 0 fail, 6 asserts**, sem nova seleção e preservando seleção antiga com remoção explícita.
- Providers/Free setup: **23 pass, 0 fail, 62 asserts**.
- SQLite CAS de provider: **2 pass, 0 fail, 7 asserts**, incluindo editor concorrente, model sync falhando e chave anterior ausente.
- Router preflight: **3 pass, 0 fail, 7 asserts**, incluindo projeto derivado e conflito.
- `bun run typecheck` passou no estado final deste lote.

A revisão raiz também separou contexto ACP de consumo (`contextUsedTokens`) e localizou as descrições nativas de Appearance reproduzidas e o erro local de provider nos casos de QA. Esses ajustes fecham os casos observados, não demonstram localização integral de todo texto do produto.

A prova real de Cursor e o limite dos digests de configuração estão em [implementation-cursor-live-qa.md](./implementation-cursor-live-qa.md). Uma resposta real pelo ACP foi obtida sem novo login. O digest do cli-config mudou e não havia snapshot por campo anterior; não declarar credenciais/configuração integralmente imutáveis nem inferir quais campos mudaram. Nenhum novo prompt foi enviado após essa observação. Knowledge+Cursor real continua pendente como cadeia única.

### AUT01 — cópia privada autorizada do projeto legado

O fallback anterior só exportava JSON. Agora `cloneLocalProjectSnapshot` e a tool nativa `clone_local_project` reutilizam Build/ApplyProjectSnapshot e o UnitOfWork transacional existentes. O ator vem do contexto desktop ou do escopo confiável da tool, nunca do payload. São aceitos projetos do próprio ator ou legados locais com owner NULL e sem remoteId; ator ausente, dono estrangeiro e remoto sem dono são rejeitados. A autoridade é relida dentro da transação para impedir mudança entre exportação e criação.

A cópia recebe ID novo e owner do ator, visibilidade privada, pasta NULL, nenhum gitOrigin e nenhum vínculo remoto. Triggers são importados pausados, sem folderPath; guias de arquivo viram conteúdo managed, sem sourcePath. O contrato portátil existente redige credenciais e remapeia referências; a cópia não reivindica o original. A tela de erro dos Hooks oferece criação e link para Hooks da cópia. Uma pasta pode ser configurada depois por ação explícita no projeto novo; não é necessária para editar os Hooks.

Validação executada:
- `bun test test/unit/server/lilka/modules/projects/domain/use-cases/clone-local-project.test.ts`: 3 pass, 21 assert; ator NULL, foreign, remoto sem owner, cópia local e própria, paths/origins removidos e falha transacional.
- `bun test test/integration/server/lilka/projects/project-snapshot-comprehensive.integration.test.ts --test-name-pattern 'clones local legacy'`: 1 pass, 6 assert. SQLite real prova ID de Hook novo, owner original NULL preservado e nenhuma linha de projeto residual quando Apply falha.
- `bun test test/unit/client/lilka/features/hooks/ScopedHookConfiguration.dom.test.tsx`: 21 pass, 59 assert; CTA chama cópia e aponta para a rota de Hooks correta.
- `bunx tsc --noEmit`: clean; `bun run generate`: sucesso.

Limite: esta rodada verifica clone pelo serviço real e DOM. O clique Firefox contra backend recompilado fica com o QA integrado do root. Não executou clone em projeto pessoal nem modificou credenciais locais.

### Revisão independente KNO01 retry

Foram reportados dois defeitos concretos ao owner: upload sem header de idempotência ignorava a guarda do principal; e unlink fora da transação após rollback podia apagar um arquivo adotado por outra conexão. O owner corrigiu a autoridade para todos os uploads e reteve o arquivo reservado/hash para retry, sem unlink concorrente. Evidência reportada pelo owner: HTTP 3/3, retry 4/4 incluindo segunda conexão SQLite e Firefox 201 perdido→File preservado→Retry→uma fonte. Esses resultados foram recebidos do owner; não são uma segunda execução independente desta subagência.

#### AUT01 — QA Firefox real concluído

Firefox headless via Playwright CLI, fixture Nest/Vite isolada (`62002`/`5176`), sem cópia da base pessoal. O primeiro clique reproduziu falha no placeholder `agents.md` vazio: `Managed guide content is required`. Corrigido: clone omite placeholders sem conteúdo; guias com conteúdo portátil continuam managed. Teste unitário cobre ambos.

Na repetição, o botão **Create owned copy** criou `a1ed4f0a-e51e-478e-8741-d896ebb58821` a partir do legado local `e8486706-8529-430a-8295-48debff938c6`; **Open owned copy** navegou pela rota real para Hooks. A UI permitiu selecionar o delegado sintético e salvar um Hook. Readback independente no backend confirmou: original owner NULL e pasta intacta; cópia owner do ator QA, visibilidade private, localFolderPath NULL, remoteId NULL, gitOrigins vazio e um Hook persistido. A cópia portátil de provider contém somente ref/name/baseUrl/billingMode/authFields, sem API key. Nenhum prompt foi enviado ao modelo.

Artefatos: `output/desktop-real-ux-audit-20261017/aut01-clone-owned-hooks.png`, `aut01-clone-readback.json`. O link usa Link do router para funcionar tanto no BrowserRouter da fixture quanto no HashRouter do desktop. Testes finais: unit clone 3/23 assert; DOM Hooks 21/59 assert; integração SQLite 1/6 assert; teste tool valida ator confiável e escopo (não aceita ator do payload). Typecheck e diff-check clean nesta rodada.
