// biome-ignore-all lint/style/useNamingConvention: OpenAI wire-protocol payloads require snake_case keys
import {
  asObjectRecord,
  buildSseResponse,
  createShortId,
  type GeminiBridgeContext,
  type GeminiContent,
  type GeminiFunctionDeclaration,
  type GeminiGenerateRequest,
  type GeminiGenerationConfig,
  type GeminiInvocationSuccess,
  type GeminiPart,
  type GeminiToolConfig,
  normalizeGeminiContents,
  parseJsonArgs,
  sanitizeToolParameters,
  stringifyToolOutput,
} from './gemini-protocol-bridge';

interface OpenAIResponsesTool {
  type?: string;
  name?: string;
  description?: string;
  parameters?: Record<string, unknown>;
  function?: {
    name?: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

interface OpenAIResponsesRequest {
  model?: string;
  instructions?: string;
  input?: string | Array<Record<string, unknown>>;
  tools?: OpenAIResponsesTool[];
  tool_choice?: string | { type?: string; name?: string; function?: { name?: string } };
  temperature?: number;
  top_p?: number;
  max_output_tokens?: number;
  stream?: boolean;
}

interface OpenAIChatToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface OpenAIChatMessage {
  role: string;
  content?: unknown;
  tool_calls?: OpenAIChatToolCall[];
  tool_call_id?: string;
  name?: string;
}

interface OpenAIChatRequest {
  model?: string;
  messages?: OpenAIChatMessage[];
  tools?: OpenAIResponsesTool[];
  tool_choice?: string | { type?: string; name?: string; function?: { name?: string } };
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  stop?: string | string[];
  stream?: boolean;
}

interface ResponsesOutputMessage {
  id: string;
  type: 'message';
  status: 'completed';
  role: 'assistant';
  content: Array<{ type: 'output_text'; text: string; annotations: unknown[] }>;
}

interface ResponsesOutputFunctionCall {
  id: string;
  type: 'function_call';
  status: 'completed';
  call_id: string;
  name: string;
  arguments: string;
}

type ResponsesOutputItem = ResponsesOutputMessage | ResponsesOutputFunctionCall;

export function normalizeOpenAIModelName(requestedModel?: string): string | undefined {
  if (!requestedModel) return undefined;
  const trimmed = requestedModel.trim();
  if (!trimmed) return undefined;
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx === -1) return trimmed;
  const prefix = trimmed.slice(0, slashIdx).toLowerCase();
  if (prefix === 'openai' || prefix === 'google' || prefix === 'gemini' || prefix === 'bench') {
    const bare = trimmed.slice(slashIdx + 1).trim();
    return bare || trimmed;
  }
  return trimmed;
}

function extractOpenAIText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      const rec = asObjectRecord(part);
      return typeof rec.text === 'string' ? rec.text : '';
    })
    .filter(Boolean)
    .join('\n');
}

function translateSingleOpenAITool(tool: OpenAIResponsesTool): GeminiFunctionDeclaration | null {
  if (tool.type && tool.type !== 'function') return null;
  const fn = tool.function ?? tool;
  if (!fn.name) return null;
  const parameters = fn.parameters ? sanitizeToolParameters(fn.parameters) : undefined;
  return {
    name: fn.name,
    ...(fn.description ? { description: fn.description } : {}),
    ...(parameters ? { parameters } : {}),
  };
}

function translateOpenAITools(tools?: readonly OpenAIResponsesTool[]): GeminiFunctionDeclaration[] {
  if (!Array.isArray(tools)) return [];
  const declarations: GeminiFunctionDeclaration[] = [];
  for (const tool of tools) {
    const decl = translateSingleOpenAITool(tool);
    if (decl) declarations.push(decl);
  }
  return declarations;
}

function translateOpenAIToolChoice(choice?: OpenAIResponsesRequest['tool_choice']): GeminiToolConfig | undefined {
  if (!choice) return undefined;
  if (typeof choice === 'string') {
    if (choice === 'none') return { functionCallingConfig: { mode: 'NONE' } };
    if (choice === 'required') return { functionCallingConfig: { mode: 'ANY' } };
    return { functionCallingConfig: { mode: 'AUTO' } };
  }
  const fnName = choice.name ?? choice.function?.name;
  if (fnName) {
    return { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [fnName] } };
  }
  return { functionCallingConfig: { mode: 'AUTO' } };
}

