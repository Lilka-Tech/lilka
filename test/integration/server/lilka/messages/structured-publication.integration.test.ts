import { expect, it } from 'bun:test';
import { request } from 'node:http';
import { z } from 'zod';
import { parseOperationalEnvelope } from '@/server/lilka/improvements/domain/services/memory-engine-operational-envelope';
import { StructuredPublicationSession } from '@/server/lilka/messages/domain/services/structured-publication-session';
import { AcpStructuredPublicationBridge } from '@/server/lilka/messages/outbound/adapters/acp-structured-publication.bridge';

const schema = z.object({ id: z.uuid(), output: z.string() }).strict();
const valid = { id: '00000000-0000-4000-8000-000000000001', output: 'quoted { braces } and </publication> are literal data' };
async function setup() {
  const session = new StructuredPublicationSession(schema);
  const bridge = new AcpStructuredPublicationBridge(session.definition('publish_result'));
  const config = await bridge.open();
  const env = Object.fromEntries(config.env.map(({ name, value }) => [name, value]));
  const post = async (arguments_: unknown, name = 'publish_result') =>
    fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` },
      body: JSON.stringify({ name, arguments: arguments_ }),
    });
  return { session, bridge, env, post };
}
it('accepts only one explicit schema-valid publication; literal braces/tags never select a result', async () => {
  const f = await setup();
  try {
    const tools = await fetch(`${f.env.LILKA_WORKSPACE_URL}/tools`, { headers: { authorization: `Bearer ${f.env.LILKA_WORKSPACE_TOKEN}` } });
    expect((await tools.json()).tools.map((tool: { name: string }) => tool.name)).toEqual(['publish_result']);
    expect(() => f.session.read()).toThrow('required');
    expect((await f.post(valid)).status).toBe(200);
    expect(f.session.read()).toEqual(valid);
    expect((await f.post(valid)).status).toBe(400);
    expect(() => f.session.read()).toThrow('required');
  } finally {
    await f.bridge.close();
  }
});
for (const input of [
  { ...valid, id: 'not-uuid' },
  { ...valid, unexpected: 'injected' },
  { ...valid, __activeProjectId: 'foreign' },
  { output: 'missing id' },
]) {
  it('latches an invalid publication even if a provider attempts a valid retry', async () => {
    const f = await setup();
    try {
      expect((await f.post(input)).status).toBe(400);
      expect((await f.post(valid)).status).toBe(400);
      expect(() => f.session.read()).toThrow('required');
    } finally {
      await f.bridge.close();
    }
  });
}
it('denies foreign tools and unauthenticated calls without dispatching anything', async () => {
  const f = await setup();
  try {
    expect((await fetch(`${f.env.LILKA_WORKSPACE_URL}/execute`, { method: 'POST', body: '{}' })).status).toBe(401);
    expect((await f.post(valid, 'write_memory')).status).toBe(400);
    expect(() => f.session.read()).toThrow('required');
  } finally {
    await f.bridge.close();
  }
});
it('closes promptly with an authenticated incomplete publication body', async () => {
  const f = await setup();
  const pending = request(`${f.env.LILKA_WORKSPACE_URL}/execute`, {
    method: 'POST',
    headers: { authorization: `Bearer ${f.env.LILKA_WORKSPACE_TOKEN}`, 'Content-Length': '5000' },
  });
  pending.on('error', () => {});
  pending.flushHeaders();
  pending.write('{');
  await new Promise((resolve) => setTimeout(resolve, 20));
  try {
    await Promise.race([f.bridge.close(), new Promise((_, reject) => setTimeout(() => reject(new Error('cleanup hung')), 1000))]);
    expect(() => f.session.read()).toThrow('required');
  } finally {
    pending.destroy();
    await f.bridge.close();
  }
});
it('parses an entire JSON publication or entire JSON fence and rejects prose/fragments/multiple objects', () => {
  expect(parseOperationalEnvelope(JSON.stringify(valid))).toEqual(valid);
  expect(parseOperationalEnvelope(`\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\`\n`)).toEqual(valid);
  for (const text of [
    `Reasoning ${JSON.stringify(valid)}`,
    `${JSON.stringify(valid)} done`,
    `${JSON.stringify(valid)}${JSON.stringify(valid)}`,
    '<publication>{"output":"foo"}</publication>',
    '```json\n{}\n``` prose',
    '```json\n{}\n```\n```json\n{}\n```',
  ])
    expect(() => parseOperationalEnvelope(text)).toThrow();
});

