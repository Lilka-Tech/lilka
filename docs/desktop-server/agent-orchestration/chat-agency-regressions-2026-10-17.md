# Correções de chat e agência — 17/10/2026

## Resultado

Correções implementadas na branch e no workspace atuais, preservando alterações anteriores. Três subagentes dividiram investigação, implementação e QA, com revisão cruzada dos fluxos ACP, Lilka Free e interface.

- **Lilka Free:** registra sucesso de execução, prioriza o último backend que respondeu, descarta candidatos com falhas durante cinco minutos e persiste seleção/cooldown em `LILKA_DATA_DIR/free-resource-readiness.json`. Gravação atômica contém hashes de configuração e classificações; não contém credenciais. Mudança de configuração invalida a observação anterior.
- **ACP:** desacopla o sinal de cancelamento da inicialização da vida útil da sessão aquecida. Um abort tardio após `finish` não encerra uma sessão pronta; cancelamento de execução incompleta encerra o transporte. Sessões com processo encerrado são invalidadas/substituídas.
- **Controles ACP:** o heartbeat devolve o estado atual e as opções nativas. O cliente sincroniza ao terminar a geração e ignora respostas antigas. Uma opção rejeitada mostra erro, restaura o valor e não persiste a seleção inválida.
- **Texto e raciocínio:** deltas normalizados são concatenados sem heurística de prefixos. Sequências como `a`, `a`, `b` preservam `aab`.
- **MCP:** sessões aquecidas recebem o identificador da geração atual para ferramentas, hooks e pausa do timeout. O diagnóstico de stderr permanece atualizado.
- **Interface:** superfícies opacas que respeitam o tema em criação de tarefa/step/agência/projeto, lista de projetos e versões. O grafo reenquadra quando o painel muda de tamanho. Sair da seção de agências remove sua seleção da URL e preserva a conversa.
- **Revisão global:** corrigidas inconsistências de tipos em export de secret, capability modes, schema portátil de interface generativa e escopo de secrets de scripts de skills.

## Evidências e comandos

Testes de cliente executados separadamente para isolar mocks de módulos: 79 passaram nos nove arquivos abaixo. O mock de `useAcpWarmSession` em initial-send foi atualizado após a introdução de `synchronize`.

```sh
bun test test/unit/client/lilka/hooks/useAcpWarmSession.dom.test.tsx
bun test test/unit/client/lilka/features/chat/acp-options-bar.dom.test.tsx
bun test test/unit/client/lilka/utils/stream.test.ts
bun test test/unit/client/lilka/utils/stream-event-state-subagent.test.ts
bun test test/unit/client/lilka/hooks/useConversationStream.cancel.test.ts
bun test test/unit/client/lilka/hooks/useConversationStream.queue.test.ts
bun test test/unit/client/lilka/hooks/useConversationStream.optimistic.dom.test.tsx
bun test test/unit/client/lilka/features/chat/initial-send-continuity.dom.test.tsx
bun test test/unit/client/lilka/hooks/conversation-stream-errors.test.ts
```

Rodada ACP do subagente: 93 passaram, um ignorado por plataforma, nenhuma falha. Inclui subprocesso ACP local real com duas mensagens, abort após finish, cancelamento silencioso, nova sessão e MCP stdio com SDK real para descoberta, execução e validação de argumentos.

```sh
bun test test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/acp-workspace-bridge.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/acp-process-manager.adapter.test.ts test/unit/server/lilka/modules/messages/domain/services/acp-warm-session.service.test.ts test/integration/server/lilka/messages/lilka-free-execution.integration.test.ts
```

Lilka Free: rodada final de quatro arquivos passou com 30 testes, incluindo a regressão do OpenCode HTTP. Há sobreposição com a rodada ACP, portanto esses totais não devem ser somados.

```sh
bun test test/unit/server/lilka/messages/free-resource-readiness.test.ts test/unit/server/lilka/messages/lilka-free-execution.test.ts test/unit/server/lilka/modules/messages/domain/services/acp-warm-session.service.test.ts test/integration/server/lilka/messages/lilka-free-execution.integration.test.ts
bun run typecheck
bunx vite build --config src/client/lilka/vite.config.ts --outDir /tmp/lilka-bugfix-renderer-build
```

TypeScript e build do renderer passaram. Build mantém avisos de chunks grandes. Biome direcionado passou após formatação, com warnings existentes de nomenclatura de APIs e acessibilidade. `git diff --check` passou.

A suíte existente ACP UI passou no Firefox: dois testes. A configuração temporária `temp/bugfix-acp-firefox.config.ts` usa Firefox 1544 já instalado. A configuração original exige Chromium ausente neste Mac.

