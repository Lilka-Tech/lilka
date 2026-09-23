# Loop agentic de decisão System 1 — desenho

**Spec:** `.specs/features/shared-agentic-decision-loop/spec.md`
**Contexto:** `.specs/features/shared-agentic-decision-loop/context.md`
**Decisão de projeto:** AD-023 e AD-024 em `.specs/STATE.md`
**Estado:** aprovado pelo usuário; implementação local concluída, verificação independente pendente

## Decisão de arquitetura

O Agent e sua `executionSequence` continuam sendo a autoridade. Jev será um registro normal de `ModelEntity` com uma capacidade explícita de interação `choice`, distinta de modelos que geram texto. A entrada `executionSequence: [{ type: 'model', id }]` não muda. Ao selecionar esse modelo, o fluxo de geração chama um adapter de Engine System 1 que devolve os mesmos eventos e o mesmo resultado final usados pelo chat. Esse adapter repete `choice → Tool ou resposta → observação → choice` dentro da tentativa de Engine; ele não cria outro run de conversa nem seleciona `ClosedConversationSessionService`.

A primeira decisão usa o mesmo pedido `next_action` que as seguintes. Ela só tem a lista de observações vazia. O domínio de escolha inclui Tools permitidas, respostas padrão configuradas no Agent, resultados anteriores que podem ser enviados, `ASK_USER` e `BLOCKED`. `DONE` sem uma saída selecionada não equivale a responder ao usuário. `score` não participa deste fluxo.

### Abordagens consideradas

| Abordagem | Resultado | Decisão |
| --- | --- | --- |
| Adapter System 1 na tentativa normal de `model`, com execução de Tools reaproveitada | Mantém Agent, contexto, fallback, stream e run existentes; exige uma ponte compartilhada para Tools interceptadas | **Escolhida pelo usuário em AD-024** |
| Ativar `ClosedConversationSessionService.create()` e o executor fechado | Reusa parte do loop antigo, mas desvia o chat para outro controlador e outra montagem de contexto | Rejeitada |
| Reescrever o loop generativo e o ACP para um novo driver universal | Poderia unificar implementação interna, mas muda toda a superfície de streaming e fallback antes de provar Jev | Rejeitada para esta feature |

```mermaid
flowchart LR
  U[Texto do usuário] --> R[Run normal de conversa]
  R --> S[Sequência normal de Engines]
  S -->|modelo generativo| G[Adapter generativo existente]
  S -->|modelo System 1| J[Adapter de escolha]
  J --> C[choice next_action]
  C -->|Tool permitida| T[Invocador comum de Tool]
  T --> O[Observação e stream]
  O --> C
  C -->|resposta padrão| F[Resposta final]
  C -->|resultado anterior| F
  F --> P[Persistência normal do chat]
  G --> P
```

## Evidência do código atual

| Ponto | Evidência | Consequência |
| --- | --- | --- |
| Entrada de chat | `MessageRouter.startConversationGeneration` chama `ConversationGenerationRunService.start` com `userPrompt`; `ClosedConversationSessionService.create()` retorna `null`. | O novo adapter deve ser alcançado pela geração normal, não pelo ramo fechado. |
| Seleção de Engine | `GenerateConversationStreamUseCase` percorre `resolvedExecutionSequence` e escolhe `acp` ou `AiContract.generateStream`. | A seleção do adapter System 1 pertence à tentativa `model`, preservando fallback e journal externos. |
| Catálogo de modelos | `ModelEntity` tem `supportsTools`/`supportsStreaming`, sem contrato de decisão; `ModelsSeed` pula TypeSafe. | O cadastro precisa distinguir explicitamente modelo de escolha e cadastrar Jev sem fingir que suporta o protocolo generativo. |
| Tool catalog | `ToolSetBuilderAdapter` monta Tools diretas, MCP e discovery com as permissões do Agent. | O adapter System 1 deve receber o mesmo catálogo efetivo e seus modos direto/progressivo. |
| Agent como Tool | Advisor e subagent Tools são declaradas no catálogo mas executadas por interceptação em `AiAdapter`; `AgentActionAdapter` cobre ações de Hook. | Não basta chamar `tool.execute`: a execução de Agent Tool precisa de um invocador comum usado também pelo adapter generativo. |
| Hooks | O Tool builder usa `toolAfterPlan`; `StableAgentLifecycle` cobre `run`, `turn` e `model`. | Cada Tool escolhida deve atravessar o mesmo caminho de Hook usado pelo modelo generativo. Não criar Hook System 1. |
| Estado resumível | `ClosedExecutionCheckpointService` guarda `waiting_input` e valida versão/input, mas está associado ao ramo fechado. | Reaproveitar o contrato de checkpoint no run normal antes de afirmar suporte a `ASK_USER`. |

