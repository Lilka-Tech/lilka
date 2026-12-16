import { expect, test } from 'bun:test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { acpNativeDelegationSchemas } from '@/server/shared/types/acp-native-delegation';
import { nativePressureOutput } from '../../../../fixtures/acp/acp-native-pressure-payload.mjs';
import { createAcpFixtureEndpoint, launchAcpFixture } from '../../../../fixtures/acp/launch.mjs';
import { assertMcpExpected, assertMcpSchema, executeSessionMcp, selectSessionMcp } from '../../../../fixtures/acp/mcp-call.mjs';
import { ACP_READINESS_PROMPT, inspectRejectedAcpPrompt, matchesAcpTurn, validateAcpScenario } from '../../../../fixtures/acp/scenario.mjs';

function makeHumanScenario(kind: 'human' | 'human-cancel') {
  return {
    version: 1,
    id: `local-${kind}`,
    watchdogMs: 60000,
    turnSelection: 'prompt-matched',
    lifecycle: [{ method: 'initialize' }, { method: 'session/new' }],
    turns: [
      {
        expectedUserMessage: 'LOCAL_HUMAN',
        steps: [
          { type: 'text', text: 'BEFORE_QUESTION' },
          {
            type: 'human-question',
            id: 'choose',
            params: {
              mode: 'form',
              message: 'Synthetic choice',
              requestedSchema: {
                type: 'object',
                properties: {
                  choice: {
                    type: 'string',
                    title: 'Continue synthetic run?',
                    enum: ['continue', 'stop'],
                  },
                },
                required: ['choice'],
              },
            },
            ...(kind === 'human-cancel'
              ? {
                  responseMode: 'cancel-and-session-cancel',
                  cancelTimeoutMs: 5000,
                  expectedResult: { action: 'cancel' },
                }
              : {
                  expectedResult: {
                    action: 'accept',
                    content: { choice: 'continue' },
                  },
                }),
          },
          { type: 'text', text: 'AFTER_QUESTION' },
        ],
      },
    ],
  };
}

function makeNativePressureScenario() {
  const steps: any[] = [
    { type: 'reasoning', text: 'PRIVATE_PRESSURE_THINK_π🙂漢字' },
    { type: 'text', text: 'PRESSURE_ACP_PREFIX' },
    { type: 'barrier', name: 'initialprefixcommitted' },
  ];
  for (let i = 0; i < 2000; i++) {
    const id = `pressure-native-${String(i).padStart(4, '0')}`;
    steps.push({ type: 'tool', id, title: `pressure native ${i}`, kind: 'read', input: { fixture: 'pressure-native', index: i } });
    steps.push({ type: 'tool-update', id, title: `pressure native ${i}`, kind: 'read', status: 'completed', output: nativePressureOutput(i) });
  }
  steps.push({ type: 'barrier', name: 'after-burst' }, { type: 'text', text: 'PRESSURE_ACP_FINAL' });
  return {
    version: 1,
    id: 'native-pressure-2000-required-4k',
    watchdogMs: 600000,
    lifetimeProfile: 'native-pressure-replay',
    turnSelection: 'prompt-matched',
    turns: [{ expectedUserMessage: 'PRESSURE_ACP_RUN', steps }],
  };
}

