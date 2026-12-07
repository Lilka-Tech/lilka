import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { assertMcpExpected, assertMcpSchema, executeSessionMcp, selectSessionMcp } from './mcp-call.mjs';
import { validateAcpScenario } from './scenario.mjs';

const server = {
  type: 'stdio',
  name: 'lilka-workspace',
  command: process.execPath,
  args: [fileURLToPath(new URL('./mcp-wire-entry.mjs', import.meta.url))],
  env: [{ name: 'LILKA_WORKSPACE_URL', value: 'http://127.0.0.1:1' }],
};
test('actual MCP stdio discovery/call result is validated and child transport closes', async () => {
  const events: any[] = [];
  await executeSessionMcp({
    servers: [server],
    step: { serverName: 'lilka-workspace', name: 'fixture-call', args: { id: 'owned-id' }, expectedJson: { success: true, id: 'owned-id', calls: 1 } },
    notify: (event: any) => events.push(event),
  });
  expect(events.map((event) => event.type)).toEqual(['mcp-call-result', 'mcp-call-closed']);
  expect(events[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(events[0].matched).toBe(true);
});
test('MCP fixture rejects missing server, egress, forged result and unbounded arguments', () => {
  expect(() => selectSessionMcp([], 'lilka-workspace')).toThrow('SERVER_REQUIRED');
  expect(() => selectSessionMcp([{ ...server, env: [{ name: 'LILKA_WORKSPACE_URL', value: 'https://example.com' }] }], 'lilka-workspace')).toThrow('LOOPBACK');
  expect(() => assertMcpExpected({ content: [{ type: 'text', text: '{"success":false}' }] }, { success: true })).toThrow('MISMATCH');
  expect(() =>
    validateAcpScenario({
      version: 1,
      id: 'invalid',
      watchdogMs: 5000,
      turns: [
        { expectedUserMessage: 'p', steps: [{ type: 'mcp-call', serverName: 'lilka-workspace', name: 'fixture-call', args: { huge: 'x'.repeat(65536) } }] },
      ],
    }),
  ).toThrow('INVALID_MCP_CALL');
});

test('MCP script has no default-success expectation', () => {
  const base = { type: 'mcp-call', serverName: 'lilka-workspace', name: 'fixture-call', args: { id: 'owned-id' } };
  for (const expectation of [{}, { expectedJson: {} }, { expectedJson: { success: true }, expectedError: { code: -32000, message: 'denied' } }])
    expect(() =>
      validateAcpScenario({ version: 1, id: 'no-default', watchdogMs: 5000, turns: [{ expectedUserMessage: 'p', steps: [{ ...base, ...expectation }] }] }),
    ).toThrow('EXACT_EXPECTATION_REQUIRED');
});

test('actual MCP JSON-RPC rejection requires exact native code and message', async () => {
  const events: any[] = [];
  await executeSessionMcp({
    servers: [server],
    step: {
      serverName: 'lilka-workspace',
      name: 'fixture-call',
      args: { id: 'expected-error' },
      expectedError: { code: -32000, message: 'ACP_DELEGATION_TARGET_INVALID' },
    },
    notify: (event: any) => events.push(event),
  });
  expect(events[0]).toMatchObject({ type: 'mcp-call-error', code: -32000, matched: true });
  await expect(
    executeSessionMcp({
      servers: [server],
      step: { serverName: 'lilka-workspace', name: 'fixture-call', args: { id: 'expected-error' }, expectedError: { code: -32000, message: 'WRONG_ERROR' } },
      notify: () => {},
    }),
  ).rejects.toThrow('ACP_DELEGATION_TARGET_INVALID');
});

test('opt-in assertion validates actual MCP catalog enum, positive control and exact schema rejection over stdio', async () => {
  const good = { invocationId: 'fixture-invocation', leaderTargetAgentId: 'leader-id', tasks: [{ targetAgentId: 'worker-id', prompt: 'work' }] },
    bad = { ...good, tasks: [{ targetAgentId: 'acp-only', prompt: 'forbidden' }] };
  const schemaAssertion = { includedTargetIds: ['leader-id', 'worker-id'], excludedTargetIds: ['acp-only'], validArguments: good };
  for (const valid of [true, false]) {
    const events: any[] = [];
    await executeSessionMcp({
      servers: [server],
      step: {
        serverName: 'lilka-workspace',
        name: 'spawn_subagent_team',
        args: valid ? good : bad,
        schemaAssertion: { ...schemaAssertion, expectedValid: valid },
        ...(valid ? { expectedJson: { success: true, calls: 1 } } : { expectedError: { code: -32000, message: 'Invalid tool arguments' } }),
      },
      notify: (event: any) => events.push(event),
    });
    expect(events[0]).toMatchObject({ type: 'mcp-schema-validated', positiveControlValid: true, argsValid: valid, includedTargets: 2, excludedTargets: 1 });
    expect(events.map((event) => event.type)).toEqual(['mcp-schema-validated', valid ? 'mcp-call-result' : 'mcp-call-error', 'mcp-call-closed']);
  }
  const { acpNativeDelegationSchemas } = await import('@/server/shared/types/acp-native-delegation');
  const tool = { inputSchema: acpNativeDelegationSchemas(['leader-id', 'worker-id']).team };
  const step = { name: 'spawn_subagent_team', args: bad, schemaAssertion: { ...schemaAssertion, expectedValid: false } };
  expect(() => assertMcpSchema({ inputSchema: acpNativeDelegationSchemas(['leader-id', 'worker-id', 'acp-only']).team }, step)).toThrow(
    'EXCLUDED_TARGET_EXPOSED',
  );
  expect(() => assertMcpSchema(tool, { ...step, args: { ...bad, tasks: [{ targetAgentId: 'acp-only' }] } })).toThrow('NEGATIVE_NOT_TARGET_ENUM');
  expect(() => assertMcpSchema(tool, { ...step, schemaAssertion: { ...step.schemaAssertion, validArguments: bad } })).toThrow('POSITIVE_CONTROL_INVALID');
  expect(() =>
    validateAcpScenario({
      version: 1,
      id: 'bad-schema-proof',
      watchdogMs: 5000,
      turns: [
        {
          steps: [
            {
              type: 'mcp-call',
              serverName: 'lilka-workspace',
              name: step.name,
              args: bad,
              expectedError: { code: -32000, message: 'Invalid tool arguments' },
              schemaAssertion: { ...schemaAssertion, expectedValid: false, includedTargetIds: ['acp-only'] },
            },
          ],
        },
      ],
    }),
  ).toThrow('SCHEMA_ASSERTION_INVALID');
});