## Contratos e componentes

### Modelo e configuração do Agent

- **Local:** `ModelEntity`, DTOs de modelo, seed TypeSafe e inspeção de Agent.
- **Campo:** `interactionKind: 'generative' | 'choice'`, com default `generative` para modelos existentes. `choice` é capacidade visível no editor e no inspector; não é inferida pelo nome do provider.
- **Jev:** registro TypeSafe `jev-latest` com `interactionKind: 'choice'`, `supportsStreaming: false` e capacidade de Tool no nível do Agent runtime. O adapter nunca chama o `AiPort` generativo.
- **Respostas padrão:** `AgentEntity.defaultResponses: Array<{ id: string; label: string; text: string }>` com IDs únicos estáveis, lista vazia por padrão e limites de quantidade/tamanho. A configuração acompanha DTO, persistência, cópia e exportação portátil do Agent. Apenas entradas configuradas são candidatas a `choice`.
- **Sequência:** continua `model | acp`; o `ModelEntity.interactionKind` escolhe o adapter. O usuário pode ordenar Jev e modelos generativos como fallback explícito sem campo `system_1_only`.
- **Instrução do Agent:** o editor e a persistência continuam usando `AgentEntity.systemPrompt`. O caminho generativo preserva sua composição e envio atuais como mensagem de sistema. O adapter Jev recebe a instrução efetiva e os blocos de instrução aplicáveis, compõe um `state` confiável para toda decisão `next_action` (inclusive a primeira) e separa dele o texto do usuário, histórico e observações de Tool. O `state` não amplia grants nem é gravado como se fosse uma observação. O codec verifica o formato de `state` aceito pelo transporte TypeSafe durante a implementação.

### Adapter de decisão e codec Jev

- **Local:** novo adapter em `src/server/lilka/messages/outbound/adapters/` mais codec TypeSafe isolado.
- **Entrada:** texto original, contexto já preparado para o Agent, catálogo autorizado, respostas padrão e observações ordenadas do run.
- **Estado de decisão:** `state` inclui instruções efetivas do Agent, contexto autorizado e limites relevantes; a carga diferencia por estrutura a instrução confiável dos dados do usuário/Tools. A próxima iteração recompõe o mesmo estado instrucional com as observações atualizadas, sem duplicar o prompt nem perder sua prioridade.
- **Operação:** `decideNextAction(snapshot, signal)` monta uma única pergunta `choice` chamada `next_action`. Choices têm IDs opacos e descrições curtas. Perguntas adicionais tipadas escolhem target/argumento somente para a operação selecionada; elas não se tornam a decisão principal do próximo passo.
- **Saída:** união tipada `call_tool | send_tool_result | send_default_response | ask_user | blocked`. Um ID retornado fora da lista oferecida é resposta inválida. O codec guarda probabilidade/confiança apenas como evidência, sem usá-las para ampliar permissões.
- **Contexto:** lista de observações limitada por tamanho, com truncamento determinístico e referência ao resultado completo persistido. Texto do usuário e Tool output permanecem dados não confiáveis.

### Ponte de Tool e Agent Tool

- **Local:** camada de invocação compartilhada junto ao `ToolSetBuilderContract` e aos executores de advisor/subagent já usados pelo `AiAdapter`.
- **Interface:** `listAuthorizedActions(agent, context)` e `invokeAuthorizedAction(actionId, typedArgs, context)`; retorna eventos `tool-call`, `tool-result`/`tool-error` e uma observação estruturada.
- **Autoridade:** cada efeito reconsulta a permissão e o schema vivos, valida argumentos e política de confirmação antes de chamar a Tool. A escolha do Jev nunca concede autoridade. A ponte aplica as mesmas transformações e Hooks de Tool do caminho generativo.
- **Delegação:** Tools que representam outro Agent usam o executor de advisor/child existente, com Engine, Tools e Hooks próprios e IDs de run correlacionados. O adapter generativo também passa por essa ponte para Tools interceptadas, evitando duas implementações de Agent Tool.
- **Idempotência:** o run registra fingerprint de efeito antes de permitir retry; efeitos já concluídos não se repetem quando o provider falha ou a sessão é retomada.

### Stream, persistência e inspeção

- O adapter emite `MessageStreamChunk` de decisão, Tool call/result, pedido de input e resposta final. `AssistantGenerationResult.text` contém a apresentação segura da resposta escolhida; resultados estruturados usam os blocos operacionais existentes para preservar campos e evidência.
- O `GenerateConversationStreamUseCase` mantém criação de mensagem, context hooks, journal de tentativa, timeout, fallback, finalização e persistência. O run guarda a ordem das observações, Engine efetivo, ação terminal, resultado e limites consumidos.
- `ASK_USER` suspende o mesmo run com schema e versão, usa a validação do checkpoint existente e retorna ao mesmo `choice` após o input. O fechamento do ramo `closed` ocorre somente após equivalência de recuperação/stream ser provada.
- O inspector mostra `interactionKind`, Tools autorizadas, respostas padrão disponíveis, limites, fallback e diagnósticos. O provider request mostrado é redigido; conteúdo de secret e resultados protegidos não entram no trace.