it('kills the ACP child and closes its reader even when publication cleanup rejects', async () => {
  const { AcpStreamAdapter } = await import('@/server/lilka/messages/outbound/adapters/acp-stream.adapter');
  const adapter = Object.create(AcpStreamAdapter.prototype) as InstanceType<typeof AcpStreamAdapter>;
  let killed = false,
    readerClosed = false,
    otherBridgeClosed = false;
  await expect(
    adapter.closeConnection({
      writeRequest: () => undefined,
      terminals: new Map(),
      publicationBridge: {
        close: async () => {
          throw new Error('synthetic cleanup failure');
        },
      },
      workspaceBridge: {
        close: async () => {
          otherBridgeClosed = true;
        },
      },
      orchestrationBridge: null,
      mcpObservabilityBridges: [],
      requestContext: { toolInputTracker: { reset: () => {} } },
      rl: {
        close: () => {
          readerClosed = true;
        },
      },
      acpProcess: {
        kill: () => {
          killed = true;
        },
      },
    } as never),
  ).rejects.toThrow('ACP resource cleanup failed');
  expect(killed).toBe(true);
  expect(readerClosed).toBe(true);
  expect(otherBridgeClosed).toBe(true);
});

it('rejects isolated Kiro mode overrides before applying a model and still denies forged publisher permissions', async () => {
  const { AcpStreamAdapter } = await import('@/server/lilka/messages/outbound/adapters/acp-stream.adapter');
  const adapter = Object.create(AcpStreamAdapter.prototype) as any;
  adapter.logger = { info() {} };
  const writes: unknown[] = [];
  const base = {
    sessionId: 'synthetic',
    sessionResult: { modes: { currentModeId: 'lilka-memory-evaluation', availableModes: [{ id: 'kiro_default', name: 'Default' }] } },
    lockAgentMode: true,
    strict: true,
    writeRequest: (...args: unknown[]) => {
      writes.push(args);
      return {};
    },
    readUntilResponse: async () => ({}),
  };
  await expect(adapter.applySavedAcpOptions({ ...base, acpOptions: { mode: 'kiro_default', model: 'some-model' } })).rejects.toThrow(
    'agent mode cannot be changed',
  );
  expect(writes).toEqual([]);
  await expect(
    adapter.applySavedAcpOptions({
      ...base,
      sessionResult: { modes: { currentModeId: 'kiro_default', availableModes: [{ id: 'kiro_default', name: 'Default' }] } },
      acpOptions: {},
    }),
  ).rejects.toThrow('owned publication agent');
  const model = { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'old', options: [{ value: 'new', name: 'New' }] };
  await adapter.applySavedAcpOptions({
    ...base,
    sessionResult: { ...base.sessionResult, configOptions: [model] },
    acpOptions: { model: 'new' },
    readUntilResponse: async () => ({ configOptions: [{ ...model, currentValue: 'new' }] }),
  });
  expect(writes).toHaveLength(1);
  expect(
    adapter.handleRequestPermission(
      { toolCall: { title: '@lilka-publication/publish_result', rawInput: { name: 'publish_result' } }, options: [{ kind: 'allow_once', optionId: 'yes' }] },
      { nativePermissionPolicy: 'deny' },
    ),
  ).toEqual({ outcome: { outcome: 'cancelled' } });
});