function translateResponsesFunctionCall(item: Record<string, unknown>, ctx: GeminiBridgeContext): GeminiContent | null {
  const name = typeof item.name === 'string' ? item.name : '';
  if (!name) return null;
  const callId = typeof item.call_id === 'string' ? item.call_id : createShortId('call');
  ctx.rememberCallName(callId, name);
  const sig = ctx.getThoughtSignature(callId);
  return {
    role: 'model',
    parts: [{ functionCall: { name, args: parseJsonArgs(item.arguments) }, ...(sig ? { thoughtSignature: sig } : {}) }],
  };
}

function translateResponsesFunctionOutput(item: Record<string, unknown>, ctx: GeminiBridgeContext): GeminiContent {
  const callId = typeof item.call_id === 'string' ? item.call_id : '';
  const name = ctx.getCallName(callId) ?? 'tool';
  return {
    role: 'user',
    parts: [{ functionResponse: { name, response: { output: stringifyToolOutput(item.output) } } }],
  };
}

function translateResponsesMessage(item: Record<string, unknown>, systemParts: string[], contents: GeminiContent[]): void {
  const role = typeof item.role === 'string' ? item.role : 'user';
  const text = extractOpenAIText(item.content);
  if (!text) return;
  if (role === 'system' || role === 'developer') {
    systemParts.push(text);
  } else {
    contents.push({ role: role === 'assistant' ? 'model' : 'user', parts: [{ text }] });
  }
}

function translateResponsesItem(item: Record<string, unknown>, ctx: GeminiBridgeContext, systemParts: string[], contents: GeminiContent[]): void {
  const itemType = typeof item.type === 'string' ? item.type : '';
  if (itemType === 'reasoning') return;
  if (itemType === 'function_call') {
    const content = translateResponsesFunctionCall(item, ctx);
    if (content) contents.push(content);
    return;
  }
  if (itemType === 'function_call_output') {
    contents.push(translateResponsesFunctionOutput(item, ctx));
    return;
  }
  translateResponsesMessage(item, systemParts, contents);
}

function collectResponsesInputs(input: OpenAIResponsesRequest['input'], ctx: GeminiBridgeContext, systemParts: string[], contents: GeminiContent[]): void {
  if (typeof input === 'string' && input.length > 0) {
    contents.push({ role: 'user', parts: [{ text: input }] });
    return;
  }
  if (!Array.isArray(input)) return;
  for (const item of input) {
    translateResponsesItem(asObjectRecord(item), ctx, systemParts, contents);
  }
}

function buildResponsesGenerationConfig(body: OpenAIResponsesRequest): GeminiGenerationConfig | undefined {
  const config: GeminiGenerationConfig = {};
  if (typeof body.temperature === 'number') config.temperature = body.temperature;
  if (typeof body.top_p === 'number') config.topP = body.top_p;
  if (typeof body.max_output_tokens === 'number' && body.max_output_tokens > 0) {
    config.maxOutputTokens = body.max_output_tokens;
  }
  return Object.keys(config).length > 0 ? config : undefined;
}

function buildResponsesGeminiRequest(body: OpenAIResponsesRequest, ctx: GeminiBridgeContext): GeminiGenerateRequest {
  const systemParts: string[] = [];
  if (typeof body.instructions === 'string' && body.instructions.trim().length > 0) {
    systemParts.push(body.instructions.trim());
  }
  const contents: GeminiContent[] = [];
  collectResponsesInputs(body.input, ctx, systemParts, contents);
  const declarations = translateOpenAITools(body.tools);
  const toolConfig = declarations.length > 0 ? translateOpenAIToolChoice(body.tool_choice) : undefined;
  const generationConfig = buildResponsesGenerationConfig(body);
  return {
    ...(systemParts.length > 0 ? { systemInstruction: { parts: [{ text: systemParts.join('\n\n') }] } } : {}),
    contents: normalizeGeminiContents(contents),
    ...(declarations.length > 0 ? { tools: [{ functionDeclarations: declarations }] } : {}),
    ...(toolConfig ? { toolConfig } : {}),
    ...(generationConfig ? { generationConfig } : {}),
  };
}

