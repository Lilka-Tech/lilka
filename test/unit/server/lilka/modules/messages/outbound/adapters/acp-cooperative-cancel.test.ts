import { afterEach, describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { AcpStdoutCapacityError, acpRawReaderBudget } from '@/server/lilka/messages/domain/services/acp-bounded-reader';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { desktopExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpCooperativeCancel } from '@/server/lilka/messages/outbound/adapters/acp-cooperative-cancel';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpPromptCursor } from '@/server/lilka/messages/outbound/adapters/acp-prompt-cursor';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { desktopStreamBudget, runRetentionBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { findLocalResourceError } from '@/server/shared/helpers/local-resource-error';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

type AdapterArgs = ConstructorParameters<typeof AcpStreamAdapter>;
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
const makeTempDir = (prefix: string) => {
  const path = mkdtempSync(join(tmpdir(), prefix));
  directories.push(path);
  return path;
};
const createFileValidator = () => new FileValidationService(createPinoLoggerMock() as AdapterArgs[7]);
const createWorkspaceDispatcher = () =>
  ({
    getSchema: () => null,
    execute: async () => ({}),
    listAll: () => [],
    has: () => false,
  }) as AdapterArgs[2];
const createToolRegistry = () =>
  ({
    get: () => undefined,
    getAll: () => ({}),
    register: () => undefined,
    unregister: () => undefined,
    values: () => [],
  }) as AdapterArgs[3];
const createAgent = (overrides: Record<string, unknown>) =>
  ({
    id: 'agent-cancel',
    type: AgentType.ACP,
    name: 'Cancel fixture',
    description: '',
    systemPrompt: null,
    acpEnv: null,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    injectSkillMarkdown: true,
    toolCallPermissions: [],
    ...overrides,
  }) as Parameters<AcpStreamAdapter['generateStream']>[0]['agent'];

describe('ACP cooperative active prompt cancellation', () => {
  test('classifies raw stdout frame capacity as fatal local resource pressure', () => {
    expect(findLocalResourceError(new AcpStdoutCapacityError('large frame'))).toBeDefined();
  });
  test('classifies aggregate setup failures without bypassing local resource pressure', () => {
    expect(
      findLocalResourceError(
        new AggregateError([new Error('cleanup failure'), new AcpStdoutCapacityError('large frame')], 'ACP setup and process cleanup failed'),
      ),
    ).toBeDefined();
  });
  test('uses the existing pending read and observes actual cancelled response before owned exit', async () => {
    const child = spawn(
      process.execPath,
      [
        '--no-env-file',
        '-e',
        `const r=require('node:readline').createInterface({input:process.stdin});r.on('line',s=>{const p=JSON.parse(s);if(p.method==='session/cancel')console.log(JSON.stringify({jsonrpc:'2.0',id:7,result:{stopReason:'cancelled'}}))});`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const rl = createInterface({ input: child.stdout! });
    const cursor = new AcpPromptCursor(rl[Symbol.asyncIterator]());
    const controller = new AbortController();
    let exited = false;
    const protocol = new AcpCooperativeCancel({
      process: {
        child,
        stdin: child.stdin!,
        stdout: child.stdout!,
        stderr: child.stderr!,
        kill: () => {
          child.kill();
        },
        terminate: async () => {
          const done = new Promise<void>((resolve) => child.once('close', () => resolve()));
          child.kill();
          await done;
          exited = true;
        },
      },
      readline: rl,
      cursor,
      sessionId: 'fixture',
      requestId: 7,
      signal: controller.signal,
    });
    const next = cursor.next(controller.signal);
    void next.catch(() => {});
    controller.abort();
    await expect(next).rejects.toBeDefined();
    await protocol.settle();
    expect(protocol.snapshot()).toMatchObject({
      sent: true,
      cooperative: true,
      ownedExit: true,
      pendingWrites: 0,
      pendingHumans: 0,
    });
    expect(exited).toBe(true);
    expect(cursor.snapshot().pending).toBe(false);
  });
  test('fences a timed out reader before terminating a provider that ignores cancel', async () => {
    const child = spawn(process.execPath, ['--no-env-file', '-e', `process.stdin.resume();setInterval(()=>{},1000)`], { stdio: ['pipe', 'pipe', 'pipe'] });
    const rl = createInterface({ input: child.stdout! });
    const cursor = new AcpPromptCursor(rl[Symbol.asyncIterator]());
    const protocol = new AcpCooperativeCancel({
      process: {
        child,
        stdin: child.stdin!,
        stdout: child.stdout!,
        stderr: child.stderr!,
        kill: () => {
          child.kill();
        },
        terminate: async () => {
          expect(cursor.snapshot().stopped).toBe(true);
          const done = new Promise<void>((resolve) => child.once('close', () => resolve()));
          child.kill();
          await done;
        },
      },
      readline: rl,
      cursor,
      sessionId: 'fixture',
      requestId: 7,
      graceMs: 20,
    });
    await protocol.cancel();
    await protocol.settle();
    expect(protocol.snapshot()).toMatchObject({
      sent: true,
      cooperative: false,
      ownedExit: true,
      pendingWrites: 0,
    });
    expect(cursor.snapshot()).toEqual({ pending: false, stopped: true });
  });
  for (const mode of ['abort', 'return'] as const)
    test(`cooperatively cancels a suspended human prompt with real wire and same prompt acknowledgement (${mode})`, async () => {
      const directory = makeTempDir('lilka-acp-cooperative-');
      const script = join(directory, 'agent.mjs');
      const record = join(directory, 'wire.json');
      writeFileSync(
        script,
        `import {createInterface} from 'node:readline';import {writeFileSync} from 'node:fs';
const messages=[];let prompt,cancel=false,human=false;const send=p=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...p})+'\\n');
const save=()=>writeFileSync(process.argv[2],JSON.stringify(messages));
createInterface({input:process.stdin}).on('line',line=>{const p=JSON.parse(line);messages.push(p);save();
if(p.method==='initialize')send({id:p.id,result:{protocolVersion:1,agentCapabilities:{}}});
if(p.method==='session/new')send({id:p.id,result:{sessionId:'human-cancel'}});
if(p.method==='session/prompt'){prompt=p.id;send({id:'human-1',method:'elicitation/create',params:{mode:'form',message:'Confirm?',requestedSchema:{type:'object',properties:{answer:{type:'string',enum:['yes','no']}},required:['answer']}}});}
if(p.id==='human-1'){if(JSON.stringify(p.result)!==JSON.stringify({action:'cancel'}))process.exit(41);human=true;}
if(p.method==='session/cancel')cancel=true;
if(cancel&&human){messages.push({proof:'both-before-ack'});save();send({id:prompt,result:{stopReason:'cancelled'}});cancel=false;}
});`,
      );
      const logger = createPinoLoggerMock() as AdapterArgs[7];
      const adapter = new AcpStreamAdapter(
        new AcpProcessManager(logger),
        createFileValidator(),
        createWorkspaceDispatcher(),
        createToolRegistry(),
        { assertExecutableAllowed: () => undefined } as AdapterArgs[4],
        new AcpUserPromptCoordinator(),
        new StreamIdlePauseTracker(),
        logger,
      );
      const agent = createAgent({
        acpCommand: process.execPath,
        acpArgs: JSON.stringify([script, record]),
      });
      const controller = new AbortController();
      const turn = adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'cancel human',
        generationRunId: 'bfcf7f70-e7f6-4a39-bd9b-873c49c8b782',
        abortSignal: controller.signal,
      });
      let item = await turn.next();
      while (!item.done && item.value.type !== 'acp-user-prompt') item = await turn.next();
      expect(item.done).toBe(false);
      let rejected = false;
      if (mode === 'abort') {
        controller.abort();
        try {
          while (!(await turn.next()).done) {}
        } catch {
          rejected = true;
        }
      } else {
        expect((await turn.return(undefined as never)).done).toBe(true);
        expect(controller.signal.aborted).toBe(false);
      }
      expect(rejected).toBe(mode === 'abort');
      const wire: Array<{
        method?: string;
        id?: string;
        result?: unknown;
        proof?: string;
      }> = JSON.parse(readFileSync(record, 'utf8'));
      expect(wire.filter((p) => p.method === 'session/prompt')).toHaveLength(1);
      expect(wire.filter((p) => p.method === 'session/cancel')).toHaveLength(1);
      expect(wire.some((p) => p.proof === 'both-before-ack')).toBe(true);
      expect(wire.find((p) => p.id === 'human-1').result).toEqual({
        action: 'cancel',
      });
    });

  test('retains four real inference leases until cancelled owned process cleanup actually settles', async () => {
    const directory = makeTempDir('lilka-acp-admission-cancel-');
    const script = join(directory, 'agent.mjs');
    writeFileSync(
      script,
      `import {createInterface} from 'node:readline';let prompt;const send=p=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...p})+'\\n');createInterface({input:process.stdin}).on('line',line=>{const p=JSON.parse(line);if(p.method==='initialize')send({id:p.id,result:{protocolVersion:1,agentCapabilities:{}}});if(p.method==='session/new')send({id:p.id,result:{sessionId:'held'}});if(p.method==='session/prompt'){prompt=p.id;send({method:'session/update',params:{sessionId:'held',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'PREFIX'}}}});}if(p.method==='session/cancel')send({id:prompt,result:{stopReason:'cancelled'}});});`,
    );
    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    let terminationEntered!: () => void;
    const entered = new Promise<void>((done) => {
      terminationEntered = done;
    });
    const logger = createPinoLoggerMock() as AdapterArgs[7];
    class HeldManager extends AcpProcessManager {
      private count = 0;
      override spawn(...args: Parameters<AcpProcessManager['spawn']>) {
        const owned = super.spawn(...args);
        const first = this.count++ === 0;
        const terminate = owned.terminate!.bind(owned);
        if (first)
          owned.terminate = async () => {
            terminationEntered();
            await gate;
            await terminate();
          };
        return owned;
      }
    }
    const adapter = new AcpStreamAdapter(
      new HeldManager(logger),
      createFileValidator(),
      createWorkspaceDispatcher(),
      createToolRegistry(),
      { assertExecutableAllowed: () => undefined } as AdapterArgs[4],
      new AcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      logger,
    );
    const agent = createAgent({
      acpCommand: process.execPath,
      acpArgs: JSON.stringify([script]),
    });
    const signals = Array.from({ length: 5 }, () => new AbortController());
    const turns = signals.map((controller) =>
      adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'held',
        abortSignal: controller.signal,
      }),
    );
    try {
      for (let n = 0; n < 4; n++)
        expect((await turns[n].next()).value).toMatchObject({
          type: 'text-delta',
          text: 'PREFIX',
        });
      let fifthDispatched = false;
      const fifth = turns[4].next().then((value) => {
        fifthDispatched = true;
        return value;
      });
      void fifth.catch(() => {});
      signals[0].abort();
      const first = turns[0].next();
      void first.catch(() => {});
      await entered;
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(fifthDispatched).toBe(false);
      release();
      await expect(first).rejects.toBeDefined();
      expect((await fifth).value).toMatchObject({
        type: 'text-delta',
        text: 'PREFIX',
      });
    } finally {
      release();
      for (const signal of signals) signal.abort();
      await Promise.allSettled(turns.map((turn) => turn.return(undefined as never)));
    }
  });
  test('retries only owned cleanup after a transient termination failure without repeating cancellation', async () => {
    const before = runRetentionBudget.snapshot().usedBytes;
    const child = spawn(
      process.execPath,
      [
        '--no-env-file',
        '-e',
        `const r=require('node:readline').createInterface({input:process.stdin});r.on('line',s=>{const p=JSON.parse(s);if(p.method==='session/cancel'){process.stderr.write('CANCEL\\n');console.log(JSON.stringify({id:7,result:{stopReason:'cancelled'}}));}});`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let notifications = '';
    child.stderr!.on('data', (chunk) => {
      notifications += chunk.toString();
    });
    const rl = createInterface({ input: child.stdout! });
    const cursor = new AcpPromptCursor(rl[Symbol.asyncIterator]());
    let attempts = 0;
    const exited = new Promise<void>((resolve) => child.once('close', () => resolve()));
    const protocol = new AcpCooperativeCancel({
      process: {
        child,
        stdin: child.stdin!,
        stdout: child.stdout!,
        stderr: child.stderr!,
        kill: () => {
          child.kill();
        },
        terminate: async () => {
          if (++attempts === 1) throw new Error('OWNED_TERMINATION_TRANSIENT');
          await exited;
        },
      },
      readline: rl,
      cursor,
      sessionId: 'fixture',
      requestId: 7,
    });
    try {
      await expect(protocol.cancel()).rejects.toThrow('OWNED_TERMINATION_TRANSIENT');
      expect(runRetentionBudget.snapshot().usedBytes).toBeGreaterThan(before);
      child.kill();
      await exited;
      await protocol.settle();
      expect(attempts).toBe(2);
      expect(notifications).toBe('CANCEL\n');
      expect(protocol.snapshot()).toMatchObject({
        ownedExit: true,
        pendingWrites: 0,
      });
      expect(runRetentionBudget.snapshot().usedBytes).toBe(before);
    } finally {
      child.kill();
      await exited;
    }
  });
  test('early consumer return cancels an active real prompt without requiring an aborted signal', async () => {
    const directory = makeTempDir('lilka-acp-early-return-');
    const script = join(directory, 'agent.mjs');
    const record = join(directory, 'wire.json');
    writeFileSync(
      script,
      `import {createInterface} from 'node:readline';import {writeFileSync} from 'node:fs';let prompt;const methods=[];const send=p=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...p})+'\\n');const text=text=>send({method:'session/update',params:{sessionId:'early',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});createInterface({input:process.stdin}).on('line',line=>{const p=JSON.parse(line);if(p.method)methods.push(p.method);writeFileSync(process.argv[2],JSON.stringify(methods));if(p.method==='initialize')send({id:p.id,result:{protocolVersion:1,agentCapabilities:{}}});if(p.method==='session/new')send({id:p.id,result:{sessionId:'early'}});if(p.method==='session/prompt'){prompt=p.id;text('PREFIX');}if(p.method==='session/cancel'){text('FORBIDDEN_TAIL');send({id:prompt,result:{stopReason:'cancelled'}});}});`,
    );
    const logger = createPinoLoggerMock() as AdapterArgs[7];
    const adapter = new AcpStreamAdapter(
      new AcpProcessManager(logger),
      createFileValidator(),
      createWorkspaceDispatcher(),
      createToolRegistry(),
      { assertExecutableAllowed: () => undefined } as AdapterArgs[4],
      new AcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      logger,
    );
    const controller = new AbortController();
    const baseline = desktopExecutionAdmission.snapshot().running;
    const turn = adapter.generateStream({
      agent: createAgent({
        acpCommand: process.execPath,
        acpArgs: JSON.stringify([script, record]),
      }),
      history: [],
      userPrompt: 'early return',
      abortSignal: controller.signal,
    });
    expect((await turn.next()).value).toMatchObject({
      type: 'text-delta',
      text: 'PREFIX',
    });
    expect((await turn.return(undefined as never)).done).toBe(true);
    expect(controller.signal.aborted).toBe(false);
    const methods: string[] = JSON.parse(readFileSync(record, 'utf8'));
    expect(methods.filter((method) => method === 'session/cancel')).toHaveLength(1);
    expect(methods.filter((method) => method === 'session/prompt')).toHaveLength(1);
    expect(acpRawReaderBudget.snapshot().usedBytes).toBe(0);
    expect(desktopExecutionAdmission.snapshot().running).toBe(baseline);
  });
  test('reserves cancel ownership before dispatch and never cancels an unsent prompt on budget failure', async () => {
    const directory = makeTempDir('lilka-acp-predispatch-');
    const script = join(directory, 'agent.mjs');
    const record = join(directory, 'wire.json');
    writeFileSync(
      script,
      `import {createInterface} from 'node:readline';import {writeFileSync} from 'node:fs';const methods=[];const send=p=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...p})+'\\n');createInterface({input:process.stdin}).on('line',line=>{const p=JSON.parse(line);methods.push(p.method);writeFileSync(process.argv[2],JSON.stringify(methods));if(p.method==='initialize')send({id:p.id,result:{protocolVersion:1,agentCapabilities:{}}});if(p.method==='session/new')send({id:p.id,result:{sessionId:'preflight'}});});`,
    );
    const logger = createPinoLoggerMock() as AdapterArgs[7];
    const adapter = new AcpStreamAdapter(
      new AcpProcessManager(logger),
      createFileValidator(),
      createWorkspaceDispatcher(),
      createToolRegistry(),
      { assertExecutableAllowed: () => undefined } as AdapterArgs[4],
      new AcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      logger,
    );
    const agent = createAgent({
      acpCommand: process.execPath,
      acpArgs: JSON.stringify([script, record]),
    });
    const connection = await adapter.openConnection({ agent });
    const usage = desktopStreamBudget.snapshot();
    const release = desktopStreamBudget.reserve(usage.maxBytes - usage.usedBytes - 512);
    try {
      const turn = adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'must not dispatch',
        connection,
      });
      await expect(turn.next()).rejects.toThrow('budget');
    } finally {
      release();
      await adapter.closeConnection(connection);
    }
    const methods: string[] = JSON.parse(readFileSync(record, 'utf8'));
    expect(methods).not.toContain('session/prompt');
    expect(methods).not.toContain('session/cancel');
  });
  test('retains writer credit after real exit until a held write callback actually settles', async () => {
    const before = runRetentionBudget.snapshot().usedBytes;
    const callbacks: Array<(error?: Error | null) => void> = [];
    const child = spawn(
      process.execPath,
      [
        '--no-env-file',
        '-e',
        `const r=require('node:readline').createInterface({input:process.stdin});r.on('line',s=>{const p=JSON.parse(s);if(p.method==='session/cancel')console.log(JSON.stringify({id:7,result:{stopReason:'cancelled'}}));});`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const stdin = new Writable({
      write(chunk, encoding, callback) {
        callbacks.push(callback);
        child.stdin!.write(chunk, encoding);
      },
    });
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
    const rl = createInterface({ input: child.stdout! });
    const cursor = new AcpPromptCursor(rl[Symbol.asyncIterator]());
    const protocol = new AcpCooperativeCancel({
      process: {
        child,
        stdin,
        stdout: child.stdout!,
        stderr: child.stderr!,
        kill: () => {
          child.kill();
        },
        terminate: async () => {
          child.kill();
          await closed;
        },
      },
      readline: rl,
      cursor,
      sessionId: 'fixture',
      requestId: 7,
      graceMs: 20,
    });
    let settled = false;
    const cancellation = protocol.cancel().then(() => {
      settled = true;
    });
    void cancellation.catch(() => {});
    try {
      await closed;
      expect(settled).toBe(false);
      expect(runRetentionBudget.snapshot().usedBytes).toBeGreaterThan(before);
      expect(callbacks).toHaveLength(1);
      callbacks[0]();
      await cancellation;
      await protocol.settle();
      expect(runRetentionBudget.snapshot().usedBytes).toBe(before);
    } finally {
      for (const callback of callbacks.splice(1)) callback();
      stdin.destroy();
      child.kill();
      await closed;
    }
  });
  test('human consumer return arms escalation before a held human write callback and retains admission through actual exit', async () => {
    const directory = makeTempDir('lilka-acp-human-held-');
    const script = join(directory, 'agent.mjs');
    writeFileSync(
      script,
      `import {createInterface} from 'node:readline';const send=p=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...p})+'\\n');createInterface({input:process.stdin}).on('line',line=>{const p=JSON.parse(line);if(p.method==='initialize')send({id:p.id,result:{protocolVersion:1,agentCapabilities:{}}});if(p.method==='session/new')send({id:p.id,result:{sessionId:'heldhuman'}});if(p.method==='session/prompt')send({id:'held-human',method:'elicitation/create',params:{mode:'form',message:'Confirm?',requestedSchema:{type:'object',properties:{answer:{type:'string',enum:['yes','no']}},required:['answer']}}});});`,
    );
    const logger = createPinoLoggerMock() as AdapterArgs[7];
    const baseline = desktopExecutionAdmission.snapshot().running;
    let held = false,
      exitBeforeCallback = false;
    class HeldHumanManager extends AcpProcessManager {
      override spawn(...args: Parameters<AcpProcessManager['spawn']>) {
        const owned = super.spawn(...args);
        const terminate = owned.terminate!.bind(owned);
        let releaseHuman: ((error?: Error | null) => void) | undefined;
        const stdin = new Writable({
          write(chunk, encoding, callback) {
            const packet = JSON.parse(chunk.toString());
            if (owned.child.exitCode != null || owned.child.signalCode != null) {
              callback();
              return;
            }
            owned.stdin.write(chunk, encoding);
            if (packet.id === 'held-human') {
              held = true;
              releaseHuman = callback;
            } else callback();
          },
        });
        return {
          ...owned,
          stdin,
          terminate: async () => {
            expect(desktopExecutionAdmission.snapshot().running).toBe(baseline + 1);
            await terminate();
            exitBeforeCallback = owned.child.exitCode != null || owned.child.signalCode != null;
            releaseHuman?.();
            releaseHuman = undefined;
            stdin.destroy();
          },
        };
      }
    }
    const adapter = new AcpStreamAdapter(
      new HeldHumanManager(logger),
      createFileValidator(),
      createWorkspaceDispatcher(),
      createToolRegistry(),
      { assertExecutableAllowed: () => undefined } as AdapterArgs[4],
      new AcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      logger,
    );
    const controller = new AbortController();
    const turn = adapter.generateStream({
      agent: createAgent({
        acpCommand: process.execPath,
        acpArgs: JSON.stringify([script]),
      }),
      history: [],
      userPrompt: 'human held',
      generationRunId: 'bfcf7f70-e7f6-4a39-bd9b-873c49c8b783',
      abortSignal: controller.signal,
    });
    let item = await turn.next();
    while (!item.done && item.value.type !== 'acp-user-prompt') item = await turn.next();
    expect(item.done).toBe(false);
    expect((await turn.return(undefined as never)).done).toBe(true);
    expect(controller.signal.aborted).toBe(false);
    expect(held).toBe(true);
    expect(exitBeforeCallback).toBe(true);
    expect(desktopExecutionAdmission.snapshot().running).toBe(baseline);
    expect(acpRawReaderBudget.snapshot().usedBytes).toBe(0);
  });
});
