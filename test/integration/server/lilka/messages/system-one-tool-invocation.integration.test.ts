import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { SystemOneToolInvocationAdapter } from '@/server/lilka/messages/outbound/adapters/tool-invocation.adapter';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

const bridge = new SystemOneToolInvocationAdapter();
const schema = { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } as const;
const makeTools = (execute: (args: unknown) => unknown): DomainToolSet => ({ read_file: { inputSchema: jsonSchema(schema), execute } });

describe('System One ordinary Tool invocation', () => {
  it('runs an authorized valid Tool and emits normal lifecycle events', async () => {
    const events: string[] = [];
    const result = await bridge.invoke({
      toolName: 'read_file',
      args: { path: 'package.json' },
      decisionSchema: schema,
      resolveLiveTools: async () => makeTools((args) => ({ content: args })),
      emit: (event) => {
        events.push(event.phase);
      },
    });
    expect(result).toEqual({ content: { path: 'package.json' } });
    expect(events).toEqual(['before', 'after']);
  });

  it('rejects revoked grant, changed schema and invalid args before an effect', async () => {
    let effects = 0;
    const execute = () => {
      effects += 1;
      return 'effect';
    };
    const events: string[] = [];
    const emit = (event: { phase: string }) => {
      events.push(event.phase);
    };
    await expect(
      bridge.invoke({ toolName: 'read_file', args: { path: 'package.json' }, decisionSchema: schema, resolveLiveTools: async () => ({}), emit }),
    ).rejects.toThrow('TOOL_GRANT_REVOKED');
    await expect(
      bridge.invoke({
        toolName: 'read_file',
        args: { path: 'package.json' },
        decisionSchema: schema,
        resolveLiveTools: async () => ({ read_file: { inputSchema: jsonSchema({ type: 'object', properties: {} }), execute } }),
        emit,
      }),
    ).rejects.toThrow('TOOL_SCHEMA_CHANGED');
    await expect(
      bridge.invoke({ toolName: 'read_file', args: { path: 1 }, decisionSchema: schema, resolveLiveTools: async () => makeTools(execute), emit }),
    ).rejects.toThrow('TOOL_INPUT_INVALID');
    expect(effects).toBe(0);
    expect(events).toEqual(['before', 'error', 'before', 'error', 'before', 'error']);
  });

  it('rejects an unconfirmed Tool and records execution errors', async () => {
    let effects = 0;
    const tools = makeTools(() => {
      effects += 1;
      throw new Error('disk failed');
    });
    tools.read_file!.needsApproval = true;
    const events: string[] = [];
    const input = {
      toolName: 'read_file',
      args: { path: 'package.json' },
      decisionSchema: schema,
      resolveLiveTools: async () => tools,
      emit: (event: { phase: string }) => {
        events.push(event.phase);
      },
    };
    await expect(bridge.invoke(input)).rejects.toThrow('TOOL_CONFIRMATION_REQUIRED');
    expect(effects).toBe(0);
    await expect(bridge.invoke({ ...input, confirmed: true })).rejects.toThrow('disk failed');
    expect(effects).toBe(1);
    expect(events).toEqual(['before', 'error', 'before', 'error']);
  });
});