async function fixture(scenario: any) {
  const directory = await mkdtemp(join(tmpdir(), 'acp-fixture-'));
  const runtime = await launchAcpFixture({
    directory,
    ownershipMode: 'verified-pid',
    scenario: { version: 1, id: 'scripted', watchdogMs: 5000, ...scenario },
  });
  const responses: any[] = [];
  const waiters: any[] = [];
  const lines = createInterface({ input: runtime.child.stdout });
  lines.on('line', (line) => {
    const message = JSON.parse(line);
    responses.push(message);
    for (const waiter of [...waiters])
      if (waiter.match(message)) {
        clearTimeout(waiter.timer);
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(message);
      }
  });
  const send = (id: number, method: string, params: any = {}) => runtime.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  const read = (id: number) => {
    const current = responses.find((x) => x.id === id);
    if (current) return Promise.resolve(current);
    return new Promise<any>((resolve, reject) => {
      const waiter = {
        match: (x: any) => x.id === id,
        resolve,
        timer: setTimeout(() => reject(new Error('PROTOCOL_TIMEOUT')), 2000),
      };
      waiters.push(waiter);
    });
  };
  return {
    ...runtime,
    responses,
    send,
    read,
    async close() {
      await runtime.stop();
      lines.close();
      for (const waiter of waiters) clearTimeout(waiter.timer);
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test('script is explicit and validated; no default success', () => {
  expect(() => validateAcpScenario({ version: 1, id: 'x', turns: [] })).toThrow();
  expect(() =>
    validateAcpScenario({
      version: 1,
      id: 'x',
      watchdogMs: 5000,
      turns: [{ steps: [{ type: 'unknown' }] }],
    }),
  ).toThrow();
});

test('actual stdio supports multiple sessions, two turns, tools and strict prompt oracle', async () => {
  const f = await fixture({
    turns: [
      {
        expectedText: 'one',
        steps: [
          { type: 'reasoning', text: 'thinking' },
          { type: 'tool', id: 't1', input: { path: 'fixture' } },
          { type: 'tool-update', id: 't1', output: { ok: true } },
          { type: 'text', text: 'TURN1' },
        ],
      },
      { expectedText: 'two', steps: [{ type: 'text', text: 'TURN2' }] },
    ],
  });
  try {
    await f.waitForEvent((e: any) => e.type === 'ready');
    f.send(1, 'initialize');
    expect((await f.read(1)).result.protocolVersion).toBe(1);
    f.send(2, 'session/new');
    const sessionId = (await f.read(2)).result.sessionId;
    f.send(3, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: 'one' }] });
    expect((await f.read(3)).result.stopReason).toBe('end_turn');
    f.send(4, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: 'two' }] });
    expect((await f.read(4)).result.stopReason).toBe('end_turn');
    expect(f.responses.filter((x) => x.method === 'session/update').map((x) => x.params.update.sessionUpdate)).toEqual([
      'agent_thought_chunk',
      'tool_call',
      'tool_call_update',
      'agent_message_chunk',
      'agent_message_chunk',
    ]);
    f.send(5, 'session/prompt', { sessionId, prompt: [] });
    expect((await f.read(5)).error.message).toBe('UNSCRIPTED_PROMPT');
    f.send(6, 'session/new');
    expect((await f.read(6)).result.sessionId).not.toBe(sessionId);
    f.send(7, 'session/close', { sessionId });
    expect((await f.read(7)).result).toEqual({});
  } finally {
    await f.close();
  }
});

test('separate control barrier permits actual cancel and bounded stderr', async () => {
  const f = await fixture({
    stderrBytes: 150000,
    turns: [
      {
        steps: [
          { type: 'text', text: 'start' },
          { type: 'barrier', name: 'held' },
          { type: 'text', text: 'must not emit' },
        ],
      },
    ],
  });
  try {
    f.send(1, 'session/new');
    const sessionId = (await f.read(1)).result.sessionId;
    f.send(2, 'session/prompt', { sessionId, prompt: [] });
    await f.waitForEvent((e: any) => e.type === 'barrier');
    f.send(3, 'session/cancel', { sessionId });
    expect((await f.read(2)).result.stopReason).toBe('cancelled');
    expect(f.responses.filter((x) => x.method === 'session/update')).toHaveLength(1);
    expect(f.stderrSnapshot().retainedBytes).toBeLessThanOrEqual(65536);
    expect(f.stderrSnapshot().discardedBytes).toBeGreaterThan(0);
    expect(f.events.some((x: any) => x.type === 'request' && x.method === 'session/cancel')).toBe(true);
  } finally {
    await f.close();
  }
});

test('resistant descendant is owned, ignores TERM and exits through independent watchdog/control', async () => {
  const f = await fixture({ mode: 'descendant', turns: [{ steps: [] }] });
  try {
    await f.waitForEvent((e: any) => e.type === 'ready' && e.role === 'descendant');
    expect(f.owned.size).toBe(2);
    f.child.kill('SIGTERM');
    await f.waitForEvent((e: any) => e.type === 'signal');
    expect(f.child.exitCode).toBeNull();
  } finally {
    await f.close();
  }
});

