import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3FunctionTool,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
  LanguageModelV3ToolCall,
  LanguageModelV3Usage,
} from '@ai-sdk/provider';
import { asSchema, generateId, type LanguageModel, type LanguageModelMiddleware, type ToolSet, wrapLanguageModel, wrapProvider } from 'ai';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import type {
  ClosedAgentExecutorService,
  ClosedExecutionInput,
  ClosedExecutionResult,
} from '@/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service';
import { ArgumentClassificationService } from '@/server/lilka/cognitive-runtime/domain/services/argument-classification.service';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import type { CognitiveOperation } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { System1OnlyUnsupportedError } from '@/server/shared/modules/ai/system2-execution-policy';
import type { OperationalResult } from '@/server/shared/types/operational-result';

export type ExecutionDecision =
  | { kind: 'tool'; toolName: string; input: Record<string, unknown> }
  | { kind: 'system2'; operation?: CognitiveOperation; toolName?: string; closedArgs?: Record<string, unknown>; guidance?: string }
  | { kind: 'unsupported'; reason: string; toolName?: string }
  | { kind: 'done'; result?: OperationalResult };

export interface ExecutionDecisionInput {
  params: LanguageModelV3CallOptions;
  allowCompletion: boolean;
  phase?: 'before_generation' | 'after_generation';
  abortSignal?: AbortSignal;
}

export type CognitiveControllerKind = 'closed' | 'generative' | 'external';
export type CognitiveExecutionDispatchEvent =
  | { type: 'execution-started'; controller: CognitiveControllerKind }
  | { type: 'closed-observation'; index: number; observation: ClosedExecutionResult['observations'][number] }
  | { type: 'execution-completed'; controller: CognitiveControllerKind; result: unknown };

/** One abortable event path for every controller. Closed execution never resolves a language model. */
export async function* dispatchCognitiveExecution(
  input:
    | { controller: 'closed'; executor: ClosedAgentExecutorService; execution: ClosedExecutionInput }
    | { controller: 'generative' | 'external'; signal: AbortSignal; execute: () => AsyncIterable<unknown> },
): AsyncGenerator<CognitiveExecutionDispatchEvent, unknown> {
  const signal = input.controller === 'closed' ? input.execution.signal : input.signal;
  signal.throwIfAborted();
  yield { type: 'execution-started', controller: input.controller };
  if (input.controller === 'closed') {
    const result = await input.executor.execute(input.execution);
    for (const [index, observation] of result.observations.entries()) {
      signal.throwIfAborted();
      yield { type: 'closed-observation', index, observation };
    }
    yield { type: 'execution-completed', controller: 'closed', result };
    return result;
  }
  const values: unknown[] = [];
  for await (const value of input.execute()) {
    signal.throwIfAborted();
    values.push(value);
  }
  const result = values.at(-1);
  yield { type: 'execution-completed', controller: input.controller, result };
  return result;
}

interface CognitiveExecutionModelOptions {
  model?: LanguageModel;
  resolveOperationModel?: (operation: CognitiveOperation) => Promise<LanguageModelV3>;
  strictDecisions?: boolean;
  /** Closed-world execution must not resolve or invoke a generative provider. */
  allowSystem2?: boolean;
  tools: ToolSet;
  decide: (input: ExecutionDecisionInput) => Promise<ExecutionDecision>;
  onProviderRequest?: () => void | Promise<void>;
  abortSignal?: AbortSignal;
  /** Only current-turn results preserved across a configured-model fallback. */
  hasPriorExecutionResult?: boolean;
}

const zeroUsage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

function combinedUsage(first: LanguageModelV3Usage, second: LanguageModelV3Usage): LanguageModelV3Usage {
  const add = (a: number | undefined, b: number | undefined) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0));
  return {
    inputTokens: {
      total: add(first.inputTokens.total, second.inputTokens.total),
      noCache: add(first.inputTokens.noCache, second.inputTokens.noCache),
      cacheRead: add(first.inputTokens.cacheRead, second.inputTokens.cacheRead),
      cacheWrite: add(first.inputTokens.cacheWrite, second.inputTokens.cacheWrite),
    },
    outputTokens: {
      total: add(first.outputTokens.total, second.outputTokens.total),
      text: add(first.outputTokens.text, second.outputTokens.text),
      reasoning: add(first.outputTokens.reasoning, second.outputTokens.reasoning),
    },
  };
}

