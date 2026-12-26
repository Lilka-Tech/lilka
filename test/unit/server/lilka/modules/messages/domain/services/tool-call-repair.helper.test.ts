import { describe, expect, it } from 'bun:test';
import type { LanguageModelV3StreamPart, LanguageModelV3ToolCall } from '@ai-sdk/provider';
import { generateText, jsonSchema, NoSuchToolError, streamText, type ToolSet } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { repairToolCall, repairWhitespaceToolCall } from '@/server/lilka/messages/domain/services/tool-call-repair.helper';

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 4, text: 4, reasoning: 0 },
};

function makeToolCall(toolName: string, overrides: Partial<LanguageModelV3ToolCall> = {}): LanguageModelV3ToolCall {
  return {
    type: 'tool-call',
    toolCallId: 'call-1',
    toolName,
    input: JSON.stringify({ name: 'file_read', args: { path: 'README.md' } }),
    ...overrides,
  };
}

describe('repairWhitespaceToolCall / repairToolCall', () => {
  const discoveryTools = {
    execute_tools: { description: 'Execute a tool', inputSchema: jsonSchema({ type: 'object' }) },
    send_task: { description: 'Route task', inputSchema: jsonSchema({ type: 'object' }) },
  } as unknown as ToolSet;

  const directOnlyTools = {
    send_task: { description: 'Route task', inputSchema: jsonSchema({ type: 'object' }) },
  } as unknown as ToolSet;

  it('trims leading, trailing, and multiline whitespace when the trimmed name exists in tools', async () => {
    expect(repairToolCall).toBe(repairWhitespaceToolCall);
    for (const rawName of [' execute_tools', 'execute_tools ', ' \t execute_tools \n ']) {
      const original = makeToolCall(rawName, {
        toolCallId: 'call-trim',
        providerMetadata: { google: { thoughtSignature: 'sig-1' } },
      });
      const repaired = await repairWhitespaceToolCall({ toolCall: original, tools: discoveryTools });
      expect(repaired).toEqual({
        ...original,
        toolName: 'execute_tools',
      });
    }
  });

  it('proxy-wraps direct calls to valid discovered tool slugs into execute_tools({ name, args }) when execute_tools is available', async () => {
    const directCall = makeToolCall('list_lines', {
      toolCallId: 'call-direct-1',
      input: JSON.stringify({ scope: 'project' }),
      providerMetadata: { google: { thoughtSignature: 'sig-wrap' } },
    });
    const repaired = await repairWhitespaceToolCall({ toolCall: directCall, tools: discoveryTools });
    expect(repaired).toEqual({
      ...directCall,
      toolName: 'execute_tools',
      input: JSON.stringify({ name: 'list_lines', args: { scope: 'project' } }),
    });

    // Combined leading/trailing whitespace + direct tool slug + empty input
    const spacedDirect = makeToolCall(' mcp.github:list_issues ', {
      toolCallId: 'call-direct-2',
      input: '',
    });
    const repairedSpaced = await repairWhitespaceToolCall({ toolCall: spacedDirect, tools: discoveryTools });
    expect(repairedSpaced).toEqual({
      ...spacedDirect,
      toolName: 'execute_tools',
      input: JSON.stringify({ name: 'mcp.github:list_issues', args: {} }),
    });
  });

  it('returns null for existing exact tools, invalid slugs, top-level discovery tools, prototype keys, malformed inputs, or when execute_tools is absent', async () => {
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('execute_tools'), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('list_tools'), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('search_tools'), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('   '), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall(' toString '), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall(' constructor '), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('valueOf'), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('InvalidName!'), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('123_bad'), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('list_lines', { input: '{malformed' }), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('list_lines', { input: '[1,2,3]' }), tools: discoveryTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall(' unknown_tool '), tools: directOnlyTools })).toBeNull();
    expect(await repairWhitespaceToolCall({ toolCall: makeToolCall('list_lines', { input: '{}' }), tools: directOnlyTools })).toBeNull();
  });

  it('repairs leading-space execute_tools and transparently proxy-wraps direct calls inside Vercel AI SDK streamText', async () => {
    const executed: unknown[] = [];
    const model = new MockLanguageModelV3({
      doStream: async () => ({
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({
              type: 'tool-call',
              toolCallId: 'call-space-1',
              toolName: ' execute_tools',
              input: JSON.stringify({ name: 'file_read', args: { path: 'wal.log' } }),
            });
            controller.enqueue({
              type: 'tool-call',
              toolCallId: 'call-direct-wrap',
              toolName: 'list_lines',
              input: JSON.stringify({ projectId: 'p-1' }),
            });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
            controller.close();
          },
        }),
      }),
    });

    const result = streamText({
      model,
      prompt: 'Inspect WAL and lines',
      tools: {
        execute_tools: {
          inputSchema: jsonSchema({
            type: 'object',
            properties: { name: { type: 'string' }, args: { type: 'object' } },
            required: ['name'],
          }),
          execute: async (input) => {
            executed.push(input);
            return { ok: true, repaired: true };
          },
        },
      },
      experimental_repairToolCall: repairWhitespaceToolCall,
    });

    const parts = [];
    for await (const part of result.fullStream) {
      parts.push(part);
    }

    expect(executed).toEqual([
      { name: 'file_read', args: { path: 'wal.log' } },
      { name: 'list_lines', args: { projectId: 'p-1' } },
    ]);
    expect(parts.some((part) => part.type === 'tool-error')).toBe(false);
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-result',
        toolCallId: 'call-space-1',
        toolName: 'execute_tools',
        output: { ok: true, repaired: true },
      }),
    );
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-result',
        toolCallId: 'call-direct-wrap',
        toolName: 'execute_tools',
        output: { ok: true, repaired: true },
      }),
    );
  });

  it('repairs leading-space and proxy-wrapped calls in generateText while rejecting unknown tools without execute_tools or invalid names', async () => {
    const executed: unknown[] = [];
    const repairModel = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [
          {
            type: 'tool-call',
            toolCallId: 'gen-space-1',
            toolName: ' execute_tools ',
            input: JSON.stringify({ name: 'run_shell', args: { command: 'ls' } }),
          },
          {
            type: 'tool-call',
            toolCallId: 'gen-direct-1',
            toolName: 'file_read',
            input: JSON.stringify({ path: 'README.md' }),
          },
        ],
        finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
        usage,
        warnings: [],
      }),
    });

    const okResult = await generateText({
      model: repairModel,
      prompt: 'List files',
      tools: {
        execute_tools: {
          inputSchema: jsonSchema({ type: 'object', properties: { name: { type: 'string' }, args: { type: 'object' } } }),
          execute: async (input) => {
            executed.push(input);
            return { listed: true };
          },
        },
      },
      experimental_repairToolCall: repairWhitespaceToolCall,
    });

    expect(executed).toEqual([
      { name: 'run_shell', args: { command: 'ls' } },
      { name: 'file_read', args: { path: 'README.md' } },
    ]);
    expect(okResult.toolResults).toContainEqual(expect.objectContaining({ toolCallId: 'gen-space-1', toolName: 'execute_tools', output: { listed: true } }));
    expect(okResult.toolResults).toContainEqual(expect.objectContaining({ toolCallId: 'gen-direct-1', toolName: 'execute_tools', output: { listed: true } }));

    // Without execute_tools, unknown tools still fail with NoSuchToolError
    const unknownModel = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'tool-call', toolCallId: 'gen-unknown', toolName: ' nonexistent_tool ', input: '{}' }],
        finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
        usage,
        warnings: [],
      }),
    });

    const badResult = await generateText({
      model: unknownModel,
      prompt: 'Call missing tool',
      tools: {
        send_task: {
          inputSchema: jsonSchema({ type: 'object' }),
          execute: async () => ({}),
        },
      },
      experimental_repairToolCall: repairWhitespaceToolCall,
    });

    expect(badResult.toolCalls[0]).toMatchObject({ invalid: true });
    expect(NoSuchToolError.isInstance((badResult.toolCalls[0] as { error?: unknown }).error)).toBe(true);

    // Even with execute_tools, invalid tool slugs fail with NoSuchToolError
    const invalidSlugModel = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [{ type: 'tool-call', toolCallId: 'gen-bad-slug', toolName: 'Invalid!Tool', input: '{}' }],
        finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
        usage,
        warnings: [],
      }),
    });

    const invalidSlugResult = await generateText({
      model: invalidSlugModel,
      prompt: 'Call invalid slug',
      tools: {
        execute_tools: {
          inputSchema: jsonSchema({ type: 'object' }),
          execute: async () => ({}),
        },
      },
      experimental_repairToolCall: repairWhitespaceToolCall,
    });

    expect(invalidSlugResult.toolCalls[0]).toMatchObject({ invalid: true });
    expect(NoSuchToolError.isInstance((invalidSlugResult.toolCalls[0] as { error?: unknown }).error)).toBe(true);
  });
});
