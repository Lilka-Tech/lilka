# Especificação: Context-Aware Compaction para Agency Steps

## Problema

Atualmente, quando um agente de agency executa tool calls multi-turn via `streamText`, o contexto cresce indefinidamente dentro da mesma geração até:
1. O LM Studio truncar silenciosamente (perdendo system prompt, instruções de send_task, etc.)
2. Ou atingir `MAX_AGENT_STREAM_STEPS = 100` (limitador arbitrário que não reflete o contexto real)

O resultado: agentes perdem contexto sem saber, param de chamar send_task, e a task falha.

## Solução

Substituir o limitador fixo (`stepCountIs(100)`) por um **context-aware stop condition** que:
1. Monitora tokens acumulados a cada step-finish
2. Quando atinge 70% do `contextWindow` do modelo, **interrompe a geração**
3. Compacta o histórico de tool calls usando o **mesmo modelo** do agente
4. Reinicia a geração com: system prompt + summary compactado + mensagem original do user

## Design

### 1. Remover `MAX_AGENT_STREAM_STEPS`

O `stopWhen: stepCountIs(100)` é removido. O controle de parada passa a ser baseado em tokens.

**Arquivo**: `src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts`

### 2. Novo stop condition: `contextWindowThreshold`

Criar uma custom stop condition que verifica `usage.inputTokens` a cada step-finish:

```typescript
// src/server/shared/helpers/context-window-stop.helper.ts

export function contextWindowExceeded(contextWindow: number, threshold = 0.7) {
  const maxTokens = Math.floor(contextWindow * threshold);
  return (event: { usage: { inputTokens: number } }) => {
    return event.usage.inputTokens >= maxTokens;
  };
}
```

**Nota**: O Vercel AI SDK `stopWhen` aceita condições customizadas. Se não aceitar diretamente, usar `abortSignal` + monitoramento externo.

### 3. Mid-generation compaction flow

Quando a geração é interrompida por threshold de contexto:

```
┌─────────────────────────────────────────────────────────┐
│ Geração interrompida (70% contextWindow atingido)       │
├─────────────────────────────────────────────────────────┤
│ 1. Coletar todos os steps até agora (tool calls/results)│
│ 2. Gerar summary usando O MESMO modelo do agente        │
│ 3. Reiniciar streamText com:                            │
│    - System prompt original                             │
│    - Summary como "assistant" context                   │
│    - User prompt original                               │
│    - Últimas N tool calls/results (janela recente)       │
│ 4. Continuar execução normalmente                       │
└─────────────────────────────────────────────────────────┘
```

### 4. Compactação usa o MESMO modelo do agente

A compactação NÃO usa o `MemoryManagerConfigAdapter`. Ela usa o modelo que está atualmente em uso na geração. Isso significa:

- O prompt de compactação é injetado como uma mensagem adicional ao mesmo modelo
- Pode ser implementado como uma chamada `generateText` síncrona com o mesmo model instance
- O modelo recebe: prompt de compactação + histórico de tool calls para resumir

**Arquivo novo**: `src/server/lilka/messages/domain/services/mid-generation-compaction.service.ts`

```typescript
@Injectable()
export class MidGenerationCompactionService {
  async compact(input: {
    model: LanguageModel;       // mesmo modelo do agente
    systemPrompt: string;       // system prompt original
    userPrompt: string;         // input original do user
    steps: StepResult[];        // tool calls/results acumulados
    contextWindow: number;      // janela total do modelo
  }): Promise<{
    summary: string;            // resumo compactado
    retainedSteps: StepResult[]; // últimos N steps para manter na janela
  }> {
    // 1. Formatar os steps em texto para o prompt de compactação
    // 2. Chamar generateText com o mesmo modelo
    // 3. Retornar summary + últimos steps que cabem em ~20% do contexto
  }
}
```

### 5. Prompt de compactação (mid-generation)

```
You are performing a CONTEXT CHECKPOINT COMPACTION of your own tool call history.

Summarize the work you have done so far in this execution. The summary will replace all previous tool calls in your context, and you will resume from it.

Include:
- What you have accomplished (files read, changes made, commands run)
- Key findings and decisions made
- Current state of progress toward the goal
- What remains to be done (immediate next steps)
- Critical artifacts: exact file paths, line numbers, error messages, command outputs that you need to continue

Rules:
- Copy verbatim any file paths, error messages, or exact values you'll need later.
- Do not invent facts.
- Maximize information density; zero filler.
- Title it CHECKPOINT SUMMARY.
```

### 6. Loop de geração com compactação

O `buildStreamResult` no `ai-stream.mapper.ts` (ou um wrapper) passa a gerenciar um loop:

