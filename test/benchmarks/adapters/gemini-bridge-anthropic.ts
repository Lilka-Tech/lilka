// biome-ignore-all lint/style/useNamingConvention: Anthropic wire-protocol payloads require snake_case keys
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
  sanitizeToolParameters,
  stringifyToolOutput,
} from './gemini-protocol-bridge';

interface AnthropicContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

interface AnthropicTool {
  name?: string;
  description?: string;
  input_schema?: Record<string, unknown>;
}

interface AnthropicMessagesRequest {
  model?: string;
  max_tokens?: number;
  system?: string | Array<{ type?: string; text?: string }>;
  messages?: AnthropicMessage[];
  tools?: AnthropicTool[];
  tool_choice?: { type?: string; name?: string };
  temperature?: number;
  top_p?: number;
  stop_sequences?: string[];
  stream?: boolean;
}

type AnthropicResponseBlock = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

function extractSystemText(system: AnthropicMessagesRequest['system']): string | undefined {
  if (typeof system === 'string') return system.trim() || undefined;
  if (!Array.isArray(system)) return undefined;
  const joined = system
    .map((block) => (typeof block?.text === 'string' ? block.text : ''))
    .filter(Boolean)
    .join('\n\n');
  return joined.trim() || undefined;
}

function translateToolUseBlock(block: AnthropicContentBlock, ctx: GeminiBridgeContext): GeminiPart | null {
  if (!block.name) return null;
  const callId = block.id ?? createShortId('toolu');
  ctx.rememberCallName(callId, block.name);
  const sig = ctx.getThoughtSignature(callId);
  return {
    functionCall: {
      name: block.name,
      args: asObjectRecord(block.input),
    },
    ...(sig ? { thoughtSignature: sig } : {}),
  };
}

function translateToolResultBlock(block: AnthropicContentBlock, ctx: GeminiBridgeContext): GeminiPart {
  const callId = block.tool_use_id ?? '';
  const name = ctx.getCallName(callId) ?? 'tool';
  const text = stringifyToolOutput(block.content);
  return {
    functionResponse: {
      name,
      response: block.is_error ? { error: text || 'Tool error' } : { result: text },
    },
  };
}

function translateMessageBlocks(blocks: readonly AnthropicContentBlock[], ctx: GeminiBridgeContext): GeminiPart[] {
  const parts: GeminiPart[] = [];
  for (const block of blocks) {
    if (block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
      parts.push({ text: block.text });
    } else if (block.type === 'tool_use') {
      const part = translateToolUseBlock(block, ctx);
      if (part) parts.push(part);
    } else if (block.type === 'tool_result') {
      parts.push(translateToolResultBlock(block, ctx));
    }
  }
  return parts;
}

function translateSingleAnthropicMessage(message: AnthropicMessage, ctx: GeminiBridgeContext): GeminiContent | null {
  const role: 'user' | 'model' = message.role === 'assistant' ? 'model' : 'user';
  if (typeof message.content === 'string') {
    return message.content.length > 0 ? { role, parts: [{ text: message.content }] } : null;
  }
  if (!Array.isArray(message.content)) return null;
  const parts = translateMessageBlocks(message.content, ctx);
  return parts.length > 0 ? { role, parts } : null;
}

function translateAnthropicMessages(messages: readonly AnthropicMessage[], ctx: GeminiBridgeContext): GeminiContent[] {
  const rawContents: GeminiContent[] = [];
  for (const message of messages) {
    const translated = translateSingleAnthropicMessage(message, ctx);
    if (translated) rawContents.push(translated);
  }
  return normalizeGeminiContents(rawContents);
}

function translateAnthropicTools(tools?: readonly AnthropicTool[]): GeminiFunctionDeclaration[] {
  if (!Array.isArray(tools)) return [];
  const declarations: GeminiFunctionDeclaration[] = [];
  for (const tool of tools) {
    if (!tool?.name) continue;
    const parameters = tool.input_schema ? sanitizeToolParameters(tool.input_schema) : undefined;
    declarations.push({
      name: tool.name,
      ...(tool.description ? { description: tool.description } : {}),
      ...(parameters ? { parameters } : {}),
    });
  }
  return declarations;
}

function translateAnthropicToolChoice(choice?: AnthropicMessagesRequest['tool_choice']): GeminiToolConfig | undefined {
  if (!choice?.type) return undefined;
  if (choice.type === 'none') return { functionCallingConfig: { mode: 'NONE' } };
  if (choice.type === 'any') return { functionCallingConfig: { mode: 'ANY' } };
  if (choice.type === 'tool' && choice.name) {
    return { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [choice.name] } };
  }
  return { functionCallingConfig: { mode: 'AUTO' } };
}

