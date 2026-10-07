# Action Surface

## Contrato e ciclo

Para agentes System 1, o runtime observa o ambiente e materializa um conjunto contextual, limitado e executável de ações. O único primitive de decisão é `choice`. O modelo nunca recebe o catálogo completo de tools nem produz uma chamada de tool arbitrária.

```
observe → discover → Action Surface → choice → generate (se necessário) → execute → observe
```

`ActionCandidate` contém identidade, provider, descrição, argumentos fixos, campos geráveis declarados por JSON Schema e policy (`allowed`, `risk`, `requiresApproval`, `reversible`). `ActionSurface` contém versão, observations e candidates. O executor revalida versão, disponibilidade, schema, permissões, policy e argumentos fixos antes do efeito. Snapshots entregues ao consumidor são cópias. Uma mutação com resultado incerto interrompe o ciclo e bloqueia sua repetição no mesmo runtime.

O core em `messages/domain/action-surface/action-surface-runtime.ts` conhece somente `ActionProvider`. O registro compõe providers independentes; um novo domínio registra sua própria factory e implementa observation/discovery/execution, sem adaptar sua hierarquia à do filesystem.

## Providers e disclosure

- **Filesystem**: diretório atual, navegação, paginação, busca, seleção de arquivos e ações de leitura/escrita com targets vinculados. Realpath e revalidação impedem saída da raiz e troca por symlink.
- **Tools**: `search_tool` obrigatório antes da materialização de capabilities autorizadas. Enums/defaults/constantes finitos viram choices; conteúdo não enumerável vira campo gerável.
- **MCP**: busca lazy antes de recuperar schemas, materialização e execução usando o cliente e permissões existentes. Uma conexão indisponível permanece uma falha visível desse provider.
- **Skills**: busca, seleção, leitura de arquivos e scripts declarados no manifest. SKILL.md e universo de skills não são injetados antecipadamente.

A surface distribui espaço entre providers e, após uma ação, foca o provider selecionado. `surface:providers` retorna ao discovery entre domínios. O tamanho da surface deriva da janela de contexto do modelo (~150 tokens por candidato, cap 255); o loop de passos não tem teto configurável pelo usuário. Permanece timeout de discovery (`providerTimeoutMs`). Efeitos não usam uma corrida de timeout que possa abandonar uma mutação e repeti-la.

Integrações de domínio (Datadog, GitHub, etc.) entram como **plugins de Action Surface** — nativos shipped ou extensões — sem alterar o runtime. O provider genérico **MCP** permanece; expansões `mcp-exp:{mcpId}:{id}` são **inferidas** do catálogo de tools do MCP conectado (list/search + read/get), com listagem e paginação automáticas. Ver [MCP expansion](../integrations/mcp-action-surface-expansion.md). O state de choice do System 1 inclui `actionPath` (efeitos recentes + trace da surface). Cada passo do preset default envia **uma** pergunta `next_action`: discovery, efeitos autorizados, defaults e entregas `result:`/`item:` entram no mesmo catálogo (via `authorized_tools` + sources do grafo), sem validação intent/step.

## Plugins nativos e extensões

- **Registry:** `ActionSurfacePluginRegistryService` registra plugins no boot (`tools`, `mcp`, `skills`, `filesystem`, `orchestration`).
- **Catálogo:** `messageRouter.queryActionSurfacePlugins` alimenta a UI do agente; `enabledProviders` continua aditivo (desmarcar ≠ remover nativos).
- **Extensões:** componentes de plugin `action_surface` (manifest declarativo em `action-surface/manifest.yaml` ou runtime `sandbox`) vinculados ao agente via `bindPluginComponent`; resolvidos em runtime por `ResolveAgentActionSurfaceExtensionsService`.
- **MCP expansion:** inferência a partir do catálogo de tools; providers `mcp-exp:{mcpId}:{expansionId}` compõem junto ao provider `mcp` quando o agente tem permissão.

## Engines, agents e transporte

System 1 mantém seu engine exclusivamente `choice`. Sem gerador configurado, usa apenas candidates sem campos geráveis, inclusive no preset configurável. Navega, executa, observa e escolhe explicitamente um resultado para entregar. System 2 usa ferramentas nomeadas e seus schemas pelo stream generativo normal, respeitando os modos direto e descoberta do agente. Action Surface não controla System 2 nem ACP. Na geração delegada solicitada por System 1, somente os campos declarados são gerados; argumentos fixos nunca podem ser sobrescritos.

Advisors e subagents usam o mesmo runtime, com snapshots de skills autorizados, permissões atualizadas, limites de profundidade/passos/tokens e a raiz do workspace herdada explicitamente. Hooks e executores existentes continuam responsáveis pelos efeitos, preservando identidade de chamadas e resultados.

ACP recebe capabilities autorizadas pelo MCP `lilka-workspace`, com nomes e schemas reais, e rotas de agência pelo MCP `lilka-orchestration`. Filesystem e terminal usam o protocolo nativo quando suportado, evitando duplicação no bridge. Descoberta de ferramentas, MCPs e skills segue os modos configurados e as permissões do agente. O provider ACP também pode oferecer ferramentas próprias, independentes desse inventário; ausência de anexos Lilka não implica ausência dessas ferramentas.

## Gerador System 2 opcional para System 1