test('watchdog ends TERM-resistant process without protocol cooperation', async () => {
  const f = await fixture({
    mode: 'ignore-term',
    watchdogMs: 350,
    turns: [{ steps: [] }],
  });
  try {
    await f.waitForEvent((e: any) => e.type === 'ready');
    const exit = await new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WATCHDOG_DID_NOT_EXIT')), 2000);
      f.child.once('exit', (code, signal) => {
        clearTimeout(timer);
        resolve({ code, signal });
      });
    });
    expect(exit.code).toBe(124);
  } finally {
    await f.close();
  }
});

test('independent current-message envelope oracle validates user content strictly', async () => {
  const wrap = (messages: unknown) => `<system>\nfixture\n</system>\n\n<messages>\n${JSON.stringify(messages)}\n</messages>`;
  expect(matchesAcpTurn({ expectedUserMessage: 'hello' }, wrap([{ role: 'user', content: 'hello' }]))).toBe(true);
  expect(matchesAcpTurn({ expectedUserMessage: 'hello' }, wrap([{ role: 'assistant', content: 'hello' }]))).toBe(false);
  expect(matchesAcpTurn({ expectedUserMessage: 'hello' }, wrap([{ role: 'user', content: 'prefix hello' }]))).toBe(false);
  expect(matchesAcpTurn({ expectedUserMessage: 'hello' }, 'hello')).toBe(false);
  const f = await fixture({
    turns: [{ expectedUserMessage: 'hello', steps: [{ type: 'text', text: 'verified' }] }],
  });
  try {
    f.send(1, 'session/new');
    const sessionId = (await f.read(1)).result.sessionId;
    f.send(2, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: wrap([{ role: 'user', content: 'hello' }]) }] });
    expect((await f.read(2)).result.stopReason).toBe('end_turn');
  } finally {
    await f.close();
  }
});