it('keeps the owned Kiro profile locked when model refresh exposes an agent option or changes the mode', async () => {
  const { AcpStreamAdapter } = await import('@/server/lilka/messages/outbound/adapters/acp-stream.adapter');
  const adapter = Object.create(AcpStreamAdapter.prototype) as any;
  adapter.logger = { warn() {} };
  const writes: unknown[] = [];
  const model = { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'old', options: [{ value: 'new', name: 'New' }] };
  const base = {
    sessionId: 'synthetic',
    sessionResult: {
      modes: { currentModeId: 'lilka-memory-evaluation', availableModes: [{ id: 'lilka-memory-evaluation', name: 'Owned' }] },
      configOptions: [model],
    },
    lockAgentMode: true,
    strict: true,
    writeRequest: (...args: unknown[]) => {
      writes.push(args);
      return {};
    },
  };
  await expect(
    adapter.applySavedAcpOptions({
      ...base,
      acpOptions: { model: 'new', profile: 'kiro_default' },
      readUntilResponse: async () => ({
        configOptions: [
          { ...model, currentValue: 'new' },
          {
            id: 'profile',
            name: 'Agent',
            category: 'agent',
            type: 'select',
            currentValue: 'lilka-memory-evaluation',
            options: [{ value: 'kiro_default', name: 'Default' }],
          },
        ],
      }),
    }),
  ).rejects.toThrow('agent mode cannot be changed');
  expect(writes).toHaveLength(1);
  await expect(
    adapter.applySavedAcpOptions({
      ...base,
      acpOptions: { model: 'new' },
      readUntilResponse: async () => ({
        modes: { currentModeId: 'kiro_default', availableModes: [{ id: 'kiro_default', name: 'Default' }] },
        configOptions: [{ ...model, currentValue: 'new' }],
      }),
    }),
  ).rejects.toThrow('changed its owned publication agent');
  await expect(
    adapter.applyConfigOptionOnConnection(
      {
        isolatedAgentMode: 'lilka-memory-evaluation',
        discovery: { configOptions: [], modes: null },
        writeRequest: () => {
          throw new Error('must not dispatch');
        },
      },
      { kind: 'mode', optionId: 'mode', value: 'kiro_default' },
    ),
  ).rejects.toThrow('agent mode cannot be changed');
});

it('rejects unexposed strict ACP options and a notification-only profile escape', async () => {
  const { AcpStreamAdapter } = await import('@/server/lilka/messages/outbound/adapters/acp-stream.adapter');
  const adapter = Object.create(AcpStreamAdapter.prototype) as any;
  adapter.logger = { warn() {} };
  await expect(
    adapter.applySavedAcpOptions({
      sessionId: 'synthetic',
      sessionResult: {},
      acpOptions: { model: 'unexposed' },
      strict: true,
      writeRequest: () => {
        throw new Error('must not dispatch');
      },
      readUntilResponse: async () => ({}),
    }),
  ).rejects.toThrow('does not expose');
  const connection = {
    isolatedAgentMode: 'lilka-memory-evaluation',
    sessionId: 'synthetic',
    discovery: { configOptions: [{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'old' }], modes: null },
    writeRequest: () => ({}),
  };
  adapter.readUntilResponse = async (_iterator: unknown, _request: unknown, _handler: unknown, update: (value: unknown) => void) => {
    update({
      sessionUpdate: 'config_option_update',
      configOptions: [
        {
          id: 'profile',
          name: 'Agent',
          category: 'agent',
          type: 'select',
          currentValue: 'kiro_default',
          options: [{ value: 'kiro_default', name: 'Default' }],
        },
      ],
    });
    return {};
  };
  await expect(adapter.applyConfigOptionOnConnection(connection, { kind: 'config', optionId: 'model', value: 'new' })).rejects.toThrow(
    'changed its owned publication agent',
  );
  expect(connection.discovery.configOptions[0].currentValue).toBe('old');
  adapter.readUntilResponse = async () => ({});
  await expect(adapter.applyConfigOptionOnConnection(connection, { kind: 'config', optionId: 'model', value: 'new' })).rejects.toThrow('did not confirm');
});