QA visual: Firefox validou os temas claro/escuro, redimensionamento `1100 → 500 → 1100`, fundos opacos e cards do grafo. Os testes de interface/navegação relacionados passaram. Screenshots em `temp/visual-qa/agency-*-500.png`, `task-*.png` e `step-*.png`. Reprodução: servidor `bun temp/visual-qa/server.ts` e verificação `bun temp/visual-qa/check.ts`. A fixture renderiza componentes reais com dados controlados e conteúdo simplificado do formulário; não testa submissão backend.

## Limites

As rodadas iniciais usaram subprocessos e fixtures locais. A validação posterior executou também o Cursor autenticado real pelo `AcpStreamAdapter`, com workspace temporário, ferramentas locais controladas e sem publicar conteúdo ou alterar configurações compartilhadas.

Cursor real: primeira e segunda mensagens na mesma conexão responderam `FIRST_OK` e `SECOND_OK`; a chamada MCP `qa_ping` retornou `LILKA_MCP_OK` e foi confirmada no dispatcher com o identificador da geração. O cancelamento após texto real (`Is`, dez eventos recebidos) terminou com `AbortError`; uma nova sessão respondeu `RESUMED_OK`. Os quatro checks finais passaram. Evidência sanitizada: `temp/cursor-real-smoke-result.json`, rodada iniciada em `2026-10-17T14:13:20Z`.

O teste de opções nativas no Cursor real passou: troca de modelo, substituição dinâmica dos parâmetros e mudança independente de esforço (um teste, nove asserts). O teste agora usa workspace temporário.

```sh
LILKA_RUN_REAL_CURSOR=true LILKA_CURSOR_COMMAND=/Users/caleul/.lilka/acp/cursor/dist-package/cursor-agent bun test/scripts/validate-cursor-runtime.ts
bun test test/integration/server/lilka/acps/cursor-parametrized-model.integration.test.ts
```

Essas evidências comprovam Cursor e o transporte MCP local conectado ao Cursor. Não comprovam todos os servidores MCP externos do usuário.

OpenCode real `1.18.32`: `initialize`, criação de sessão e descoberta de opções funcionaram. Duas inferências pelo protocolo ACP retornaram erro `-32603/APIError` com a restrição `OpenCode's free tier can only be used from within OpenCode`. A rejeição é do provedor/modelo e não comprova falha de transporte ACP. A classificação de readiness foi corrigida para `model-unavailable`, com orientação para escolher outro recurso/modelo compatível, em vez de instrução incorreta de autenticar ou renovar quota. Há regressão específica passando.

A validação real encontrou uma falha adicional na política de seleção gratuita: o catálogo ACP do OpenCode usa `openrouter/openrouter/free`, enquanto a preferência reconhecia apenas `openrouter/free`. A política agora reconhece ambos e prefere o roteador gratuito a modelos gratuitos individuais. Com essa correção, o OpenCode real respondeu `LILKA_QA_OK` em duas mensagens consecutivas e manteve o transporte ativo. As 14 regressões de readiness/seleção passaram.

Na rodada completa do OpenCode real, as duas respostas chegaram em 2.489 ms e 3.435 ms. O cancelamento após 184 caracteres reais lançou `AbortError` e encerrou o transporte; uma nova sessão respondeu `LILKA_RESUME_OK` com transporte ativo. A chamada MCP `qa_ping` não concluiu no limite de 20 segundos. O log do provedor registrou `Rate limit exceeded: free-models-per-day` e erros de crédito/max_tokens. Nenhuma nova inferência nem compra de créditos foi feita depois dessa evidência. Portanto **MCP no OpenCode real permanece sem comprovação**; o sucesso de MCP no Cursor e nas fixtures não substitui essa etapa.

Evidências sanitizadas: `temp/opencode-real-free-evidence.json` e `temp/opencode-real-configured-evidence.json`. Runner manual opt-in, com configuração/auth existentes copiados somente para um diretório temporário removido ao final, MCPs pessoais desligados e exit code de falha se os critérios não forem cumpridos:

```sh
LILKA_RUN_REAL_OPENCODE_QA=1 LILKA_REAL_QA_TIMEOUT_MS=20000 LILKA_REAL_QA_OUTPUT=temp/opencode-real-free-evidence.json bun test/scripts/opencode-real-smoke.ts --free
bun test test/unit/server/lilka/messages/lilka-free-acp-options.test.ts test/unit/server/lilka/messages/free-resource-readiness.test.ts
```

O comando real depende da quota atual e pode falhar; não integra a suíte padrão. TypeScript e `git diff --check` passaram após as correções desta rodada.

O modelo pessoal `9router/Main` foi testado separadamente e não respondeu: tanto o adapter quanto o protocolo direto registraram falha de conexão. Uma verificação independente neste Mac confirmou `curl: (6) Could not resolve host: llm-proxy.lilka.tech`. A configuração pessoal não foi alterada; esse destino depende de resolução DNS/acesso externos.

