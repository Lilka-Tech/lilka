import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { createConnection, Socket } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { executeSessionMcp } from './mcp-call.mjs';
import { inspectRejectedAcpPrompt, isExactReadinessPrompt, matchesAcpTurn, validateAcpScenario } from './scenario.mjs';
import { runBoundedStderrStream } from './stderr-stream.mjs';

const [scenarioPath, nonce, role = 'agent', socketPath] = process.argv.slice(2);
if (!scenarioPath || !nonce) throw new Error('ACP_FIXTURE_EXPLICIT_SCENARIO_AND_NONCE_REQUIRED');
const scenario = validateAcpScenario(JSON.parse(readFileSync(scenarioPath, 'utf8')));
const control = socketPath
  ? socketPath.startsWith('tcp:')
    ? createConnection({ host: '127.0.0.1', port: Number(socketPath.slice(4)) })
    : createConnection(socketPath)
  : new Socket({ fd: 3, readable: true, writable: true });
const notify = (event) => control.write(`${JSON.stringify({ nonce, pid: process.pid, ...event })}\n`);
let descendant;
const effectChildren = new Set();
let closing = false;
const active = new Map();
const sessions = new Map();
const barriers = new Map();
const admissions = new Map();
const lifecycleActions = new Map();
const humanRequests = new Map();
const retiredHumanIds = new Set();
const lifetimeAbort = new AbortController();
let sessionSequence = 0;
function finish(code) {
  if (closing) return;
  closing = true;
  lifetimeAbort.abort();
  for (const turn of active.values()) turn.abort.abort();
  for (const child of effectChildren) {
    try {
      child.kill('SIGKILL');
    } catch {}
  }
  if (descendant) {
    try {
      descendant.kill('SIGKILL');
    } catch {}
  }
  notify({ type: 'exit', code });
  process.exit(code);
}
const watchdog = setTimeout(() => finish(124), scenario.watchdogMs);
process.on('SIGTERM', () => {
  notify({ type: 'signal', signal: 'SIGTERM' });
  if (scenario.mode === 'cooperative') finish(0);
});
control.on('error', () => finish(125));
control.on('close', () => finish(125));
let controlInput = '';
control.on('data', (data) => {
  controlInput += data;
  for (;;) {
    const at = controlInput.indexOf('\n');
    if (at < 0) break;
    const line = controlInput.slice(0, at);
    controlInput = controlInput.slice(at + 1);
    try {
      const request = JSON.parse(line);
      if (request.nonce !== nonce) throw new Error('CONTROL_NONCE_MISMATCH');
      if (request.command === 'admit-turn') {
        admissions.get(request.token)?.(request.ok);
        admissions.delete(request.token);
      } else if (request.command === 'lifecycle-action') {
        lifecycleActions.get(request.token)?.(request);
        lifecycleActions.delete(request.token);
      } else if (request.command === 'release') {
        barriers.get(request.name)?.();
        barriers.delete(request.name);
      } else if (request.command === 'stop') finish(0);
      else if (request.command === 'snapshot')
        notify({
          type: 'snapshot',
          active: active.size,
          sessions: sessions.size,
          role,
        });
      else throw new Error('CONTROL_UNKNOWN_COMMAND');
    } catch (error) {
      notify({ type: 'control-error', error: error.message });
      finish(2);
    }
  }
});
notify({ type: 'ready', role, mode: scenario.mode });
if (role === 'descendant') {
  setInterval(() => {}, 1000);
} else {
  if (scenario.mode === 'descendant') {
    descendant = spawn(process.execPath, [fileURLToPath(import.meta.url), scenarioPath, nonce, 'descendant', ...(socketPath ? [socketPath] : [])], {
      detached: process.platform !== 'win32',
      env: Object.fromEntries(
        ['PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TMP', 'TEMP', 'LILKA_HARNESS_RUN_ID']
          .filter((key) => process.env[key] !== undefined)
          .map((key) => [key, process.env[key]]),
      ),
      stdio: ['ignore', 'ignore', 'pipe', 'pipe'],
    });
    // Forward control records for ownership registration; descendant stdout is never protocol traffic.
    descendant.stdio[3].on('data', (data) => control.write(data));
    descendant.stderr.on('data', () => {});
    descendant.on('error', (error) => {
      notify({ type: 'spawn-error', error: error.message });
      finish(2);
    });
    notify({ type: 'spawn', childPid: descendant.pid, role: 'descendant' });
  }
  if (scenario.stderrBytes) {
    const chunk = Buffer.from('fixture stderr π🙂\n');
    let remaining = scenario.stderrBytes;
    while (remaining >= chunk.length) {
      process.stderr.write(chunk);
      remaining -= chunk.length;
    }
    if (remaining) process.stderr.write('x'.repeat(remaining));
  }
  if (scenario.stderrStream)
    void runBoundedStderrStream({
      stream: process.stderr,
      ...scenario.stderrStream,
      signal: lifetimeAbort.signal,
      notify,
    }).catch((error) => {
      notify({ type: 'stderr-stream-error', error: error.message });
      finish(2);
    });
  const write = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const reply = (id, result) => {
    if (id !== undefined) write({ id, result });
  };
  const fail = (id, message) => {
    if (id !== undefined) write({ id, error: { code: -32602, message } });
    notify({ type: 'protocol-error', error: message });
  };
  const update = (sessionId, value) => write({ method: 'session/update', params: { sessionId, update: value } });
  const lines = createInterface({ input: process.stdin });
  lines.on('close', () => {
    if (!closing && scenario.mode === 'cooperative') finish(0);
  });
  let lifecycleToken = 0;
  let authenticated = !scenario.auth;
  lines.on('line', (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      notify({ type: 'protocol-error', error: 'INVALID_JSON' });
      finish(2);
      return;
    }
    if (message.method === undefined && message.id !== undefined) {
      const pending = humanRequests.get(message.id);
      if (pending) {
        pending(message);
        return;
      }
      if (retiredHumanIds.has(message.id)) {
        notify({ type: 'late-human-response', rpcId: message.id });
        return;
      }
      notify({ type: 'protocol-error', error: 'UNKNOWN_CLIENT_RESPONSE' });
      finish(2);
      return;
    }
    notify({ type: 'request', method: message.method, id: message.id });
    const { id, method, params = {} } = message;
    if (['initialize', 'authenticate', 'session/new'].includes(method)) {
      void (async () => {
        const token = `lifecycle:${process.pid}:${++lifecycleToken}`;
        const verdict = await new Promise((resolve) => {
          lifecycleActions.set(token, resolve);
          notify({ type: 'lifecycle-request', token, method });
        });
        if (!verdict.ok) throw Error('LIFECYCLE_SCRIPT_MISMATCH');
        const action = verdict.action ?? {};
        if (action.delayMs) await new Promise((resolve) => setTimeout(resolve, action.delayMs));
        if (action.barrier)
          await new Promise((resolve) => {
            barriers.set(action.barrier, resolve);
            notify({ type: 'barrier', name: action.barrier, method });
          });
        if (action.error) {
          write({ id, error: action.error });
          notify({
            type: 'scripted-lifecycle-error',
            method,
            index: lifecycleToken,
          });
          return;
        }
        if (method === 'initialize') {
          reply(id, {
            protocolVersion: 1,
            agentCapabilities: { loadSession: false },
            authMethods: scenario.auth
              ? [
                  {
                    id: scenario.auth.methodId,
                    name: 'Synthetic fixture login',
                  },
                ]
              : [],
          });
          return;
        }
        if (method === 'authenticate') {
          if (!scenario.auth || params.methodId !== scenario.auth.methodId) throw Error('FIXTURE_AUTH_METHOD_MISMATCH');
          authenticated = true;
          reply(id, {});
          return;
        }
        if (!authenticated) throw Error('FIXTURE_AUTH_REQUIRED');
        const sessionId = `${scenario.id}-${++sessionSequence}`;
        sessions.set(sessionId, { turn: 0, mcpServers: params.mcpServers ?? [] });
        reply(id, {
          sessionId,
          configOptions: [
            {
              id: 'mode',
              name: 'Mode',
              type: 'select',
              currentValue: 'fixture',
              options: [{ value: 'fixture', name: 'Fixture' }],
            },
          ],
          modes: {
            currentModeId: 'fixture',
            availableModes: [{ id: 'fixture', name: 'Fixture' }],
          },
        });
      })().catch((error) => {
        fail(id, error.message);
        finish(2);
      });
      return;
    }
    const session = sessions.get(params.sessionId);
    if (!session) {
      fail(id, 'UNKNOWN_SESSION');
      return;
    }
    if (method === 'session/set_config_option' || method === 'session/set_mode') {
      reply(id, {});
      return;
    }
    if (method === 'session/cancel') {
      active.get(params.sessionId)?.onSessionCancel?.();
      active.get(params.sessionId)?.abort.abort();
      reply(id, {});
      return;
    }
    if (method === 'session/close') {
      active.get(params.sessionId)?.abort.abort();
      sessions.delete(params.sessionId);
      reply(id, {});
      if (sessions.size === 0 && scenario.mode === 'cooperative') setImmediate(() => finish(0));
      return;
    }
    if (method !== 'session/prompt') {
      fail(id, 'UNEXPECTED_METHOD');
      return;
    }
    if (active.has(params.sessionId)) {
      fail(id, 'PROMPT_ALREADY_ACTIVE');
      return;
    }
    const text = (params.prompt ?? []).map((part) => part.text ?? '').join('');

    if (scenario.readinessProbe && isExactReadinessPrompt(text)) {
      void (async () => {
        const token = `probe:${process.pid}:${id}`;
        const admitted = await new Promise((resolve) => {
          admissions.set(token, resolve);
          notify({ type: 'readiness-probe-request', token, sessionId: params.sessionId });
        });
        if (!admitted) {
          fail(id, 'READINESS_PROBE_NOT_ADMITTED');
          return;
        }
        update(params.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'OK' } });
        reply(id, { stopReason: 'end_turn' });
        notify({ type: 'readiness-probe-complete', sessionId: params.sessionId });
      })().catch((error) => {
        fail(id, error.message);
        finish(2);
      });
      return;
    }
    const turnIndex = scenario.turnSelection === 'prompt-matched' ? scenario.turns.findIndex((candidate) => matchesAcpTurn(candidate, text)) : session.turn;
    const turn = scenario.turns[turnIndex];
    if (!matchesAcpTurn(turn, text)) {
      notify({
        type: 'prompt-rejected',
        sessionId: params.sessionId,
        turnIndex,
        ...inspectRejectedAcpPrompt(text),
      });
      fail(id, 'UNSCRIPTED_PROMPT');
      return;
    }
    session.turn++;
    const abort = new AbortController();
    let confirmSessionCancel;
    const sessionCancelled = new Promise((resolve) => {
      confirmSessionCancel = resolve;
    });
    active.set(params.sessionId, { abort, onSessionCancel: confirmSessionCancel });
    void (async () => {
      try {
        if (scenario.turnSelection === 'prompt-matched') {
          const token = `${params.sessionId}:${id}`;
          const admitted = await new Promise((resolve) => {
            admissions.set(token, resolve);
            notify({
              type: 'turn-request',
              token,
              turnIndex,
              sessionId: params.sessionId,
            });
          });
          if (!admitted) throw new Error('UNSCRIPTED_GLOBAL_TURN_SEQUENCE');
        }
        for (const step of turn.steps) {
          if (abort.signal.aborted) break;
          if (step.type === 'prompt-error') {
            write({ id, error: { code: step.code, message: step.message } });
            notify({
              type: 'scripted-prompt-error',
              code: step.code,
              sessionId: params.sessionId,
            });
            return;
          }
          if (step.type === 'human-question') {
            if (humanRequests.size >= 2) throw Error('HUMAN_REQUEST_CAPACITY');
            const rpcId = `human:${params.sessionId}:${step.id}`;
            const wireResponse = new Promise((resolve) => {
              const done = (value) => {
                humanRequests.delete(rpcId);
                abort.signal.removeEventListener('abort', cancel);
                retiredHumanIds.add(rpcId);
                if (retiredHumanIds.size > 16) retiredHumanIds.delete(retiredHumanIds.values().next().value);
                resolve(value);
              };
              const cancel = () => done({ result: { action: 'cancel' } });
              humanRequests.set(rpcId, done);
              if (step.responseMode !== 'cancel-and-session-cancel') abort.signal.addEventListener('abort', cancel, { once: true });
              write({
                id: rpcId,
                method: 'elicitation/create',
                params: step.params,
              });
              notify({
                type: 'human-request',
                rpcId,
                sessionId: params.sessionId,
              });
            });

            let response;
            if (step.responseMode === 'cancel-and-session-cancel') {
              let timer;
              let wireMatched = false,
                sessionCancelObserved = false;
              try {
                await Promise.race([
                  Promise.all([
                    wireResponse.then((value) => {
                      if (value.error || JSON.stringify(value.result) !== JSON.stringify({ action: 'cancel' })) throw Error('HUMAN_CANCEL_RESPONSE_MISMATCH');
                      wireMatched = true;
                      notify({ type: 'human-cancel-wire-matched', rpcId, sessionId: params.sessionId });
                    }),
                    sessionCancelled.then(() => {
                      sessionCancelObserved = true;
                      notify({ type: 'human-session-cancel-observed', rpcId, sessionId: params.sessionId });
                    }),
                  ]),
                  new Promise((_, reject) => {
                    timer = setTimeout(
                      () => reject(Error(!wireMatched ? 'HUMAN_CANCEL_WIRE_DEADLINE' : 'HUMAN_CANCEL_SESSION_DEADLINE')),
                      step.cancelTimeoutMs,
                    );
                  }),
                ]);
              } finally {
                clearTimeout(timer);
                humanRequests.delete(rpcId);
                retiredHumanIds.add(rpcId);
                if (retiredHumanIds.size > 16) retiredHumanIds.delete(retiredHumanIds.values().next().value);
              }
              if (!wireMatched || !sessionCancelObserved || !abort.signal.aborted) throw Error('HUMAN_CANCEL_PROOF_INCOMPLETE');
              response = { result: { action: 'cancel' } };
            } else response = await wireResponse;
            if (!abort.signal.aborted && (response.error || JSON.stringify(response.result) !== JSON.stringify(step.expectedResult)))
              throw Error('HUMAN_RESPONSE_MISMATCH');
            notify({
              type: 'human-response',
              rpcId,
              cancelled: abort.signal.aborted,
              matched: step.responseMode === 'cancel-and-session-cancel' || !abort.signal.aborted,
              wireCancellationRequired: step.responseMode === 'cancel-and-session-cancel',
            });
          } else if (step.type === 'mcp-call') {
            await executeSessionMcp({ servers: session.mcpServers, step, signal: abort.signal, notify });
          } else if (step.type === 'effect-script') {
            if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('ACP_EFFECT_REQUIRES_PRIVATE_H01');
            const root = await realpath(step.privateRoot),
              data = await realpath(process.env.LILKA_DATA_DIR),
              entry = await realpath(step.entry),
              relative = path.relative(root, entry);
            if (
              root !== path.dirname(data) ||
              relative === '..' ||
              relative.startsWith('../') ||
              path.isAbsolute(relative) ||
              (await lstat(step.entry)).isSymbolicLink() ||
              createHash('sha256')
                .update(await readFile(entry))
                .digest('hex') !== step.sha256
            )
              throw Error('ACP_EFFECT_SCRIPT_OUTSIDE_PRIVATE_OR_CHANGED');
            await new Promise((resolve, reject) => {
              const child = spawn(process.execPath, [entry, ...step.args], {
                cwd: path.dirname(entry),
                env: process.env,
                stdio: ['ignore', 'pipe', 'pipe'],
              });
              effectChildren.add(child);
              let bytes = 0,
                stdout = '';
              const cancel = () => {
                try {
                  child.kill('SIGKILL');
                } catch {}
              };
              abort.signal.addEventListener('abort', cancel, { once: true });
              child.once('spawn', () =>
                notify({
                  type: 'effect-script-started',
                  childPid: child.pid,
                  sessionId: params.sessionId,
                }),
              );
              child.stdout.on('data', (data) => {
                if (stdout.length < 65536) stdout += data.toString();
              });
              for (const stream of [child.stdout, child.stderr])
                stream.on('data', (data) => {
                  bytes += data.length;
                  if (bytes > 65536) {
                    cancel();
                    reject(Error('ACP_EFFECT_SCRIPT_OUTPUT_BUDGET'));
                  }
                });
              child.once('error', reject);
              child.once('close', (code, signal) => {
                effectChildren.delete(child);
                abort.signal.removeEventListener('abort', cancel);
                notify({
                  type: 'effect-script-exit',
                  childPid: child.pid,
                  code,
                  signal,
                  outputBytes: bytes,
                });
                if (abort.signal.aborted) resolve();
                else if (code === 0 && (!step.expectStdout || stdout.includes(step.expectStdout))) resolve();
                else reject(Error('ACP_EFFECT_SCRIPT_FAILED_OR_ACK_MISSING:' + code));
              });
            });
          } else if (step.type === 'wait' || step.type === 'barrier') {
            await new Promise((resolve) => {
              let timer;
              const done = () => {
                if (timer) clearTimeout(timer);
                if (step.name) barriers.delete(step.name);
                abort.signal.removeEventListener('abort', done);
                resolve();
              };
              abort.signal.addEventListener('abort', done, { once: true });
              if (step.type === 'wait') timer = setTimeout(done, step.ms);
              else {
                barriers.set(step.name, done);
                notify({
                  type: 'barrier',
                  name: step.name,
                  sessionId: params.sessionId,
                });
              }
            });
          } else if (step.type === 'text' || step.type === 'reasoning')
            update(params.sessionId, {
              sessionUpdate: step.type === 'text' ? 'agent_message_chunk' : 'agent_thought_chunk',
              content: { type: 'text', text: step.text },
            });
          else
            update(params.sessionId, {
              sessionUpdate: step.type === 'tool' ? 'tool_call' : 'tool_call_update',
              toolCallId: step.id,
              title: step.title ?? step.id,
              kind: step.kind ?? 'other',
              status: step.status ?? (step.type === 'tool' ? 'in_progress' : 'completed'),
              ...(step.input !== undefined ? { rawInput: step.input } : {}),
              ...(step.output !== undefined ? { rawOutput: step.output } : {}),
            });
        }
        reply(id, {
          stopReason: abort.signal.aborted ? 'cancelled' : 'end_turn',
        });
        notify({
          type: 'turn-complete',
          sessionId: params.sessionId,
          turn: session.turn,
          cancelled: abort.signal.aborted,
        });
      } finally {
        active.delete(params.sessionId);
      }
    })().catch((error) => {
      fail(id, error.message);
      finish(2);
    });
  });
}