O Agent pode configurar um modelo generativo padrão separado, persistido em `generationModelId` (default System 2 para geração). Esse modelo não substitui o engine System 1 nem entra em sua sequência de fallbacks. Sem configuração, ações que exigem `generate` permanecem indisponíveis. Com configuração, o runtime oferece ações explícitas como `generate:tool:fixture_echo` junto das ações `choice` materializadas. O System 1 escolhe uma delas usando o mesmo primitive `choice`; somente depois da seleção o modelo System 2 recebe a ação selecionada, observations e o schema dos campos geráveis.

A geração não recebe tools nem pode escolher outro executor, target ou argumento fixo. O runtime valida os campos declarados e revalida permissões/policies antes do efeito. Falha de geração não executa a ação. Uma escolha sem campos geráveis não invoca o gerador. A delegação acrescenta uma chamada de modelo e consumo de tokens/custo conforme o modelo escolhido; não há geração antecipada para todo o catálogo. Os traces identificam `generate`, `delegated` e o modelo utilizado.

Na UI, **Agent Runtime → Optional System 2 generator → Default generation model** configura ou remove o modelo. Somente modelos explicitamente generativos aparecem no seletor. A disponibilidade muda visivelmente entre `choice` e `choice + delegated generate`; o catálogo de capabilities e seu tooltip refletem essa disponibilidade. Não há modal de Action Surface: providers e tamanho da surface são derivados em runtime a partir de permissões e do modelo choice. As páginas MCP/Skills explicam progressive disclosure. A inspeção da mensagem permite abrir o trace persistido de geração após recarregar a conversa.

Esse gerador padrão é exclusivo da seleção feita pelo System 1 e independente do transporte ACP. ACP e System 2 recebem suas ferramentas normais. A UI mostra classificações de Action Surface apenas para System 1, em uma linha secundária que preserva o nome completo de cada ferramenta.

## Configuração e migração

Agent Runtime permite habilitar providers e configurar `maxActions` (4–128), `maxSteps` (1–100) e `providerTimeoutMs` (100–60000). Defaults: 24, 16 e 10000. Habilitar um provider não concede capabilities; permissões existentes continuam necessárias. A UI explica disponibilidade em System 1/System 2 e apresenta classificação de capabilities. Policies de aprovação impedem que ações não autorizadas entrem na surface.

`agent.actionSurface` persiste apenas `providerTimeoutMs` quando necessário. Providers, tamanho da surface e passos derivam do runtime (permissões de capabilities + janela de contexto do modelo choice). System 1 não usa mais grafo de decisão configurável no Workshop.

No System 1, as fases observation, discovery, surface, choice, generate, execution e result chegam pelo stream existente e são persistidas. Telemetria de Action Surface fica na atividade recolhida e não divide palavras nem blocos Markdown da resposta. A inspeção recolhida por padrão apresenta os payloads com a proteção de segredos já usada na UI. Calls/results preservam a correlação original e continuam interoperando com tasks, advisors e subagents.

## Validação

- Regressão ampla de mensagens/child runtimes/ACP/core: 749 testes passando, 38 skips explícitos, sem falhas (109 arquivos). Os skips incluem integração opcional com Laya local e um recurso de sandbox indisponível nesta plataforma.
- Executores/tools/MCP/skills/catalog: 106 testes passando; inclui fixtures do cliente MCP com serviço de discovery real.
- UI/inspector/reducers: 28 testes; stream: 14; DOM otimista: 1. Suites com mocks/globais incompatíveis são executadas separadamente.
- Configuração/API/migração SQLite: 14 testes, além do fingerprint exato dos presets históricos e da preservação de edições.
- Browser E2E: 13 testes passando em NestJS + Vite + SQLite, com configurações salvas e recarregadas, discovery, choice, generate no System 2, geração delegada opcional no System 1, efeito real e traces persistidas. O fluxo delegado configura o modelo pela UI, verifica o readback da API, recarrega a configuração, executa uma única geração SDK sem tools e inspeciona o modelo/delegação no trace persistido. Modelos externos usam transporte determinístico; runtime e executores são reais.
- Typecheck, geração dos contratos tRPC, política do runner, análise de código morto e build de produção verificados. O build precisou de limite de memória de 4 GiB no runner.

Revisões corrigiram policies de buscas nativas, starvation em surfaces pequenas, argumentos vinculados de MCP, troca de symlink, execução incerta, IDs de chamadas, loop do preset após sucesso, limites e metadados de filhos, catálogo inteiro na entrega terminal, concorrência ACP e imports de DI removidos por configuração incorreta do formatter.

O snapshot preparado para commit também passou typecheck e 743 testes de mensagens sem depender das mudanças anteriores de modelos; somente o skip de plataforma permaneceu. Os arquivos alterados passam Biome. O lint global ainda aponta 13 erros em arquivos fora desta mudança, e dependency-cruiser mantém dois ciclos anteriores na UI de Hooks. O ciclo ACP introduzido durante a implementação foi removido.

A suíte local não comprova inferência de um modelo remoto real, disponibilidade de MCPs do usuário, CI remoto, distribuição Electron, deploy ou merge. Nenhum PR, merge ou deploy faz parte desta entrega.

See [validation evidence](action-surface-validation.md) for actual checkpoint, browser, persistence and remaining qualification failures.
