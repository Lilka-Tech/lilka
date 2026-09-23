# Project Memory — STATE

## Decisions (AD-NNN)

### AD-001 — Modelo de papéis binário: Manager / Non-Manager
- Data: 2026-09-18
- Contexto: RBAC do projeto (feature #1).
- Decisão: dois papéis apenas. Manager edita tudo, convida/remove membros, altera papéis, vê/gerencia secrets. Non-Manager trabalha no projeto mas sem convites, sem secrets, sem alterar papéis. Quem cria o projeto nasce Manager.
- Descartado: papel "Criador"/owner distinto, papéis custom, granularidade por recurso (code vs docs).

### AD-002 — Enforcement de permissão na requisição
- Data: 2026-09-18
- Decisão: permissão avaliada no momento da ação (alterar secret, convidar, alterar papel, editar config). Sem push/invalidação em tempo real. UI reconcilia no erro de autorização do próximo request.

### AD-003 — Secrets: vault cloud como verdade, cache SQLite local, keychain do OS
- Data: 2026-09-18
- Decisão: secret vive no vault cloud (source of truth). Projeto Pro baixa o valor sob demanda e cacheia em SQLite local. O cache local é cifrado em repouso usando o keychain do OS. `.agents` nunca contém valor de secret — apenas o id do projeto.
- Visibilidade por papel: Manager vê/gerencia; Non-Manager sem acesso.
- Revogar remove local + cloud (sem integração com provedor externo).
- Downgrade de plano: secrets ficam read-only (não são apagados).
- Auditoria: registrar criação, edição, revogação e revelação.

### AD-004 — `.agents` carrega o id do projeto para verificação de vínculo
- Data: 2026-09-18
- Decisão: o `.agents` versionável guarda o id do projeto; a nuvem valida membership + plano a partir desse id. Vínculo do compartilhamento Pro depende dessa verificação.
- Spike registrado (SEC-SPIKE-01): explorar compartilhamento de projeto Pro sem repositório git, via repositório remoto hospedado no Lilka Cloud.

### AD-005 — Modos de visualização: filtro de apresentação por tipo, preferência de perfil
- Data: 2026-09-18
- Decisão: a visualização de arquivos é um filtro por tipos (md, imagens, vídeos, office, código) na preferência do perfil do usuário. Só altera apresentação; edição continua livre. Nunca move/duplica arquivos. Presets: Dev/IDE (todos), Não-dev/Finder (enxuto), Doc (só md).

### AD-006 — Onboarding só semeia visualização
- Data: 2026-09-18
- Decisão: pergunta única no primeiro acesso (dev/não-dev) define apenas o preset de visualização inicial. Não atribui nem sugere papel. Editável depois. Default ao pular: não-dev (Finder-like).

### AD-007 — Migrar `api_project_member` para o modelo binário Manager/Non-Manager
- Data: 2026-09-18
- Contexto: `src/server/api/projects` já tem `ProjectMemberEntity` com roles `admin/editor/viewer` e enforcement por `ownerId` (`ManageProjectMemberUseCase.assertOwner`). O app ainda não lançou.
- Decisão: adotar o vocabulário canônico **Manager / Non-Manager** no `api_project_member`. Substituir o enum `admin/editor/viewer` por `manager/non_manager` (sem migração de dados legada, pré-lançamento). Owner do projeto (`ProjectEntity.ownerId`) é sempre Manager. Enforcement migra de checagem por `ownerId` para checagem por papel (Manager) via política, mantendo o padrão imperativo `require()` no topo de cada procedure.
- Descartado: manter admin/editor/viewer; construir modelo de papéis local paralelo no `lilka/projects`.

### AD-008 — Secrets reusam `SecretVaultPort` cloud como verdade; cache local via Electron `safeStorage`
- Data: 2026-09-18
- Contexto: `src/server/api/cloud/domain/services/secret-vault.service.ts` já expõe `SecretVaultPort` (AES-256-GCM) tenant-scoped com metadata. Não existe integração com keychain do OS.
- Decisão: o `SecretVaultPort` cloud é a fonte da verdade. O cache local (desktop) é novo e cifrado em repouso via **Electron `safeStorage`** (keychain do OS por baixo). Gating por nova capability `project_secrets` no `EntitlementPolicy`. Auditoria reusa o padrão de evento de auditoria existente.

### AD-009 — View-modes seguem o padrão client-side de arquivos ocultos
- Data: 2026-09-18
- Contexto: o filesystem local (`lilka/filesystem`) devolve listagem rasa sem filtro; filtragem de ocultos é client-side (`codeHiddenFilePatterns` em `appearance-schemas.ts`).
- Decisão: o filtro por tipo de arquivo dos view-modes é **client-side**, consistente com o tratamento de ocultos. O servidor continua devolvendo a listagem completa; o cliente aplica o filtro. A preferência de tipos persiste em `user-settings`.

### AD-010 — Onboarding e view preference como campo em `user-settings`
- Data: 2026-09-18
- Decisão: a preferência de visualização (preset + tipos) é um campo novo em `UserSettingsEntity`, adicionado pelo padrão de 4 passos (entity + DTOs + seed de migração + registro do seed). Onboarding apenas semeia esse campo no primeiro acesso.

### AD-011 — Lilka Cloud como fonte da verdade dos arquivos do projeto Pro, versionados por arquivo
- Data: 2026-09-18
- Contexto: feature `cloud-sharing`; cumpre SEC-SPIKE-01 (AD-004). Compartilhamento gerenciado sem git do usuário.
- Decisão: os arquivos de um projeto Pro vivem no Lilka Cloud como fonte da verdade; membros sincronizam cópia local (pull/push). Versionamento e resolução de conflito são **por arquivo** (last-write-wins com detecção de versão): push com base desatualizada é rejeitado com `conflict`, sem merge automático nem co-editing. Novo `CloudProjectFileEntity` com `@Unique(['projectId','path'])`, `version` e `state`; `updateIfVersionMatches` por arquivo (análogo ao `updateSnapshotIfVersionMatches` por projeto do `SyncProjectUseCase`). Store de blob segue o padrão do `CloudPublishedBundleStore` atrás de porta abstrata.
- Descartado: snapshot único de projeto para conflito; repositório git real hospedado no Cloud.
- Status: **implementada e verificada (PASS)** — ver `.specs/features/cloud-sharing/validation.md`.

### AD-012 — Preço por uso de dados (`storage_byte_hours`) sem teto rígido
- Data: 2026-09-18
- Contexto: feature `cloud-sharing`; decisão do usuário de espelhar o modelo de cobrança por runs.
- Decisão: o Pro de compartilhamento é cobrado **por uso de dados** (GB-mês, derivado do métrico inteiro `storage_byte_hours` no `UsageLedgerService` existente). A escrita **nunca** é bloqueada por volume (sem cota/teto rígido); o uso é medido e faturado. Métrica segue o padrão do `CloudRunBillingService` (`Math.floor`, pular quantity ≤0, idempotencyKey por período). Inadimplência/não pagamento cai no ciclo de downgrade (read-only + retenção).
- Descartado: cota rígida por projeto que rejeita escrita ao exceder.
- Status: **implementada e verificada (PASS)**.

### AD-013 — Ciclo de vida do compartilhamento: read-only + retenção + arquivamento
- Data: 2026-09-18
- Contexto: feature `cloud-sharing`; consistente com AD-003 (secrets read-only no downgrade).
- Decisão: no downgrade/expiração do Pro, os arquivos ficam **read-only** e membros perdem escrita; um período de retenção (env `CLOUD_PROJECT_RETENTION_DAYS`, default 30) mantém leitura sem apagar; após a retenção sem reativação, **arquivamento**; deleção só **explícita** pelo Manager. Reusa o **padrão** de estado+grace do `CloudDataLifecycleService` (não o serviço, que apaga tenant inteiro) via novo `CloudProjectSharingLifecycleService` escopado por projeto. Gating por nova capability `cloud_sharing` no `EntitlementPolicy`. Auditoria reusa `cloud_audit_event`.
- Status: **implementada e verificada (PASS)**.

### AD-014 — Web harness é um alvo Vite que reusa a subárvore React do harness; enforcement server-side
- Data: 2026-09-18
- Contexto: feature `web-harness-management`; gerenciar o harness pelo navegador (estilo Devin).
- Decisão: um novo alvo Vite (espelhando `src/client/website`) monta a subárvore React do harness existente (`HarnessLayout` + `sections/*`) sob `AuthProvider` + `TRPCProvider` + `ActiveProjectProvider`, apontando ao Cloud API. Desktop e web compartilham os mesmos componentes; o web omite chat e página principal. **Nenhum modelo de dados novo.** O `WebHarnessAccessGuard` é apenas UX; a **autorização é server-side** (routers já chamam `membership.require`, AD-001/AD-002).
- Descartado: UI web independente; servir o app `lilka` inteiro no navegador.
- Status: **implementada e verificada (PASS)** — ver `.specs/features/web-harness-management/validation.md`.

### AD-016 — Cognitive Runtime: System 1 paralelo a System 2, runtime como autoridade
- Data: 2026-09-18
- Contexto: feature `cognitive-runtime`; decisões rápidas em espaços enumerados vs raciocínio generativo.
- Decisão: `DecisionModelContract` é abstração **paralela** a `AiContract` (não estende AI SDK). O harness/runtime constrói estado e candidatos; System 1 **seleciona** entre opções já autorizadas — nunca concede permissões. Modos por agente: `none | shadow | authority`. Default `none` preserva comportamento legado. Integração via `CognitiveRuntimeTurnCoordinator` compartilhado entre model path (`AiAdapter`), ACP (`AcpStreamAdapter`) e agency steps.
- Descartado: Jev como conceito de domínio Agent/Agency; subagente silencioso para System 1; reescrita total do harness.

### AD-015 — Web harness só opera projetos que estão no Lilka Cloud
- Data: 2026-09-18
- Contexto: feature `web-harness-management`; o navegador não tem filesystem local.
- Decisão: o web só lista/gerencia projetos que estão no Lilka Cloud (gate via `useActiveProject().isShared`/`remoteId`); projeto puramente local não aparece. Isso cria a dependência de entrega **web-harness-management → cloud-sharing** (arquivos precisam existir na nuvem antes).
- Status: **implementada e verificada (PASS)**.

### AD-017 — Execution strategy determina o controlador do mesmo Agent
- Atualização: organização em quatro classes supersedida por AD-019; contexto histórico preservado.
- Data: 2026-09-19
- Status: superseded by AD-023. Contexto histórico preservado.
- Decisão: `system_2_only | system_1_first | system_2_first | system_1_only`; campo ausente preserva legacy. System 1 Only mantém o mesmo loop sem geração direta/indireta e encerra operações abertas/sem handler com erro explícito. DecisionMode continua política de participação/autoridade. O loop/tool executor existente é único; S1 First produz decisões fechadas ou escala uma etapa ao S2 e retoma controle. Jev permanece atrás de DecisionModelContract. S1 First em loops externos ACP/Copilot recebe fallback explícito; Only nunca usa esse transporte.
- Rejected: três tipos de Agent, duplicação de loop, benchmark neste pivot.


### AD-018 — Cognitive Policy versionada governa engines no runtime existente
- Data: 2026-09-19
- Status: superseded by AD-023. Os contratos de autorização, validação de efeitos e limites permanecem válidos; a topologia e a autoridade de configuração são substituídas.
- Decisão: o mesmo Agent tem uma Cognitive Policy opcional com rotas por operação e referências tipadas aos modelos, decision engines e ACPs existentes. Os quatro modos são presets editáveis; o label é proveniência. Runtime continua soberano sobre candidatos, permissões, schemas, efeitos, transições e limites. Invocações configuradas são limitadas a engine/operação, inclusive nos caminhos auxiliares e children.
- Razão: permitir composições inspecionáveis sem outro tipo de Agent, configuração duplicada de provider ou fallback oculto. Named children usam configuração própria; dynamic children usam snapshot explícito e acumulam denies ancestrais.
- Trade-off: o loop externo de ACP não aceita helpers internos que o adapter não executa; essas combinações são rejeitadas. Resumos gerados e compaction por modelos globais são desabilitados para policies explícitas; legacy mantém o comportamento anterior.
- Fonte: `.specs/features/cognitive-runtime/spec.md`, `design.md` e `docs/cognitive-runtime.md`.


### AD-019 — Composição livre e processamento editável de conversas
- Data: 2026-09-19
- Status: superseded by AD-023. A composição livre e a ausência de tipos distintos de Agent permanecem; Behaviors e rotas cognitivas deixam de ser autoridade de lifecycle.
- Decisão: engine principal e rotas configuradas governam o mesmo runtime. Nomes System 1/2 são proveniência dos seeds. Auxiliares reutilizam permissões advisor com contexto, ferramentas, consulta/transferência e limites explícitos. Configuração legada é migrada na persistência sem sobrescrever policies editadas.
- Decisão: agência comum de processamento, instalada por ação explícita e inativa inicialmente, cataloga acontecimentos e encaminha consequências independentes. Memória, conhecimento e instruções seguem destinos configurados e revisão existente; aplicar exige versão esperada e escopo correto.
- Rejected: quatro classes de agente; geração oculta; classificação exclusiva de assuntos simultâneos; seed obrigatório/inalterável; validação sintética apresentada como real.
- Open: integração Jev real sem credencial disponível; Cursor ACP autenticado excedeu timeout em duas chamadas reais. Demais validações continuam isoladamente.
- Fonte: `.specs/features/agent-composition/spec.md`, `design.md`, `tasks.md` e evidências por tarefa.

### AD-020 — Redesign de UI com React Bits: motion via primitivas centralizadas
- Data: 2026-09-20
- Status: decided.
- Decisão: React Bits é adotado via CLI shadcn (variante TS-TW), com cada componente versionado no repositório e reestilizado para consumir os tokens atuais (warm-lilac OKLCH, dark/light) — nunca cores hard-coded. Todo componente animado é envolto por primitivas de motion (`Reveal`/`Stagger`) que centralizam o respeito a `prefers-reduced-motion` num hook único (`useReducedMotion`) reutilizável pelos três apps.
- Decisão: sem 3D pesado (`three`/`ogl`) em `lilka` e `web-harness` por peso/perf no Electron; preferir CSS puro e, quando insuficiente, `motion` (framer-motion) com versão fixada. `three`/`ogl` só são aceitáveis no `website`.
- Rejected: adoção direta dos componentes React Bits sem camada de primitivas (reduced-motion e tokens duplicados por tela); fork/vendor do subconjunto como pacote interno.
- Fonte: `.specs/features/ui-redesign-reactbits/spec.md`, `design.md`, `tasks.md`.

### AD-021 — System 1 operacional usa executor fechado, contrato tipado e precedência explícita
- Data: 2026-09-21
- Status: superseded by AD-023. Contratos tipados, revalidação viva, journal e limites permanecem mecanismos genéricos; o controlador e nomes System 1/System 2 deixam de existir no domínio.
- Decisão: `ClosedAgentExecutor` é um controlador de primeira classe paralelo ao executor generativo, mas reutiliza o mesmo run, catálogo autorizado, materializadores, executores, journal e chat. `DecisionModelContract` negocia e preserva contratos distintos de `choice`, `score` e `noul`; provider adapters apenas traduzem wire formats e nunca executam efeitos. Propostas são construídas dinamicamente a partir do catálogo autorizado e argumentos vêm de resolvers genéricos com proveniência ou de input tipado retomável — nunca de receitas obrigatórias por tarefa.
- Decisão: na política efetiva, rota explícita do Agent vence o default do projeto por operação; comportamento de projeto desabilitado ou sem engine não apaga a rota do Agent. Denylists, filtros, confirmações e limites do projeto são cumulativos e só restringem. O runtime/UI usam o mesmo resolver e registram a proveniência, `effectivePolicyHash` e `capabilitySetHash`. Todo efeito é revalidado contra identidade, schema e permissão vivos imediatamente antes da execução.
- Decisão: System 1 Only não pode provocar chamadas generativas diretas ou indiretas. Conclusões e resultados são estruturados; ausência de argumento suspende e retoma o mesmo run por formulário tipado. A prova de generalidade exige o mesmo Agent/Harness/política/capability set em MCP, filesystem, Git local read-only e project knowledge.
- Rejected: adaptar Laya como `LanguageModel`; recipes por intenção; fluxo especial para MCP; política vazia do projeto como substituição silenciosa da composição do Agent; decisão do modelo como autoridade de execução.
- Fonte: `.specs/features/system-one-operational-agents/spec.md`, `context.md` e `design.md`.

### AD-022 — Escopo `user_project` de secrets: chave composta, precedência e sobrescrita por governança
- Data: 2026-09-21
- Status: decided. Estende AD-003/AD-008 (não os substitui); coexiste com os escopos `project` e `user`.
- Decisão: além de `project` e `user`, existe o escopo `user_project` — secret pessoal do usuário dentro de um projeto. É chaveado por `(scope, ownerId=userId, projectId, name)` **reusando a coluna `projectId`** já existente na metadata (sem migração de coluna nova); a unicidade passa a incluir `projectId`. Os escopos `project` e `user` permanecem inalterados.
- Decisão: autorização de `user_project` é por **membership do projeto** (qualquer membro gerencia os próprios secrets, sem exigir Manager, consistente com AD-001/AD-002); o dono é sempre o `userId` do chamador. Escrita (create/revoke) exige o entitlement `project_secrets`; leitura (list/reveal) é preservada no downgrade (mesma regra de AD-003).
- Decisão: a resolução em runtime de `${NOME}` segue a precedência **project → user_project → user** (shared permanece como fallback final). Um secret de projeto (equipe) **sobrescreve** o pessoal de mesmo nome — governança da equipe prevalece. Nenhum valor é renderizado ou logado (reafirma SEC-08/09).
- Rejected: coluna dedicada `scopeProjectId` (migração extra desnecessária); pessoal sobrescrevendo o projeto; exigir Manager para secrets pessoais.
- Fonte: `.specs/features/secrets/spec.md` (Fase 3), `design.md`.

### AD-023 — Lifecycle usa Hook + Action e uma única composição normal de Agent
- Data: 2026-09-22
- Status: decided. Supersede AD-017, AD-018, AD-019 e AD-021 nos pontos de topologia, autoridade de lifecycle e nomes System 1/System 2. Preserva seus contratos genéricos de autorização, efeitos validados, limites, journal, recuperação e rastreabilidade.
- Decisão: lifecycle automation é configurada como Hook + Action em escopos User, Project e Agent. Override resolve Agent → Project → User; composição executa User → Project → Agent. Cada operação captura um plano efetivo imutável e registra origem, condição, Action, efeito, falha e fallback sem expor conteúdo protegido.
- Decisão: o lifecycle possui cinco boundaries estáveis (`run`, `turn`, `context`, `model`, `tool`) com fases suportadas `before`, `after`, `error` e `cancel`. Eventos históricos como cron, compactação, prompt, subagente e permissão tornam-se origem/metadados ou estados de primitives existentes, não novos conceitos de domínio.
- Decisão: todo Agent usa sua sequência normal ordenada de Engines, Tools, hooks e Harness. Jev, modelos locais, GPT, Claude e ACP diferem por adapter e capabilities. Não existem estratégia estrutural, Hook, Action ou tipo de Agent System 1/System 2. Progressive disclosure é capability genérica do Harness. Outro Agent é exposto como Tool normal.
- Decisão: a migração é vertical e limitada. Cada boundary recebe o runtime novo, prova equivalência e remove sua leitura legada. O estado final não mantém fachada Behavior, compatibilidade runtime permanente nem dupla autoridade. `SystemBehaviorSettingEntity`, `BehaviorHookBindingEntity`, flags dedicadas e campos cognitivos/topológicos obsoletos são removidos depois da migração idempotente e validada.
- Rejected: cutover big-bang; renomear Behavior como fachada Hook; scheduler geral de dependências; código arbitrário in-process; `System1Action`; `AgencyAction`.
- Fonte: `.specs/features/hook-action-runtime/spec.md`, `context.md` e `design.md`.

### AD-024 — Agent único com adapter de decisão System 1
- **Decision**: Um Agent mantém a composição normal de Engines, Tools, hooks e Harness. Quando o Engine selecionado é um modelo System 1, seu adapter recebe a mensagem comum do usuário e escolhe a próxima operação por `choice` sobre Tools autorizadas, respostas padrão configuradas e ações terminais; depois de cada Tool, recebe a observação e repete o mesmo `choice`. Uma resposta padrão pode ser escolhida e enviada mesmo antes de qualquer Tool call. `score` não participa deste fluxo.
- **Reason**: A capacidade agentic deve vir do loop de decisões e Tool calls, não de texto gerado nem de um tipo separado de Agent. O mesmo Agent pode trocar de Engine sem trocar permissões, hooks, contexto ou experiência de chat.
- **Trade-off**: O adapter precisa materializar escolhas e argumentos a partir do catálogo vivo, manter observações limitadas e lidar explicitamente com entradas abertas. Jev não escreve prosa livre; texto elaborado exige Tool/Agent generativo configurado. Respostas padrão são saídas explícitas do Agent e podem encerrar sem efeito de Tool.
- **Scope**: Agent, Engine adapters, chat, Tool lifecycle, hooks, journal, streaming e inspeção da configuração. Não recria as estratégias ou tipos System 1/System 2 removidos por AD-023.
- **Date**: 2026-09-22
- **Status**: decided; clarifies AD-023 without superseding it.
- **Source**: `.specs/features/shared-agentic-decision-loop/context.md` e conversa com o usuário em 2026-09-22.

---

### AD-025 — Hook runtime prelaunch contract and model accounting

- **Date**: 2026-09-23
- **Status**: decided; revises the compatibility scope of AD-023 for `hook-action-runtime`.
- **Source**: user clarification on 2026-09-23.
- **Decision**: Lilka has not launched and has no users, so executable preservation of old Behavior settings is outside the release contract. The new Hook pipeline must let a controlled script or normal Agent with its configured Engine build/retrieve memory and compress context, then apply the validated result to the model request. Model invocations from Hooks outside ordinary chats must enter the existing usage and audit records with Hook/Action/execution provenance. Existing migration code is historical bootstrap code, not proof of accepted product behavior.

---

### AD-026 — System 1 decision loop as an Agent-owned editable graph

- **Date:** 2026-09-23
- **Status:** decided and locally implemented; independent validation PASS on 2026-09-23. See `.specs/features/configurable-system-one-loop/validation.md`.
- **Decision:** Each Agent with a System 1 Engine owns a versioned, provider-neutral decision graph. The current `choice` loop is materialized as an editable preset at Agent creation, including existing Agents through migration. The graph, not an adapter default, is the runtime authority for questions and transitions. Users author `choice`, `noul`, and `score` questions and connect outcomes to questions, authorized Tools, or terminal nodes through one diagram editor. Multiple true `noul` routes execute in configured priority order; terminal routes stop later work. Every run captures a graph revision. Provider adapters only translate typed requests and answers; authorization, effect validation, confirmation, and budgets remain runtime controls.
- **Reason:** The user needs to experiment with the full behavior of System 1 Agents through the interface without Jev-specific domain fields or hidden preset rules.
- **Rejected:** a fixed loop with editable thresholds, a separate ordered-list editor, a provider-wire JSON editor, and reapplying the preset after edits.
- **Source:** `.specs/features/configurable-system-one-loop/spec.md`, `context.md`, `design.md`, and user decisions on 2026-09-23. Clarifies AD-024 while preserving AD-023.

### AD-027 — Uma Engine escolhida na tela de Runtime do Agent

- **Data:** 2026-09-23.
- **Status:** decided; esclarece a apresentação e a edição de Runtime de AD-023 e AD-024.
- **Decisão:** a tela de Runtime permite selecionar a LLM mesmo quando o Agent ainda não possui Engine. Essa escolha grava uma única Engine de execução na sequência do Agent. Outros Agents System 1 ou generativos participam como Tools autorizadas em Capacidades, e não como uma segunda Engine nesta tela. O editor do fluxo de decisão aparece somente quando a Engine escolhida oferece `choice` (System 1); o Agent mantém seus Hooks, Tools e Harness ao trocar a Engine. As regras de sequência ordenada de AD-023 permanecem no domínio para outros consumidores, mas esta tela edita uma Engine ativa por vez.
- **Fonte:** esclarecimento explícito do usuário em 2026-09-23 e correção de Hooks/Runtime `a484b9dce`.

### AD-028 — Engines System 1 reutilizáveis no Workshop
- **Data:** 2026-09-23.
- **Status:** decided; supersede AD-026 quanto à propriedade e edição do grafo e AD-027 quanto à localização do editor.
- **Decisão:** o Workshop possui a configuração versionada de Engine System 1. O Agent escolhe um único backend de execução (modelo ou ACP); quando o modelo oferece decisões tipadas `choice`, escolhe uma Engine do Workshop. O grafo da Engine é copiado para o Agent como snapshot executável e atualizado quando a Engine muda. Uma Engine padrão é aplicada a novos Agents `choice`. A edição de perguntas, transições e limites pertence à Engine no Workshop, não ao Agent. O grafo no pacote portátil preserva o comportamento mesmo quando a identidade da Engine não está disponível no destino.
- **Motivo:** permitir experimentar e compartilhar a mesma configuração entre Agents sem esconder seleção de modelo ou ACP e sem manter editores duplicados.
- **Fonte:** correção explícita do usuário em 2026-09-23 sobre Workshop, ACP, Jev e layout.

## Handoff

> Nota: este arquivo é gitignored e compartilhado entre agentes concorrentes. As decisões AD-001..AD-015 acima foram restauradas após uma sobrescrita concorrente que as havia truncado. Não sobrescrever o arquivo inteiro — editar apenas a subseção relevante.

### ui-redesign-reactbits (concluída e verificada — PASS)
- **Feature**: `.specs/features/ui-redesign-reactbits/`. Redesign de UI com React Bits (motion design) nos 3 apps: lilka + web-harness (substituição inteligente sem mudança estrutural) e website (redesign estrutural). Tokens/tema atuais mantidos; só motion adicionado.
- **Status**: CONCLUÍDA. 22 tasks (T1–T22) + 1 fix pós-Verifier em 23 commits atômicos locais em `dev` (337018572..6e32172e2, intercalados com commits de outras features). Verifier independente PASS: 16/16 ACs com evidência; sensor 5/5 (M1 fechado por 6e32172e2); `validate_state.py` exit 0; `validation.md` escrito.
- **Decisão registrada**: AD-020 (React Bits via CLI shadcn variante TS-TW, reestilizado para tokens, envolto em motion primitives que centralizam prefers-reduced-motion; sem cores hard-coded; sem 3D pesado em lilka/web-harness).
- **Fundação criada**: `hooks/useReducedMotion.ts` (hook central, consolida o do website); `components/motion/{Reveal,Stagger,motion-tokens,index}`; classes de motion token-driven em `globals.css`. Website usa CSS leve (background/text-anim/micro-interações), zero deps novas (sem three/ogl/motion).
- **Limitações/decisões**: MCP do React Bits indisponível e CLI shadcn não funciona neste monorepo → integração manual token-aware (fallback do spec). RBUI-11: StreamingIndicator preservado (já era React Bits-style com reduced-motion + preferência por-conversa). RBUI-05 (verificação visual manual) delegado ao usuário.
- **Blast radius respeitado**: só commits locais em `dev`; git add estritamente seletivo por task; nunca tocou os ~274 arquivos não commitados de cognitive-runtime/composition (inclui ~127 linhas alheias em globals.css, intocadas). Sem push/deploy.
- **Baseline**: typecheck/lint têm erros PRÉ-EXISTENTES apenas em arquivos alheios (cognitive-runtime/harness WIP); zero nos 25 arquivos da feature. Build (inclui website) exit 0.

### agent-composition
- **Feature**: `.specs/features/agent-composition/`; redirecionamento explícito substitui evolução especial de System 2 Only.
- **Status**: implementação presente; verificação independente encerrada com FAIL para entrega completa: 18 critérios PASS e 3 PARTIAL (COMP-09/10/19). Não marcar concluída enquanto Jev e Cursor reais estiverem bloqueados.
- **Decided**: preservar alterações anteriores não relacionadas; reutilizar Agent, Agency, advisor permissions, Improvements e memória operacional.
- **Evidence**: LM Studio e Kiro reais; propostas de memória/instrução aplicadas em alvos isolados; Firefox com edição persistida. Regressão 755 pass/1 skip; gate independente 156 pass/8 opt-in skips; typecheck/build PASS; sensor 5/5. Contagens se sobrepõem. Ver `validation.md` e `t7-validation-evidence.md`.
- **Open**: configurar credencial Jev e executar suíte real existente; resolver timeout de inferência Cursor; repetir verificação dos três critérios parciais e reconciliar commits locais com a árvore previamente alterada. Código/testes permanecem sem commit em `dev`; nenhum staging amplo/reset. Gatilho automático de origem puramente decisória continua suprimido e explicitado; teste manual disponível.

### cognitive-runtime

- **Feature**: `.specs/features/cognitive-runtime/`, active CRU evolution; historical CRP evidence is preserved separately.
- **Phase / Task**: T16–T37 committed through ab04c436c. T38 fixes terminal recovery cleanup; T39 fixes existing nested Agency replay. T31 approval remains open.
- **Decided**: optional versioned policy; four editable presets; capability routing; explicit fallback/escalation and invocation/denies; named children own/dynamic snapshot; runtime-owned effects. Writer route absence, empty route and disabled writes are separate editable states.
- **Verified**: actual Qwen/ai-memory/Knowledge and Cursor/Kiro executions, persisted memory across restart, real browser/API/runtime events and writer-state reload. Native/Stryker exceed unchanged floors. Final independent behavioral sensor remains pending on the corrected implementation.
- **Clean suite**: ab04c436c passes 1172/1172 batches across 1266 files with zero failed/skipped batches, cache or retries. Individual platform/provider conditional skips remain separately reported; actual-provider opt-ins ran separately. This proof precedes T38 and must be repeated after the fix.
- **Current fix**: T37 retains interrupted Agency mission until checkpoint resolution. The verifier reproduced residual running records in AGENT/COMMAND and preparation failures before dispatch. T38 applies normalization in executor and the existing atomic terminal seam; runtime_audit owns it. T39 covers existing nested checkpoint fallback to entry and must resume the unfinished child without replaying completed roots/children; client_persistence_audit owns checkpoint/traversal in a separate scratch. Root owns spec/tasks, verifier remains independent.
- **Next step**: clean-gate and commit T38/T39; repeat clean full suite and independent verification/sensor; reconcile T31/spec/report and cleanup.
- **Limits**: no live Jev, vector or vision proof; ACP children unsupported. Actual engines and labelled protocol fixtures are distinct. Task-owned LM model unloaded and API server stopped after actual probes; downloads/configuration retained.
- **Workspace**: dev; local commits only. Concurrent unrelated changes remain outside task commits. Stage exact validated files/blobs only; STATE stays locally ignored and other handoffs/decisions must be preserved.

### cloud-sharing + web-harness-management (concluídas nesta sessão)

- **cloud-sharing: Execute CONCLUÍDO e verificado (PASS).** 12 tasks (T1–T12) em 12 commits atômicos na `dev` (51ef89c2d..810383d20, intercalados com commits de outros agentes). Verifier independente: 14/18 ACs com evidência direta + 3 spec-precision flags (P3 auditoria / fluxo reusado, não defeitos); sensor 4/4 mutantes mortos; `validate_state.py` exit 0. `validation.md` escrito. 3 lições candidatas destiladas (L-001..L-003).
- **web-harness-management: Execute CONCLUÍDO e verificado (PASS).** 7 tasks (T1–T7) em 7 commits (f10b2b1cc..bc1d5b887). Verifier fresco independente (author≠verifier): 8/8 ACs de client; WHARN-08..16 delegadas a enforcement server-side (AD-014); sensor 4/4 mortos; `vite build` prova o reuso do `HarnessLayout` no browser; `validate_state.py` exit 0. `validation.md` sobrescrito com análise independente.
- **Fix incidental** (commit 1f2f87eb1): `useProjectMembership.ts` comparava `myRole === 'admin'` (morto pós AD-007) → alinhado para `'manager'`; desbloqueou o `bun run typecheck` (era o único erro do projeto).
- **Blast radius respeitado**: só commits locais na `dev`; sem push/deploy; migração `1730000002400-CloudProjectSharing.ts` criada mas NÃO aplicada em DB real. T11 rodou `bun run generate` (regenerou `src/client/lilka/trpc/api.ts` com `cloudProjectFilesRouter`).
- **Nenhuma pendência**: ambas as features prontas. Migração precisa ser aplicada no deploy (fora do escopo local).