function buildResponsesOutputItems(result: GeminiInvocationSuccess): ResponsesOutputItem[] {
  const items: ResponsesOutputItem[] = [];
  if (result.text.length > 0) {
    items.push({
      id: createShortId('msg'),
      type: 'message',
      status: 'completed',
      role: 'assistant',
      content: [{ type: 'output_text', text: result.text, annotations: [] }],
    });
  }
  for (const call of result.toolCalls) {
    items.push({
      id: createShortId('fc'),
      type: 'function_call',
      status: 'completed',
      call_id: call.id,
      name: call.name,
      arguments: JSON.stringify(call.args),
    });
  }
  return items;
}

function buildResponsesUsage(result: GeminiInvocationSuccess) {
  return {
    input_tokens: result.usage.inputTokens,
    input_tokens_details: { cached_tokens: result.usage.cachedInputTokens },
    output_tokens: result.usage.outputTokens,
    output_tokens_details: { reasoning_tokens: result.usage.reasoningTokens },
    total_tokens: result.usage.inputTokens + result.usage.outputTokens,
  };
}

function buildResponsesPayload(responseId: string, createdAt: number, result: GeminiInvocationSuccess, output: ResponsesOutputItem[]) {
  return {
    id: responseId,
    object: 'response',
    created_at: createdAt,
    status: 'completed',
    model: result.model,
    output,
    output_text: result.text,
    usage: buildResponsesUsage(result),
  };
}

function sseResponsesEvent(eventName: string, sequenceNumber: number, payload: Record<string, unknown>): string {
  return `event: ${eventName}\ndata: ${JSON.stringify({ type: eventName, sequence_number: sequenceNumber, ...payload })}\n\n`;
}

function emitResponsesItemSse(chunks: string[], item: ResponsesOutputItem, outputIndex: number, nextSeq: () => number): void {
  if (item.type === 'message') {
    const text = item.content[0]?.text ?? '';
    const part = { type: 'output_text', text: '', annotations: [] };
    chunks.push(
      sseResponsesEvent('response.output_item.added', nextSeq(), { output_index: outputIndex, item: { ...item, status: 'in_progress', content: [] } }),
    );
    chunks.push(sseResponsesEvent('response.content_part.added', nextSeq(), { item_id: item.id, output_index: outputIndex, content_index: 0, part }));
    chunks.push(sseResponsesEvent('response.output_text.delta', nextSeq(), { item_id: item.id, output_index: outputIndex, content_index: 0, delta: text }));
    chunks.push(sseResponsesEvent('response.output_text.done', nextSeq(), { item_id: item.id, output_index: outputIndex, content_index: 0, text }));
    chunks.push(
      sseResponsesEvent('response.content_part.done', nextSeq(), {
        item_id: item.id,
        output_index: outputIndex,
        content_index: 0,
        part: { type: 'output_text', text, annotations: [] },
      }),
    );
    chunks.push(sseResponsesEvent('response.output_item.done', nextSeq(), { output_index: outputIndex, item }));
    return;
  }
  chunks.push(
    sseResponsesEvent('response.output_item.added', nextSeq(), { output_index: outputIndex, item: { ...item, status: 'in_progress', arguments: '' } }),
  );
  chunks.push(sseResponsesEvent('response.function_call_arguments.delta', nextSeq(), { item_id: item.id, output_index: outputIndex, delta: item.arguments }));
  chunks.push(
    sseResponsesEvent('response.function_call_arguments.done', nextSeq(), {
      item_id: item.id,
      output_index: outputIndex,
      name: item.name,
      arguments: item.arguments,
    }),
  );
  chunks.push(sseResponsesEvent('response.output_item.done', nextSeq(), { output_index: outputIndex, item }));
}