test('explicit prompt-matched mode admits exact global turn order across new processes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'acp-shared-'));
  const endpoint = await createAcpFixtureEndpoint({
    directory,
    ownershipMode: 'verified-pid',
    scenario: {
      version: 1,
      id: 'shared',
      watchdogMs: 5000,
      turnSelection: 'prompt-matched',
      turns: [
        { expectedText: 'one', steps: [{ type: 'text', text: 'FIRST' }] },
        { expectedText: 'two', steps: [{ type: 'text', text: 'SECOND' }] },
      ],
    },
  });
  const children: any[] = [];
  try {
    for (const [index, text] of ['one', 'two'].entries()) {
      const child = spawn(endpoint.command, endpoint.args, {
        env: Object.fromEntries(['HOME', 'TMPDIR', 'PATH', 'NODE_ENV', 'LILKA_DATA_DIR'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
        cwd: directory,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      children.push(child);
      child.stderr.resume();
      const messages: any[] = [];
      const lines = createInterface({ input: child.stdout });
      lines.on('line', (line) => messages.push(JSON.parse(line)));
      const rpc = async (id: number, method: string, params: any = {}) => {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        const until = Date.now() + 2000;
        while (!messages.some((m) => m.id === id) && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
        const value = messages.find((m) => m.id === id);
        if (!value) throw new Error('SHARED_RPC_TIMEOUT');
        return value;
      };
      const sessionId = (await rpc(1, 'session/new')).result.sessionId;
      expect((await rpc(2, 'session/prompt', { sessionId, prompt: [{ type: 'text', text }] })).result.stopReason).toBe('end_turn');
      expect(messages.find((m) => m.method === 'session/update').params.update.content.text).toBe(index ? 'SECOND' : 'FIRST');
      await rpc(3, 'session/close', { sessionId });
      lines.close();
    }
    expect(endpoint.acceptedSequence.map((x: any) => x.turnIndex)).toEqual([0, 1]);
    expect(new Set(endpoint.acceptedSequence.map((x: any) => x.pid)).size).toBe(2);
    endpoint.assertScriptComplete();
  } finally {
    await endpoint.stop();
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await rm(directory, { recursive: true, force: true });
  }
});

test('rejected synthetic prompt diagnostics preserve bounded final envelope and digest', async () => {
  const text = 'synthetic-context'.repeat(1000) + '<messages>\n[{"role":"user","content":"unexpected synthetic turn"}]\n</messages>';
  const diagnostic = inspectRejectedAcpPrompt(text);
  expect(diagnostic.suffix.length).toBe(4096);
  expect(diagnostic.suffixTruncated).toBe(true);
  expect(diagnostic.sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(diagnostic.messagesMarkerCount).toBe(1);
  expect(diagnostic.suffix).toEndWith('</messages>');
  const f = await fixture({ turns: [{ expectedUserMessage: 'expected', steps: [] }] });
  try {
    f.send(1, 'session/new');
    const sessionId = (await f.read(1)).result.sessionId;
    f.send(2, 'session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
    expect((await f.read(2)).error.message).toBe('UNSCRIPTED_PROMPT');
    const event = await f.waitForEvent((e: any) => e.type === 'prompt-rejected');
    expect(event.sha256).toBe(diagnostic.sha256);
    expect(event.suffix).toContain('unexpected synthetic turn');
  } finally {
    await f.close();
  }
});

test('explicit host ownership rejects mismatched or escaped context', () => {
  const launchHref = new URL('../../../../fixtures/acp/launch.mjs', import.meta.url).href;
  const script = `
    import {mkdtemp,mkdir,realpath,rm} from 'node:fs/promises';
    import {tmpdir} from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
    import {randomUUID} from 'node:crypto';
    import {createAcpFixtureEndpoint} from ${JSON.stringify(launchHref)};
    assert.equal(process.env.LILKA_HARNESS_RUN_ID, undefined);
    const root=await realpath(await mkdtemp(path.join(tmpdir(),'acp-host-contract-')));
    const paths={home:path.join(root,'home'),data:path.join(root,'data'),endpoint:path.join(root,'endpoint')};
    await Promise.all(Object.values(paths).map(p=>mkdir(p)));
    const runId=randomUUID(), environment={root,runId,paths,env:{LILKA_HARNESS_RUN_ID:runId,HOME:paths.home,LILKA_DATA_DIR:paths.data}};
    const isolation={runId,enforcement:'contract-fixture',loopback:true,externalDenied:true,outsideWriteDenied:true,envReadDenied:true};
    const options={directory:paths.endpoint,ownershipMode:'external-supervisor',scenario:{version:1,id:'host-contract',watchdogMs:1000,turns:[{steps:[{type:'text',text:'fixture'}]}]}};
    try {
      await assert.rejects(createAcpFixtureEndpoint(options), /ACP_EXTERNAL_OWNERSHIP_REQUIRES_H01/);
      await assert.rejects(createAcpFixtureEndpoint({...options,externalOwnership:{environment,isolation:{...isolation,runId:randomUUID()}}}), /ACP_EXTERNAL_OWNERSHIP_REQUIRES_H01/);
      await assert.rejects(createAcpFixtureEndpoint({...options,directory:path.dirname(root),externalOwnership:{environment,isolation}}), /ACP_EXTERNAL_OWNERSHIP_REQUIRES_H01/);
      await assert.rejects(createAcpFixtureEndpoint({...options,externalOwnership:{environment,isolation:{...isolation,outsideWriteDenied:false}}}), /ACP_EXTERNAL_OWNERSHIP_REQUIRES_H01/);
      const endpoint=await createAcpFixtureEndpoint({...options,externalOwnership:{environment,isolation}}); await endpoint.stop();
      assert.equal(process.env.LILKA_HARNESS_RUN_ID,undefined);
      console.log('explicit-host-ownership-contract-passed');
    } finally {await rm(root,{recursive:true,force:true});}
  `;
  const env = { ...process.env };
  delete env.LILKA_HARNESS_RUN_ID;
  const output = execFileSync(process.env.LILKA_HARNESS_NODE_PATH ?? 'node', ['--input-type=module', '-e', script], { env, encoding: 'utf8', timeout: 10000 });
  expect(output).toContain('explicit-host-ownership-contract-passed');
});

test('lifecycle errors and authentication replies follow the explicit wire script', async () => {
  const f = await fixture({
    auth: { methodId: 'fixture_login' },
    lifecycle: [
      { method: 'initialize', error: { code: -32603, message: 'initialize internal error fixture' } },
      { method: 'initialize' },
      { method: 'authenticate', error: { code: -32001, message: 'authentication denied fixture' } },
    ],
    turns: [{ steps: [] }],
  });
  try {
    f.send(1, 'initialize');
    expect((await f.read(1)).error.code).toBe(-32603);
    f.send(2, 'initialize');
    expect((await f.read(2)).result.authMethods[0].id).toBe('fixture_login');
    f.send(3, 'authenticate', { methodId: 'fixture_login' });
    expect((await f.read(3)).error.code).toBe(-32001);
    f.assertLifecycleComplete();
    expect(f.events.filter((e: any) => e.type === 'request' && e.method === 'session/prompt')).toHaveLength(0);
  } finally {
    await f.close();
  }
});

test('real stdio human request is cancelled without emitting the forbidden suffix', async () => {
  const f = await fixture({
    turns: [
      {
        expectedText: 'human',
        steps: [
          {
            type: 'human-question',
            id: 'question',
            params: {
              mode: 'form',
              message: 'Synthetic choice',
              requestedSchema: { type: 'object', properties: { choice: { type: 'string', enum: ['continue'] } } },
            },
            expectedResult: { action: 'accept', content: { choice: 'continue' } },
          },
          { type: 'text', text: 'FORBIDDEN_AFTER_CANCEL' },
        ],
      },
    ],
  });
  try {
    f.send(1, 'session/new');
    const sessionId = (await f.read(1)).result.sessionId;
    f.send(2, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: 'human' }] });
    await f.waitForEvent((e: any) => e.type === 'human-request');
    f.send(3, 'session/cancel', { sessionId });
    expect((await f.read(2)).result.stopReason).toBe('cancelled');
    expect(f.responses.some((x) => x.params?.update?.content?.text === 'FORBIDDEN_AFTER_CANCEL')).toBe(false);
    expect((await f.waitForEvent((e: any) => e.type === 'human-response')).cancelled).toBe(true);
  } finally {
    await f.close();
  }
});

test('native 2000 Unicode tool/result pairs are protocol events with no Lilka effects', async () => {
  const f = await fixture(makeNativePressureScenario());
  try {
    f.send(1, 'session/new');
    const sessionId = (await f.read(1)).result.sessionId;
    f.send(2, 'session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: '<messages>\n[{"role":"user","content":"PRESSURE_ACP_RUN"}]\n</messages>' }],
    });
    await f.waitForEvent((e: any) => e.type === 'barrier' && e.name === 'initialprefixcommitted');
    f.control('release', { name: 'initialprefixcommitted' });
    await f.waitForEvent((e: any) => e.type === 'barrier' && e.name === 'after-burst', 10000);
    f.control('release', { name: 'after-burst' });
    expect((await f.read(2)).result.stopReason).toBe('end_turn');
    const updates = f.responses.filter((x) => x.method === 'session/update').map((x) => x.params.update);
    const calls = updates.filter((x) => x.sessionUpdate === 'tool_call'),
      results = updates.filter((x) => x.sessionUpdate === 'tool_call_update');
    expect(calls).toHaveLength(2000);
    expect(results).toHaveLength(2000);
    expect(new Set(calls.map((x) => x.toolCallId)).size).toBe(2000);
    expect(updates.filter((x) => x.sessionUpdate === 'agent_thought_chunk')).toHaveLength(1);
    expect(f.events.some((e: any) => e.type === 'effect-script-started')).toBe(false);
    f.assertScriptComplete();
  } finally {
    await f.close();
  }
}, 20000);

const mcpWireServer = {
  type: 'stdio',
  name: 'lilka-workspace',
  command: process.execPath,
  args: [fileURLToPath(new URL('../../../../fixtures/acp/mcp-wire-entry.mjs', import.meta.url))],
  env: [{ name: 'LILKA_WORKSPACE_URL', value: 'http://127.0.0.1:1' }],
};

test('ACP turn invokes the exact session-provided real MCP stdio tool, never synthetic tool metadata', async () => {
  const f = await fixture({
    turns: [
      {
        expectedText: 'mcp prompt',
        steps: [
          {
            type: 'mcp-call',
            serverName: 'lilka-workspace',
            name: 'fixture-call',
            args: { id: 'owned-id' },
            expectedJson: { success: true, id: 'owned-id', calls: 1 },
          },
          { type: 'text', text: 'MCP_CONFIRMED' },
        ],
      },
    ],
  });
  try {
    f.send(1, 'session/new', { mcpServers: [mcpWireServer] });
    const sessionId = (await f.read(1)).result.sessionId;
    f.send(2, 'session/prompt', { sessionId, prompt: [{ type: 'text', text: 'mcp prompt' }] });
    expect((await f.read(2)).result.stopReason).toBe('end_turn');
    await f.waitForEvent((event: any) => event.type === 'mcp-call-closed');
    expect(f.events.some((event: any) => event.type === 'mcp-call-result' && event.matched === true)).toBe(true);
    expect(f.events.some((event: any) => event.type === 'mcp-call-closed')).toBe(true);
  } finally {
    await f.close();
  }
});

test('readiness is exact opt-in, disposable lane separate from strict business turn sequence', async () => {
  const f = await fixture({
    readinessProbe: { maxPrompts: 1 },
    turnSelection: 'prompt-matched',
    turns: [{ expectedUserMessage: 'BUSINESS_ONLY', steps: [{ type: 'text', text: 'BUSINESS_DONE' }] }],
  });
  const prompt = (text: string) => ({
    sessionId: 'scripted-1',
    prompt: [{ type: 'text', text: `<messages>\n${JSON.stringify([{ role: 'user', content: text }])}\n</messages>` }],
  });
  try {
    f.send(1, 'initialize', { protocolVersion: 1 });
    expect((await f.read(1)).result.protocolVersion).toBe(1);
    f.send(2, 'session/new', { cwd: process.env.TMPDIR ?? '/tmp', mcpServers: [] });
    await f.read(2);
    f.send(3, 'session/prompt', prompt(ACP_READINESS_PROMPT));
    expect((await f.read(3)).result.stopReason).toBe('end_turn');
    expect(f.probeSequence).toHaveLength(1);
    expect(f.acceptedSequence).toHaveLength(0);
    await f.waitForEvent((e: any) => e.type === 'readiness-probe-complete');
    expect(f.events.filter((e: any) => e.type === 'readiness-probe-complete')).toHaveLength(1);
    f.send(4, 'session/prompt', prompt('BUSINESS_ONLY'));
    expect((await f.read(4)).result.stopReason).toBe('end_turn');
    f.assertScriptComplete();
    expect(f.acceptedSequence).toHaveLength(1);
    expect(f.acceptedSequence[0].turnIndex).toBe(0);
    f.send(5, 'session/prompt', prompt(ACP_READINESS_PROMPT));
    expect((await f.read(5)).error.message).toBe('READINESS_PROBE_NOT_ADMITTED');
    expect(f.probeSequence).toHaveLength(1);
    expect(f.oracleErrors.some((e: any) => e.type === 'READINESS_PROBE_CAPACITY_OR_DUPLICATE')).toBe(true);
  } finally {
    await f.close();
  }
});

test('no probe opt-in or modified exact readiness prompt receives no implicit successful reply', async () => {
  for (const optIn of [false, true]) {
    const f = await fixture({
      ...(optIn ? { readinessProbe: { maxPrompts: 1 } } : {}),
      turnSelection: 'prompt-matched',
      turns: [{ expectedUserMessage: 'BUSINESS_ONLY', steps: [] }],
    });
    try {
      f.send(1, 'initialize', { protocolVersion: 1 });
      await f.read(1);
      f.send(2, 'session/new', { cwd: process.env.TMPDIR ?? '/tmp', mcpServers: [] });
      await f.read(2);
      const text = ACP_READINESS_PROMPT + (optIn ? ' extra' : '');
      f.send(3, 'session/prompt', {
        sessionId: 'scripted-1',
        prompt: [{ type: 'text', text: `<messages>\n${JSON.stringify([{ role: 'user', content: text }])}\n</messages>` }],
      });
      expect((await f.read(3)).error.message).toBe('UNSCRIPTED_PROMPT');
      expect(f.probeSequence).toHaveLength(0);
      expect(f.acceptedSequence).toHaveLength(0);
    } finally {
      await f.close();
    }
  }
});

for (const order of ['wire-first', 'session-cancel-first'] as const)
  test(`strict human cancellation requires exact wire result and real session/cancel in either order: ${order}`, async () => {
    const f = await fixture(makeHumanScenario('human-cancel'));
    try {
      f.send(1, 'initialize');
      await f.read(1);
      f.send(2, 'session/new');
      const sessionId = (await f.read(2)).result.sessionId;
      f.send(3, 'session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: `<messages>\n${JSON.stringify([{ role: 'user', content: 'LOCAL_HUMAN' }])}\n</messages>` }],
      });
      const question = await f.waitForEvent((e: any) => e.type === 'human-request');
      const wire = () => f.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: question.rpcId, result: { action: 'cancel' } }) + '\n');
      if (order === 'wire-first') {
        wire();
        await f.waitForEvent((e: any) => e.type === 'human-cancel-wire-matched');
        expect(f.events.some((e: any) => e.type === 'turn-complete')).toBe(false);
        f.send(4, 'session/cancel', { sessionId });
      } else {
        f.send(4, 'session/cancel', { sessionId });
        await f.waitForEvent((e: any) => e.type === 'human-session-cancel-observed');
        expect(f.events.some((e: any) => e.type === 'human-response')).toBe(false);
        wire();
      }
      expect((await f.read(3)).result.stopReason).toBe('cancelled');
      const response = await f.waitForEvent((e: any) => e.type === 'human-response');
      expect(response).toMatchObject({ cancelled: true, matched: true, wireCancellationRequired: true });
      await f.waitForEvent((e: any) => e.type === 'turn-complete' && e.cancelled === true);
      expect(f.responses.some((e: any) => e.params?.update?.content?.text === 'AFTER_QUESTION')).toBe(false);
      f.assertScriptComplete();
      f.assertLifecycleComplete();
    } finally {
      await f.close();
    }
  });