A divergência de cópia de `decisionGraph` foi esclarecida no histórico: o commit `56c70f3cd7a2bb9e974b7d1eac18d10b79b94873` removeu explicitamente `decisionGraph`/`actionSurface` da entidade, da cópia e da inspeção. O teste legado foi atualizado para exigir o contrato vigente, isolamento das ferramentas entre projetos e diagnóstico `system_one_removed`. Foi adicionada cobertura de cópia generativa suportada. Nenhum comportamento de produção removido foi restaurado.

Validação complementar: 18 testes de cópia/inspeção/topologia e 14 testes MCP passaram.

```sh
bun test test/unit/server/lilka/modules/agents/copy-agent-hooks-portably.test.ts test/unit/server/lilka/modules/messages/domain/services/generic-runtime-inspection.test.ts test/unit/server/lilka/modules/agents/inbound/dtos/agent-topology-contract-removal.test.ts
bun test test/unit/server/lilka/modules/mcp/domain/use-cases/execute-mcp-tool.use-case.test.ts test/unit/server/lilka/modules/mcp/outbound/adapters/mcp-connection.adapter.test.ts test/unit/server/lilka/tools/outbound/adapters/mcp-tool-client.adapter.test.ts
```

Não houve publicação, commit ou alteração de tickets. Os testes reais enviaram somente prompts controlados aos provedores; a troca posterior da configuração pessoal do OpenCode foi expressamente solicitada e está detalhada abaixo.


## Troca persistente do OpenCode e ferramentas nativas

Por solicitação explícita do usuário, OpenCode foi migrado para `anthropic/claude-haiku-4-5-20251001`, com a credencial Anthropic existente. A configuração principal e `small_model` foram salvos em `~/.config/opencode/opencode.json`. O cadastro ACP apontava para um executável inexistente em `~/.lilka/acp/opencode/opencode`; passou a usar o binário existente `/Users/caleul/.nvm/versions/node/v24.13.0/bin/opencode`.

Os dois agentes `General opencode` receberam o modelo validado. Uma conversa ainda selecionava `composer-2.5`/modo `agent` do Cursor; essa seleção foi migrada, removendo o modo incompatível. As demais conversas herdam as opções dos agentes. A releitura confirmou os valores e `PRAGMA integrity_check` retornou `ok`. O status de teste do cadastro OpenCode foi atualizado para `ok` após a integração real. Backup privado anterior à troca: `~/.local/state/lilka/opencode-provider-switch/20261017T142655Z/`.

A verificação final iniciou um novo processo sem `acpOptions.model` de teste. `savedConfiguration.model`, `savedConfiguration.smallModel` e o modelo descoberto pelo ACP coincidiram com a configuração persistida. O teste usou os módulos reais de mensagens/projetos/ferramentas, SQLite isolado e uma ferramenta nativa real:

`AcpStreamAdapter → lilka-workspace MCP → descoberta de ferramentas → WorkspaceToolDispatcher → list_projects → QueryProjectsUseCase → repositório`.

O dispatcher executou `list_projects` uma vez. A resposta do modelo trouxe `ACP_NATIVE_PROJECT_02385d15` e `8295777d-137a-4f0b-8001-89ee77d587c2`, iguais ao readback do projeto aleatório da fixture. O prompt não continha esses valores. Não foi usado `qa_ping` nem executor stub nessa comprovação. Integração real: um teste, seis assertions, nenhuma falha. Evidência sanitizada: `temp/real-acp-native-tools-result.json`. As cópias temporárias de autenticação/configuração foram removidas.

A inspeção das permissões persistidas encontrou 68 permissões em cada agente OpenCode, incluindo `list_projects` e `list_agents`. Essas permissões não foram ampliadas; apenas `list_projects` foi executada nesta prova.

Foram corrigidos também:

- Repasse do escopo confiável de projeto/agente no fallback da bridge MCP, exercitado com dispatcher real.
- Limpeza de `conversation.acpOptions` ao trocar de agente, para não aplicar opções Cursor ao OpenCode.
- Descarte de respostas pendentes de configuração após trocar agente, conversa ou sessão.

Regressões: 79 testes passaram/um ignorado nas suites ACP; 31 passaram nas suites de conversa/controles ACP. Biome direcionado e `git diff --check` passaram. O typecheck global atual está bloqueado por alterações concorrentes em `hooks/inbound/dtos/hook-configuration.dto.ts` e `hooks/outbound/migration/deterministic-hooks-migration.seed.ts` (narrowing de `ConditionInput.path` e update TypeORM); log `temp/opencode-provider-switch-typecheck.log`. A integração real e os testes acima passaram apesar dessa pendência global.