function buildResponsesSse(responseId: string, createdAt: number, result: GeminiInvocationSuccess, output: ResponsesOutputItem[]): Response {
  let seq = 0;
  const nextSeq = () => seq++;
  const fullResponse = buildResponsesPayload(responseId, createdAt, result, output);
  const inProgress = { ...fullResponse, status: 'in_progress', output: [], output_text: '' };
  const chunks: string[] = [
    sseResponsesEvent('response.created', nextSeq(), { response: inProgress }),
    sseResponsesEvent('response.in_progress', nextSeq(), { response: inProgress }),
  ];
  for (let i = 0; i < output.length; i++) {
    emitResponsesItemSse(chunks, output[i], i, nextSeq);
  }
  chunks.push(sseResponsesEvent('response.completed', nextSeq(), { response: fullResponse }));
  return buildSseResponse(chunks);
}

export async function handleOpenAIResponses(req: Request, ctx: GeminiBridgeContext): Promise<Response> {
  const body = (await req.json()) as OpenAIResponsesRequest;
  const geminiPayload = buildResponsesGeminiRequest(body, ctx);
  const result = await ctx.invokeGemini(normalizeOpenAIModelName(body.model), geminiPayload, 'call');
  if (!result.ok) {
    return Response.json({ error: { message: result.errorMessage, type: 'api_error' } }, { status: result.status });
  }
  const responseId = createShortId('resp');
  const createdAt = Math.floor(Date.now() / 1000);
  const output = buildResponsesOutputItems(result);
  if (body.stream === true) {
    return buildResponsesSse(responseId, createdAt, result, output);
  }
  return Response.json(buildResponsesPayload(responseId, createdAt, result, output));
}

function translateSingleChatToolCall(tc: OpenAIChatToolCall, ctx: GeminiBridgeContext): GeminiPart | null {
  const name = tc.function?.name ?? '';
  if (!name) return null;
  const callId = tc.id ?? createShortId('call');
  ctx.rememberCallName(callId, name);
  const sig = ctx.getThoughtSignature(callId);
  return {
    functionCall: { name, args: parseJsonArgs(tc.function?.arguments) },
    ...(sig ? { thoughtSignature: sig } : {}),
  };
}

function translateAssistantChatMessage(msg: OpenAIChatMessage, ctx: GeminiBridgeContext): GeminiPart[] {
  const parts: GeminiPart[] = [];
  const text = extractOpenAIText(msg.content);
  if (text) parts.push({ text });
  for (const tc of msg.tool_calls ?? []) {
    const part = translateSingleChatToolCall(tc, ctx);
    if (part) parts.push(part);
  }
  return parts;
}

function translateToolChatMessage(msg: OpenAIChatMessage, ctx: GeminiBridgeContext): GeminiContent {
  const name = msg.name ?? ctx.getCallName(msg.tool_call_id ?? '') ?? 'tool';
  return { role: 'user', parts: [{ functionResponse: { name, response: { result: stringifyToolOutput(msg.content) } } }] };
}

function translateChatMessage(msg: OpenAIChatMessage, ctx: GeminiBridgeContext, systemParts: string[], contents: GeminiContent[]): void {
  if (msg.role === 'system' || msg.role === 'developer') {
    const text = extractOpenAIText(msg.content);
    if (text) systemParts.push(text);
    return;
  }
  if (msg.role === 'assistant') {
    const parts = translateAssistantChatMessage(msg, ctx);
    if (parts.length > 0) contents.push({ role: 'model', parts });
    return;
  }
  if (msg.role === 'tool' || msg.role === 'function') {
    contents.push(translateToolChatMessage(msg, ctx));
    return;
  }
  const text = extractOpenAIText(msg.content);
  if (text) contents.push({ role: 'user', parts: [{ text }] });
}

function normalizeStopSequences(stop: OpenAIChatRequest['stop']): string[] | undefined {
  if (typeof stop === 'string' && stop.length > 0) return [stop];
  if (Array.isArray(stop) && stop.length > 0) return stop;
  return undefined;
}

function buildChatGenerationConfig(body: OpenAIChatRequest): GeminiGenerationConfig | undefined {
  const config: GeminiGenerationConfig = {};
  if (typeof body.temperature === 'number') config.temperature = body.temperature;
  if (typeof body.top_p === 'number') config.topP = body.top_p;
  const maxTokens = body.max_completion_tokens ?? body.max_tokens;
  if (typeof maxTokens === 'number' && maxTokens > 0) config.maxOutputTokens = maxTokens;
  const stops = normalizeStopSequences(body.stop);
  if (stops) config.stopSequences = stops;
  return Object.keys(config).length > 0 ? config : undefined;
}