for (const mode of ['wrong-answer', 'missing-session-cancel', 'missing-wire', 'normal-profile-cancel-wire'] as const)
  test(`strict human cancellation rejects incomplete or wrong proof: ${mode}`, async () => {
    const scenario = makeHumanScenario(mode === 'normal-profile-cancel-wire' ? 'human' : 'human-cancel');
    if (mode !== 'normal-profile-cancel-wire') (scenario.turns[0].steps.find((s: any) => s.type === 'human-question') as any).cancelTimeoutMs = 100;
    const f = await fixture(scenario);
    try {
      f.send(1, 'initialize');
      await f.read(1);
      f.send(2, 'session/new');
      const sessionId = (await f.read(2)).result.sessionId;
      f.send(3, 'session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: `<messages>\n${JSON.stringify([{ role: 'user', content: 'LOCAL_HUMAN' }])}\n</messages>` }],
      });
      const question = await f.waitForEvent((e: any) => e.type === 'human-request');
      if (mode === 'missing-wire') f.send(4, 'session/cancel', { sessionId });
      else
        f.child.stdin.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: question.rpcId,
            result: mode === 'wrong-answer' ? { action: 'accept', content: { choice: 'continue' } } : { action: 'cancel' },
          }) + '\n',
        );
      const expectedError =
        mode === 'wrong-answer'
          ? 'HUMAN_CANCEL_RESPONSE_MISMATCH'
          : mode === 'missing-session-cancel'
            ? 'HUMAN_CANCEL_SESSION_DEADLINE'
            : mode === 'missing-wire'
              ? 'HUMAN_CANCEL_WIRE_DEADLINE'
              : 'HUMAN_RESPONSE_MISMATCH';
      expect((await f.read(3)).error.message).toBe(expectedError);
      expect(f.events.some((e: any) => e.type === 'turn-complete')).toBe(false);
      expect(f.responses.some((e: any) => e.params?.update?.content?.text === 'AFTER_QUESTION')).toBe(false);
    } finally {
      await f.close();
    }
  });