## Sequência observável

```text
userPrompt = "Qual versão do NestJS está sendo usada?"
choice(next_action, observations=[])
  → Tool: buscar no package.json
Tool guard + hooks + execução → resultado @nestjs/core = 11.x
choice(next_action, observations=[resultado])
  → send_tool_result(resultado)
chat emite e persiste 11.x com referência à Tool
```

Se houver uma resposta padrão configurada apropriada, o primeiro `choice` também pode selecionar `send_default_response(id)`. Isso encerra o run com zero Tool calls e com a origem da resposta no trace.

## Falhas e limites

| Situação | Resultado exigido |
| --- | --- |
| Catálogo sem Tool e sem resposta padrão aplicável | `blocked` explícito; zero efeitos. |
| Resposta Jev inválida, fora do espaço ou provider indisponível | Falha tipada; fallback apenas para próximo Engine configurado e conforme política atual. |
| Argumento aberto sem fonte validada | `ASK_USER` com schema; nenhum efeito até input validado. |
| Permissão/schema/confirmacão mudam após o `choice` | Rejeição antes do efeito; observação de erro e próxima escolha dentro do limite. |
| Tool falha | Observação de erro, stream e nova escolha dentro do limite. |
| Repetição sem progresso, timeout, cancelamento ou limite | Estado parcial inspecionável; efeito concluído não se repete. |
| Resposta padrão escolhida sem Tool | Resposta exata configurada, persistida com origem `agent_default_response`. |

## Riscos e mitigação

| Risco | Evidência | Mitigação |
| --- | --- | --- |
| Uma Tool do catálogo pode não ter `execute` porque é interceptada pelo stream generativo. | `tool-set-builder.adapter.ts` declara advisor Tools; `ai.adapter.ts` intercepta chamadas. | Criar ponte compartilhada de execução antes de habilitar Jev no chat; testar advisor/child com ambos Engines. |
| `supportsTools` sozinho daria a entender que Jev fala protocolo AI SDK. | `ModelEntity` só expõe duas flags. | Adicionar `interactionKind` explícito e validar compatibilidade do adapter. |
| Um catálogo montado uma vez pode ficar obsoleto antes do efeito. | `AiAdapter` constrói `preBuiltTools` no início. | Reconsultar grants/schema e confirmação por ação; testar revogação entre escolha e invocação. |
| A implementação pode criar dois loops de chat. | `ClosedConversationSessionService.create()` retorna `null`, mas `ConversationGenerationRunService` mantém `startClosed`. | Integrar Jev na tentativa normal de Engine e remover o ramo fechado só após cobertura de recuperação. |
| Edição concorrente em chat e Tool wiring pode apagar trabalho alheio. | `git status` mostra alterações nesses arquivos. | Reconciliar cada hunk antes de editar; commits com staging seletivo. |
| Custo/contexto cresce a cada Tool result. | Jev recebe estado estruturado a cada escolha. | Janela determinística e referências; testes com resultado grande e perda de contexto. |

## Validação planejada

1. Teste de contrato do codec: primeiro e segundo `next_action` iguais em forma; escolha fora do catálogo rejeitada; nenhuma chamada generativa implícita.
2. Integração no router real: texto puro → Tool → Tool result → novo `choice` → resultado direto, com stream e reload.
3. Caminho de resposta padrão no primeiro `choice`: zero Tool calls, texto exato e origem persistida.
4. Agent Tools Jev e generativo: planos próprios, correlação, limites e Tool Hooks preservados.
5. Revogação, schema alterado, input faltante/resume, Tool error, timeout, cancelamento e duplicação: nenhum efeito não autorizado ou repetido.
6. Regressões generativas e ACP, `typecheck`, build, testes completos e, se disponível, gate real Jev/TypeSafe separado das fixtures determinísticas.

## Decisões locais

| Tema | Escolha | Motivo |
| --- | --- | --- |
| Identidade do Jev | `ModelEntity` com `interactionKind: 'choice'` | Preserva a sequência normal do Agent e evita um terceiro tipo de backend estrutural. |
| Driver de escolha | Adapter System 1 devolvendo stream normal | Extensão localizada do motor de geração conforme AD-024. |
| Respostas padrão | Lista explícita no Agent com IDs estáveis | Permite escolher antes de Tool e inspecionar exatamente o texto autorizado. |
| `score` | Fora da feature | Correção explícita do usuário: o primitivo requerido é `choice`. |