function buildChatGeminiRequest(body: OpenAIChatRequest, ctx: GeminiBridgeContext): GeminiGenerateRequest {
  const systemParts: string[] = [];
  const contents: GeminiContent[] = [];
  for (const msg of body.messages ?? []) {
    translateChatMessage(msg, ctx, systemParts, contents);
  }
  const declarations = translateOpenAITools(body.tools);
  const toolConfig = declarations.length > 0 ? translateOpenAIToolChoice(body.tool_choice) : undefined;
  const generationConfig = buildChatGenerationConfig(body);
  return {
    ...(systemParts.length > 0 ? { systemInstruction: { parts: [{ text: systemParts.join('\n\n') }] } } : {}),
    contents: normalizeGeminiContents(contents),
    ...(declarations.length > 0 ? { tools: [{ functionDeclarations: declarations }] } : {}),
    ...(toolConfig ? { toolConfig } : {}),
    ...(generationConfig ? { generationConfig } : {}),
  };
}

function buildChatUsage(result: GeminiInvocationSuccess) {
  return {
    prompt_tokens: result.usage.inputTokens,
    completion_tokens: result.usage.outputTokens,
    total_tokens: result.usage.inputTokens + result.usage.outputTokens,
    prompt_tokens_details: { cached_tokens: result.usage.cachedInputTokens },
    completion_tokens_details: { reasoning_tokens: result.usage.reasoningTokens },
  };
}

function buildChatFinishReason(result: GeminiInvocationSuccess): 'tool_calls' | 'length' | 'stop' {
  if (result.toolCalls.length > 0) return 'tool_calls';
  if (result.finishReason === 'MAX_TOKENS') return 'length';
  return 'stop';
}

function buildChatSse(completionId: string, created: number, result: GeminiInvocationSuccess): Response {
  const finishReason = buildChatFinishReason(result);
  const chunks: string[] = [];
  const pushChunk = (delta: Record<string, unknown>, chunkFinish: string | null, includeUsage = false) => {
    const payload = {
      id: completionId,
      object: 'chat.completion.chunk',
      created,
      model: result.model,
      choices: [{ index: 0, delta, finish_reason: chunkFinish }],
      ...(includeUsage ? { usage: buildChatUsage(result) } : {}),
    };
    chunks.push(`data: ${JSON.stringify(payload)}\n\n`);
  };

  pushChunk({ role: 'assistant', ...(result.text ? { content: result.text } : {}) }, null);
  for (let i = 0; i < result.toolCalls.length; i++) {
    const call = result.toolCalls[i];
    pushChunk(
      {
        tool_calls: [
          {
            index: i,
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.args) },
          },
        ],
      },
      null,
    );
  }
  pushChunk({}, finishReason, true);
  chunks.push('data: [DONE]\n\n');
  return buildSseResponse(chunks);
}

export async function handleOpenAIChatCompletions(req: Request, ctx: GeminiBridgeContext): Promise<Response> {
  const body = (await req.json()) as OpenAIChatRequest;
  const geminiPayload = buildChatGeminiRequest(body, ctx);
  const result = await ctx.invokeGemini(normalizeOpenAIModelName(body.model), geminiPayload, 'call');
  if (!result.ok) {
    return Response.json({ error: { message: result.errorMessage, type: 'api_error' } }, { status: result.status });
  }
  const completionId = createShortId('chatcmpl');
  const created = Math.floor(Date.now() / 1000);
  if (body.stream === true) {
    return buildChatSse(completionId, created, result);
  }
  const toolCalls = result.toolCalls.map((call) => ({
    id: call.id,
    type: 'function',
    function: { name: call.name, arguments: JSON.stringify(call.args) },
  }));
  return Response.json({
    id: completionId,
    object: 'chat.completion',
    created,
    model: result.model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: toolCalls.length > 0 ? result.text || null : result.text,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        },
        finish_reason: buildChatFinishReason(result),
      },
    ],
    usage: buildChatUsage(result),
  });
}