```typescript
async *generateWithCompaction(input: StreamInput): AsyncGenerator<Chunk> {
  let context = buildInitialContext(input);
  let compactionCount = 0;
  const MAX_COMPACTIONS = 5; // safety cap

  while (compactionCount < MAX_COMPACTIONS) {
    const stream = streamText({
      ...input.settings,
      model: input.model,
      system: context.systemPrompt,
      messages: context.messages,
      tools: input.tools,
      // Sem stopWhen fixo — monitoramos via usage
    });

    let shouldCompact = false;

    for await (const chunk of stream) {
      yield chunk; // propagar chunk para o consumer

      if (chunk.type === 'step-finish') {
        const inputTokens = chunk.usage?.inputTokens ?? 0;
        if (inputTokens >= context.compactionThreshold) {
          shouldCompact = true;
          // O stream vai terminar naturalmente após esse step
          // (ou abortamos via signal)
        }
      }

      if (chunk.type === 'finish') {
        if (chunk.finishReason === 'stop' || chunk.finishReason === 'end-turn') {
          return; // geração completou naturalmente
        }
      }
    }

    if (!shouldCompact) return; // finalizou sem precisar compactar

    // Compactar e reiniciar
    compactionCount++;
    const summary = await this.midGenerationCompaction.compact({
      model: input.model,
      systemPrompt: context.systemPrompt,
      userPrompt: context.originalUserPrompt,
      steps: context.accumulatedSteps,
      contextWindow: input.contextWindow,
    });

    context = rebuildContextWithSummary(context, summary);
  }
}
```

### 7. Sliding window + Compaction unificados

A distinção entre `SLIDING_WINDOW` e `COMPACTION` como strategies separadas deixa de existir na prática. Ambos passam a usar o mesmo mecanismo:

- **Conversas**: Quando o histórico de mensagens + prompt atual ultrapassa 70% do contextWindow, as mensagens mais antigas são compactadas em um summary (behavior atual do `PrepareConversationContextUseCase`, mas agora usando o modelo do próprio agente).
- **Agency steps (multi-turn tool calls)**: Quando os tool call steps acumulados ultrapassam 70% do contextWindow, mid-generation compaction é acionada.

O `contextStrategy` do agente pode ser simplificado:
- `compaction` (padrão): compacta quando atinge threshold
- `sliding_window` (legacy): corta mensagens antigas sem resumir (comportamento anterior para backward compat)

### 8. Mudança no modelo de compactação para conversas

O `ConversationCompactionService.generateSummary` atualmente usa o modelo do "Assistente Geral" via `MemoryManagerConfigAdapter`. Deve passar a usar o **modelo do agente da conversa**.

**Mudança**: O `PrepareConversationContextUseCase` (ou quem chama o compaction) deve passar o modelo do agente para o `ConversationCompactionService`.

### 9. Atualização do `contextWindow` via LM Studio

Já implementado: o `ModelsSeed.enrichLmStudioModels` busca `loaded_context_length` de `/api/v0/models` e seta no campo `contextWindow` do modelo. Isso garante que o threshold de 70% é calculado corretamente.

## Arquivos a modificar

| Arquivo | Mudança |
|---|---|
| `ai-stream.mapper.ts` | Remover `MAX_AGENT_STREAM_STEPS`, implementar loop com compaction |
| `ai.adapter.ts` | Passar `contextWindow` para o mapper, gerenciar o loop |
| **NOVO** `mid-generation-compaction.service.ts` | Serviço de compactação mid-generation |
| `conversation-compaction.service.ts` | Receber modelo do agente ao invés de usar MemoryManager |
| `prepare-conversation-context.use-case.ts` | Passar modelo do agente para compaction |
| `message-generation.type.ts` | Adicionar `contextWindow` ao tipo de geração |
| `generate-conversation-stream.use-case.ts` | Propagar modelo para compaction |
| `generate-task-step-message.use-case.ts` | Propagar contextWindow para o stream |

## Riscos e mitigações

| Risco | Mitigação |
|---|---|
| Loop infinito de compactação | O threshold de 70% + summary reduzido garante que cada iteração tem espaço para progredir |
| Summary ruim perde contexto crítico | Prompt de compactação exige verbatim de paths/errors/commands |
| Modelo pequeno gera summary fraco | O mesmo modelo que faz tool calls consegue resumir (mesma capacidade) |
| Performance (chamada extra de generateText) | Acontece apenas quando 70% é atingido; é melhor que falhar |
| Backward compat com providers sem contextWindow | Se `contextWindow` é null, fallback para comportamento sem limite (stream até finish natural) |

## Ordem de implementação

1. **Fase 1**: Criar `MidGenerationCompactionService` com prompt e lógica de summary
2. **Fase 2**: Modificar `ai-stream.mapper.ts` para loop com threshold monitoring
3. **Fase 3**: Integrar no `ai.adapter.ts` — propagar contextWindow, gerenciar re-start
4. **Fase 4**: Atualizar `ConversationCompactionService` para usar modelo do agente
5. **Fase 5**: Remover `MAX_AGENT_STREAM_STEPS` e testar end-to-end
6. **Fase 6**: Atualizar `contextStrategy` para que `compaction` seja o padrão para novos agentes

## Definição de Pronto

- [ ] Agente de agency roda com contexto >70% sem perder instruções
- [ ] Compactação usa o mesmo modelo do agente (não o Assistente Geral)
- [ ] Sem `MAX_AGENT_STREAM_STEPS` fixo — parada baseada em contexto
- [ ] Conversas compactam usando modelo do agente da conversa
- [ ] LM Studio não trunca silenciosamente (nosso sistema compacta antes)
- [ ] Typecheck + lint passam
- [ ] Task de agency completa com sucesso usando Qwen local com compactação