/** Changes who chooses each step; streamText remains the sole tool executor and loop. */
export async function createCognitiveExecutionModel(options: CognitiveExecutionModelOptions): Promise<LanguageModelV3> {
  const { tools } = options;
  const emittedToolCalls = new Set<string>();
  const ajv = new Ajv({ strict: false, validateFormats: false, addUsedSchema: false });
  const ajv2020 = new Ajv2020({ strict: false, validateFormats: false, addUsedSchema: false });

  function validJson(schema: LanguageModelV3FunctionTool['inputSchema'], value: unknown): boolean {
    try {
      const validator = schema.$schema?.includes('2020-12') ? ajv2020 : ajv;
      return validator.compile(schema)(value) === true;
    } catch {
      return false;
    }
  }

  function effectiveParams(params: LanguageModelV3CallOptions): LanguageModelV3CallOptions {
    const choice = params.toolChoice;
    return {
      ...params,
      tools: (params.tools ?? []).filter(
        (tool) =>
          tool.type === 'function' && tools[tool.name] !== undefined && choice?.type !== 'none' && (choice?.type !== 'tool' || choice.toolName === tool.name),
      ),
    };
  }

  function findTool(params: LanguageModelV3CallOptions, name: string | undefined): LanguageModelV3FunctionTool | undefined {
    return effectiveParams(params).tools?.find((tool): tool is LanguageModelV3FunctionTool => tool.type === 'function' && tool.name === name);
  }

  async function validInput(tool: LanguageModelV3FunctionTool, input: unknown): Promise<boolean> {
    try {
      if (options.allowSystem2 === false) {
        const closed = new Set(
          new ArgumentClassificationService()
            .classifyToolParameters({ ...tool.inputSchema })
            .filter((parameter) => parameter.closed)
            .map((parameter) => parameter.name),
        );
        if (!input || typeof input !== 'object' || Object.keys(input).some((key) => !closed.has(key))) return false;
      }
      if (!validJson(tool.inputSchema, input)) return false;
      const runtimeSchema = asSchema(tools[tool.name].inputSchema);
      if (!validJson(await runtimeSchema.jsonSchema, input)) return false;
      return runtimeSchema.validate ? (await runtimeSchema.validate(input)).success : true;
    } catch {
      return false;
    }
  }

  async function decide(
    params: LanguageModelV3CallOptions,
    allowCompletion: boolean,
    phase: 'before_generation' | 'after_generation' = 'before_generation',
  ): Promise<ExecutionDecision> {
    params.abortSignal?.throwIfAborted();
    try {
      const decision = await options.decide({ params: effectiveParams(params), allowCompletion, phase, abortSignal: params.abortSignal });
      params.abortSignal?.throwIfAborted();
      return decision;
    } catch (error) {
      params.abortSignal?.throwIfAborted();
      if (options.strictDecisions) throw error;
      if (options.allowSystem2 === false) return { kind: 'unsupported', reason: 'decision_unavailable' };
      return { kind: 'system2' };
    }
  }

  async function selectedCall(params: LanguageModelV3CallOptions, decision: ExecutionDecision): Promise<LanguageModelV3ToolCall | undefined> {
    if (decision.kind !== 'tool') return undefined;
    const tool = findTool(params, decision.toolName);
    if (!tool || typeof tools[tool.name]?.execute !== 'function' || !(await validInput(tool, decision.input))) return undefined;
    params.abortSignal?.throwIfAborted();
    const toolCallId = generateId();
    emittedToolCalls.add(toolCallId);
    return { type: 'tool-call', toolCallId, toolName: tool.name, input: JSON.stringify(decision.input) };
  }

  function synthetic(call?: LanguageModelV3ToolCall, result?: OperationalResult) {
    return {
      stream: new ReadableStream<LanguageModelV3StreamPart>({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
          if (call) controller.enqueue(call);
          if (result) {
            controller.enqueue({ type: 'text-start', id: 'decision-result' });
            controller.enqueue({ type: 'text-delta', id: 'decision-result', delta: JSON.stringify(result, null, 2) });
            controller.enqueue({ type: 'text-end', id: 'decision-result' });
          }
          controller.enqueue({ type: 'finish', finishReason: { unified: call ? 'tool-calls' : 'stop', raw: undefined }, usage: zeroUsage });
          controller.close();
        },
      }),
    };
  }

  function constrain(params: LanguageModelV3CallOptions, decision: ExecutionDecision) {
    const selected =
      decision.kind === 'tool' ? { toolName: decision.toolName, closedArgs: decision.input } : decision.kind === 'system2' ? decision : undefined;
    const invalidSelection = (reason: string) => {
      if (options.strictDecisions) throw new CognitiveOperationUnsupportedError('tool_arguments', reason);
      return { params };
    };
    if (!selected?.toolName) return { params };
    const tool = findTool(params, selected.toolName);
    if (!tool) return invalidSelection('tool_unavailable');
    const closedArgs = selected.closedArgs ?? {};
    const properties = { ...tool.inputSchema.properties };
    for (const [key, value] of Object.entries(closedArgs)) {
      const property = properties[key];
      if (!property || typeof property !== 'object') return invalidSelection('invalid_closed_arguments');
      if (
        !new ArgumentClassificationService().isClosedParameter(property) ||
        !validJson({ ...tool.inputSchema, properties: { [key]: property }, required: [key], additionalProperties: false }, { [key]: value })
      ) {
        return invalidSelection('invalid_closed_arguments');
      }
      properties[key] = { ...property, const: value as typeof property.const };
    }
    const constrainedTool: LanguageModelV3FunctionTool = {
      ...tool,
      inputSchema: { ...tool.inputSchema, properties, required: [...new Set([...(tool.inputSchema.required ?? []), ...Object.keys(closedArgs)])] },
    };
    return {
      params: { ...params, tools: [constrainedTool], toolChoice: { type: 'required' as const } },
      tool: constrainedTool,
      closedArgs,
    };
  }

  function assertGenerativeFallbackAllowed(decision: ExecutionDecision): void {
    if (decision.kind === 'unsupported') {
      if (options.strictDecisions) throw new CognitiveOperationUnsupportedError('loop', decision.reason);
      throw new System1OnlyUnsupportedError(decision.reason);
    }
    if (options.strictDecisions && (decision.kind !== 'system2' || !decision.operation)) {
      throw new CognitiveOperationUnsupportedError('loop', decision.kind === 'tool' ? 'invalid_action' : 'undeclared_escalation');
    }
    if (options.allowSystem2 === false) {
      throw new System1OnlyUnsupportedError(
        decision.kind === 'done' ? 'completion_without_result' : decision.kind === 'tool' ? 'invalid_action' : 'generation_required',
      );
    }
  }

  const middleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    wrapStream: async ({ model, params: originalParams }) => {
      const signals = [originalParams.abortSignal, options.abortSignal].filter((signal): signal is AbortSignal => signal !== undefined);
      const params = { ...originalParams, abortSignal: signals.length > 1 ? AbortSignal.any(signals) : signals[0] };
      params.abortSignal?.throwIfAborted();
      const allowCompletion =
        options.hasPriorExecutionResult === true ||
        params.prompt.some(
          (message) => message.role === 'tool' && message.content.some((part) => part.type === 'tool-result' && emittedToolCalls.has(part.toolCallId)),
        );
      const decision = await decide(params, allowCompletion);
      const call = await selectedCall(params, decision);
      if (call) return synthetic(call);
      if (
        decision.kind === 'done' &&
        (allowCompletion || (options.strictDecisions && decision.result)) &&
        params.toolChoice?.type !== 'tool' &&
        params.toolChoice?.type !== 'required'
      )
        return synthetic(undefined, decision.result);
      assertGenerativeFallbackAllowed(decision);

      const generate = async (params: LanguageModelV3CallOptions, decision: ExecutionDecision, canContinue: boolean): Promise<LanguageModelV3StreamResult> => {
        const permitted = effectiveParams(params);
        const currentTools = await Promise.all(
          (permitted.tools ?? []).map(async (tool) =>
            tool.type === 'function' ? { ...tool, inputSchema: await asSchema(tools[tool.name].inputSchema).jsonSchema } : tool,
          ),
        );
        const constrained = constrain({ ...permitted, tools: currentTools }, decision);
        let providerParams = constrained.params;
        if (decision.kind === 'system2' && decision.guidance) {
          const [first, ...rest] = providerParams.prompt;
          providerParams = {
            ...providerParams,
            prompt:
              first?.role === 'system'
                ? [{ ...first, content: `${first.content}\n\n${decision.guidance}` }, ...rest]
                : [{ role: 'system', content: decision.guidance }, ...providerParams.prompt],
          };
        }
        params.abortSignal?.throwIfAborted();
        await options.onProviderRequest?.();
        params.abortSignal?.throwIfAborted();
        const operationModel = options.resolveOperationModel
          ? await options.resolveOperationModel(decision.kind === 'system2' ? (decision.operation ?? 'generation') : 'generation')
          : model;
        const generated = await operationModel.doStream(providerParams);
        let text = '';
        let hasToolCall = false;
        let invalidToolCall = false;
        const contentPrefix = canContinue ? '' : `${generateId()}:`;
        return {
          ...generated,
          stream: generated.stream.pipeThrough(
            new TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>({
              async transform(chunk, controller) {
                params.abortSignal?.throwIfAborted();
                if (invalidToolCall) {
                  if (chunk.type === 'finish') controller.enqueue({ ...chunk, finishReason: { unified: 'error', raw: undefined } });
                  return;
                }
                if (chunk.type === 'text-delta') text += chunk.delta;
                if (constrained.tool && (chunk.type === 'tool-input-start' || chunk.type === 'tool-input-delta' || chunk.type === 'tool-input-end')) return;
                if (chunk.type === 'tool-call') {
                  let validatedCall = chunk;
                  if (constrained.tool) {
                    try {
                      if (chunk.toolName !== constrained.tool.name) throw new Error('System 2 returned a tool outside the selected decision.');
                      const input = { ...JSON.parse(chunk.input), ...constrained.closedArgs };
                      if (!(await validInput(constrained.tool, input))) throw new Error('System 2 returned invalid arguments for the selected tool.');
                      validatedCall = { ...chunk, input: JSON.stringify(input) };
                    } catch (error) {
                      invalidToolCall = true;
                      controller.enqueue({ type: 'error', error });
                      return;
                    }
                  }
                  params.abortSignal?.throwIfAborted();
                  emittedToolCalls.add(validatedCall.toolCallId);
                  hasToolCall = true;
                  controller.enqueue(validatedCall);
                  return;
                }
                if (chunk.type === 'finish' && !hasToolCall && text.trim() && chunk.finishReason.unified === 'stop') {
                  const resumed = { ...params, prompt: [...params.prompt, { role: 'assistant' as const, content: [{ type: 'text' as const, text }] }] };
                  const nextDecision = await decide(resumed, true, 'after_generation');
                  const next = await selectedCall(resumed, nextDecision);
                  if (next) {
                    controller.enqueue(next);
                    controller.enqueue({ ...chunk, finishReason: { unified: 'tool-calls', raw: undefined } });
                    return;
                  }
                  if (options.strictDecisions && nextDecision.kind !== 'done') assertGenerativeFallbackAllowed(nextDecision);
                  if (options.strictDecisions && nextDecision.kind === 'system2' && !canContinue) {
                    throw new CognitiveOperationUnsupportedError(nextDecision.operation ?? 'generation', 'continuation_limit');
                  }
                  // One bounded content request can materialize the tool chosen after a plan.
                  // Plain escalation/failure keeps the existing answer instead of regenerating it.
                  if (canContinue && (constrain(resumed, nextDecision).tool || (options.strictDecisions && nextDecision.kind === 'system2'))) {
                    const continuation = await generate(resumed, nextDecision, false);
                    const reader = continuation.stream.getReader();
                    try {
                      while (true) {
                        const { value, done } = await reader.read();
                        if (done) break;
                        params.abortSignal?.throwIfAborted();
                        if (value.type === 'stream-start') continue;
                        controller.enqueue(value.type === 'finish' ? { ...value, usage: combinedUsage(chunk.usage, value.usage) } : value);
                      }
                    } finally {
                      reader.releaseLock();
                    }
                    return;
                  }
                }
                controller.enqueue(
                  contentPrefix && 'id' in chunk && (chunk.type.startsWith('text-') || chunk.type.startsWith('reasoning-'))
                    ? { ...chunk, id: `${contentPrefix}${chunk.id}` }
                    : chunk,
                );
              },
            }),
          ),
        };
      };
      return generate(params, decision, true);
    },
  };

  if (options.allowSystem2 === false || options.resolveOperationModel) {
    // This protocol facade supplies SDK metadata only. The middleware chooses every step;
    // there is no provider, credential or model lookup behind it.
    const closedModel: LanguageModelV3 = {
      specificationVersion: 'v3',
      provider: 'cognitive-runtime',
      modelId: 'decision-controller',
      supportedUrls: {},
      doGenerate: async () => {
        throw new System1OnlyUnsupportedError('generation_required');
      },
      doStream: async () => {
        throw new System1OnlyUnsupportedError('generation_required');
      },
    };
    return wrapLanguageModel({ model: closedModel, middleware });
  }
  if (!options.model || typeof options.model === 'string') throw new Error('Cognitive execution requires the configured, resolved language model.');
  if (options.model.specificationVersion === 'v3') return wrapLanguageModel({ model: options.model, middleware });
  const model = options.model;
  return wrapProvider({
    provider: {
      languageModel: () => model,
      textEmbeddingModel: () => {
        throw new Error('Embedding is not supported by the cognitive execution model.');
      },
      imageModel: () => {
        throw new Error('Image generation is not supported by the cognitive execution model.');
      },
    },
    languageModelMiddleware: middleware,
  }).languageModel(model.modelId);
}
