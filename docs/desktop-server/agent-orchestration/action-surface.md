# Action Surface

## Contrato e ciclo

O runtime observa o ambiente e materializa um conjunto contextual, limitado e executável de ações. O único primitive de decisão é `choice`. O modelo nunca recebe o catálogo completo de tools nem produz uma chamada de tool arbitrária.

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

A surface distribui espaço entre providers e, após uma ação, foca o provider selecionado. `surface:providers` retorna ao discovery entre domínios. Há limites explícitos de ações, passos e timeout de discovery. Efeitos não usam uma corrida de timeout que possa abandonar uma mutação e repeti-la.

Não foram criados providers nativos de Datadog ou GitHub. Suas capabilities existentes continuam disponíveis por tools/MCP; o registro suporta providers específicos, incluindo um fixture de domínio que valida a extensão sem filesystem.

## Engines, agents e transporte

System 1 usa apenas candidates sem campos geráveis, inclusive no preset configurável. Navega, executa, observa e escolhe explicitamente um resultado para entregar. System 2 escolhe na mesma surface e só então gera os campos declarados; argumentos fixos nunca podem ser sobrescritos. Nenhum dos dois utiliza score, booleano ou chamada livre de tools como decisão concorrente.

Advisors e subagents usam o mesmo runtime, com snapshots de skills autorizados, permissões atualizadas, limites de profundidade/passos/tokens e a raiz do workspace herdada explicitamente. Hooks e executores existentes continuam responsáveis pelos efeitos, preservando identidade de chamadas e resultados.

ACP transporta capabilities fornecidas pelo Lilka como `choice`; uma ação selecionada pode expor temporariamente `provide_generated_fields`, que apenas preenche seu conteúdo. Native filesystem/terminal e MCPs brutos não são fornecidos pelo Lilka. Capacidades internas de um engine ACP externo continuam sob controle desse engine: Lilka não pode garantir seu primitive de decisão interno. Rotas de agência são descobertas conforme o workflow autorizado.

## Configuração e migração

Agent Runtime permite habilitar providers e configurar `maxActions` (4–128), `maxSteps` (1–100) e `providerTimeoutMs` (100–60000). Defaults: 24, 16 e 10000. Habilitar um provider não concede capabilities; permissões existentes continuam necessárias. A UI explica disponibilidade em System 1/System 2 e apresenta classificação de capabilities. Policies de aprovação impedem que ações não autorizadas entrem na surface.

`agent.actionSurface` é validado pela API e persistido em SQLite; duplicação, snapshots de projetos e importação/exportação portátil preservam a configuração. Migrações são idempotentes. Somente presets históricos exatos são atualizados automaticamente; grafos personalizados são preservados. Grafos legados com score/booleano, chamadas fixas ou argumentos manuais exigem restauração explícita do preset compatível, indicada no editor.

As fases observation, discovery, surface, choice, generate, execution e result chegam pelo stream existente e são persistidas. A inspeção recolhida por padrão apresenta os payloads com a proteção de segredos já usada na UI. Calls/results preservam a correlação original e continuam interoperando com tasks, advisors e subagents.

## Validação

- Regressão ampla de mensagens/child runtimes/ACP/core: 749 testes passando, 38 skips explícitos, sem falhas (109 arquivos). Os skips incluem integração opcional com Laya local e um recurso de sandbox indisponível nesta plataforma.
- Executores/tools/MCP/skills/catalog: 106 testes passando; inclui fixtures do cliente MCP com serviço de discovery real.
- UI/inspector/reducers: 28 testes; stream: 14; DOM otimista: 1. Suites com mocks/globais incompatíveis são executadas separadamente.
- Configuração/API/migração SQLite: 14 testes, além do fingerprint exato dos presets históricos e da preservação de edições.
- Browser E2E: 12 testes passando em NestJS + Vite + SQLite, com configurações salvas e recarregadas, discovery, choice, generate no System 2, efeito real e traces persistidas. Modelos externos usam transporte determinístico; runtime e executores são reais.
- Typecheck, geração dos contratos tRPC, política do runner, análise de código morto e build de produção verificados. O build precisou de limite de memória de 4 GiB no runner.

Revisões corrigiram policies de buscas nativas, starvation em surfaces pequenas, argumentos vinculados de MCP, troca de symlink, execução incerta, IDs de chamadas, loop do preset após sucesso, limites e metadados de filhos, catálogo inteiro na entrega terminal, concorrência ACP e imports de DI removidos por configuração incorreta do formatter.

O snapshot preparado para commit também passou typecheck e 743 testes de mensagens sem depender das mudanças anteriores de modelos; somente o skip de plataforma permaneceu. Os arquivos alterados passam Biome. O lint global ainda aponta 13 erros em arquivos fora desta mudança, e dependency-cruiser mantém dois ciclos anteriores na UI de Hooks. O ciclo ACP introduzido durante a implementação foi removido.

A suíte local não comprova inferência de um modelo remoto real, disponibilidade de MCPs do usuário, CI remoto, distribuição Electron, deploy ou merge. Nenhum PR, merge ou deploy faz parte desta entrega.