test('actual MCP stdio discovery/call result is validated and child transport closes', async () => {
  const events: any[] = [];
  await executeSessionMcp({
    servers: [mcpWireServer],
    step: { serverName: 'lilka-workspace', name: 'fixture-call', args: { id: 'owned-id' }, expectedJson: { success: true, id: 'owned-id', calls: 1 } },
    notify: (event: any) => events.push(event),
  });
  expect(events.map((event) => event.type)).toEqual(['mcp-call-result', 'mcp-call-closed']);
  expect(events[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(events[0].matched).toBe(true);
});

test('MCP fixture rejects missing server, egress, forged result and unbounded arguments', () => {
  expect(() => selectSessionMcp([], 'lilka-workspace')).toThrow('SERVER_REQUIRED');
  expect(() => selectSessionMcp([{ ...mcpWireServer, env: [{ name: 'LILKA_WORKSPACE_URL', value: 'https://example.com' }] }], 'lilka-workspace')).toThrow(
    'LOOPBACK',
  );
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

test('MCP script has no default-success expectation and validates native schema enum over stdio', async () => {
  const base = { type: 'mcp-call', serverName: 'lilka-workspace', name: 'fixture-call', args: { id: 'owned-id' } };
  for (const expectation of [{}, { expectedJson: {} }, { expectedJson: { success: true }, expectedError: { code: -32000, message: 'denied' } }])
    expect(() =>
      validateAcpScenario({ version: 1, id: 'no-default', watchdogMs: 5000, turns: [{ expectedUserMessage: 'p', steps: [{ ...base, ...expectation }] }] }),
    ).toThrow('EXACT_EXPECTATION_REQUIRED');

  const events: any[] = [];
  await executeSessionMcp({
    servers: [mcpWireServer],
    step: {
      serverName: 'lilka-workspace',
      name: 'fixture-call',
      args: { id: 'expected-error' },
      expectedError: { code: -32000, message: 'ACP_DELEGATION_TARGET_INVALID' },
    },
    notify: (event: any) => events.push(event),
  });
  expect(events[0]).toMatchObject({ type: 'mcp-call-error', code: -32000, matched: true });

  const good = { invocationId: 'fixture-invocation', leaderTargetAgentId: 'leader-id', tasks: [{ targetAgentId: 'worker-id', prompt: 'work' }] },
    bad = { ...good, tasks: [{ targetAgentId: 'acp-only', prompt: 'forbidden' }] };
  const schemaAssertion = { includedTargetIds: ['leader-id', 'worker-id'], excludedTargetIds: ['acp-only'], validArguments: good };
  for (const valid of [true, false]) {
    const schemaEvents: any[] = [];
    await executeSessionMcp({
      servers: [mcpWireServer],
      step: {
        serverName: 'lilka-workspace',
        name: 'spawn_subagent_team',
        args: valid ? good : bad,
        schemaAssertion: { ...schemaAssertion, expectedValid: valid },
        ...(valid ? { expectedJson: { success: true, calls: 1 } } : { expectedError: { code: -32000, message: 'Invalid tool arguments' } }),
      },
      notify: (event: any) => schemaEvents.push(event),
    });
    expect(schemaEvents[0]).toMatchObject({
      type: 'mcp-schema-validated',
      positiveControlValid: true,
      argsValid: valid,
      includedTargets: 2,
      excludedTargets: 1,
    });
    expect(schemaEvents.map((event) => event.type)).toEqual(['mcp-schema-validated', valid ? 'mcp-call-result' : 'mcp-call-error', 'mcp-call-closed']);
  }
  const toolSchema = { inputSchema: acpNativeDelegationSchemas(['leader-id', 'worker-id']).team };
  const step = { name: 'spawn_subagent_team', args: bad, schemaAssertion: { ...schemaAssertion, expectedValid: false } };
  expect(() => assertMcpSchema({ inputSchema: acpNativeDelegationSchemas(['leader-id', 'worker-id', 'acp-only']).team }, step)).toThrow(
    'EXCLUDED_TARGET_EXPOSED',
  );
  expect(() => assertMcpSchema(toolSchema, { ...step, args: { ...bad, tasks: [{ targetAgentId: 'acp-only' }] } })).toThrow('NEGATIVE_NOT_TARGET_ENUM');
  expect(() => assertMcpSchema(toolSchema, { ...step, schemaAssertion: { ...step.schemaAssertion, validArguments: bad } })).toThrow('POSITIVE_CONTROL_INVALID');
});