function buildGenerationConfig(body: AnthropicMessagesRequest): GeminiGenerationConfig | undefined {
  const config: GeminiGenerationConfig = {};
  if (typeof body.temperature === 'number') config.temperature = body.temperature;
  if (typeof body.top_p === 'number') config.topP = body.top_p;
  if (typeof body.max_tokens === 'number' && body.max_tokens > 0) config.maxOutputTokens = body.max_tokens;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length > 0) config.stopSequences = body.stop_sequences;
  return Object.keys(config).length > 0 ? config : undefined;
}

function buildGeminiRequest(body: AnthropicMessagesRequest, ctx: GeminiBridgeContext): GeminiGenerateRequest {
  const systemText = extractSystemText(body.system);
  const declarations = translateAnthropicTools(body.tools);
  const toolConfig = declarations.length > 0 ? translateAnthropicToolChoice(body.tool_choice) : undefined;
  const generationConfig = buildGenerationConfig(body);
  return {
    ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
    contents: translateAnthropicMessages(body.messages ?? [], ctx),
    ...(declarations.length > 0 ? { tools: [{ functionDeclarations: declarations }] } : {}),
    ...(toolConfig ? { toolConfig } : {}),
    ...(generationConfig ? { generationConfig } : {}),
  };
}

function buildAnthropicBlocks(result: GeminiInvocationSuccess): AnthropicResponseBlock[] {
  const blocks: AnthropicResponseBlock[] = [];
  if (result.text.length > 0) {
    blocks.push({ type: 'text', text: result.text });
  }
  for (const call of result.toolCalls) {
    blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.args });
  }
  return blocks;
}

function resolveStopReason(result: GeminiInvocationSuccess): 'tool_use' | 'max_tokens' | 'end_turn' {
  if (result.toolCalls.length > 0) return 'tool_use';
  if (result.finishReason === 'MAX_TOKENS') return 'max_tokens';
  return 'end_turn';
}

function buildAnthropicUsage(result: GeminiInvocationSuccess) {
  return {
    input_tokens: Math.max(0, result.usage.inputTokens - result.usage.cachedInputTokens),
    cache_read_input_tokens: result.usage.cachedInputTokens,
    cache_creation_input_tokens: 0,
    output_tokens: result.usage.outputTokens,
  };
}

function sseEvent(eventName: string, payload: Record<string, unknown>): string {
  return `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function emitAnthropicBlockSse(chunks: string[], block: AnthropicResponseBlock, index: number): void {
  if (block.type === 'text') {
    chunks.push(sseEvent('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }));
    chunks.push(sseEvent('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } }));
    chunks.push(sseEvent('content_block_stop', { type: 'content_block_stop', index }));
    return;
  }
  chunks.push(
    sseEvent('content_block_start', {
      type: 'content_block_start',
      index,
      content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} },
    }),
  );
  chunks.push(
    sseEvent('content_block_delta', {
      type: 'content_block_delta',
      index,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
    }),
  );
  chunks.push(sseEvent('content_block_stop', { type: 'content_block_stop', index }));
}

function buildAnthropicSse(messageId: string, result: GeminiInvocationSuccess, blocks: readonly AnthropicResponseBlock[]): Response {
  const usage = buildAnthropicUsage(result);
  const stopReason = resolveStopReason(result);
  const chunks: string[] = [
    sseEvent('message_start', {
      type: 'message_start',
      message: {
        id: messageId,
        type: 'message',
        role: 'assistant',
        model: result.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { ...usage, output_tokens: 1 },
      },
    }),
  ];
  for (let i = 0; i < blocks.length; i++) {
    emitAnthropicBlockSse(chunks, blocks[i], i);
  }
  chunks.push(
    sseEvent('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: usage.output_tokens },
    }),
  );
  chunks.push(sseEvent('message_stop', { type: 'message_stop' }));
  return buildSseResponse(chunks);
}

export async function handleAnthropicCountTokens(req: Request): Promise<Response> {
  try {
    const text = await req.text();
    const estimate = Math.max(1, Math.ceil(text.length / 4));
    return Response.json({ input_tokens: estimate });
  } catch {
    return Response.json({ input_tokens: 1 });
  }
}

export async function handleAnthropicMessages(req: Request, ctx: GeminiBridgeContext): Promise<Response> {
  const body = (await req.json()) as AnthropicMessagesRequest;
  const geminiPayload = buildGeminiRequest(body, ctx);
  const result = await ctx.invokeGemini(body.model, geminiPayload, 'toolu');
  if (!result.ok) {
    return Response.json({ type: 'error', error: { type: 'api_error', message: result.errorMessage } }, { status: result.status });
  }
  const messageId = createShortId('msg');
  const blocks = buildAnthropicBlocks(result);
  if (body.stream === true) {
    return buildAnthropicSse(messageId, result, blocks);
  }
  return Response.json({
    id: messageId,
    type: 'message',
    role: 'assistant',
    model: result.model,
    content: blocks,
    stop_reason: resolveStopReason(result),
    stop_sequence: null,
    usage: buildAnthropicUsage(result),
  });
}
