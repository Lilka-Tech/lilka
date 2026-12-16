import { execFileSync, spawn as nodeSpawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, realpath, writeFile } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateAcpScenario } from './scenario.mjs';

async function listenLoopback(server, host = '127.0.0.1') {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host, port: 0 }, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
}

export const acpFixtureEntry = fileURLToPath(new URL('./entry.mjs', import.meta.url));
const identity = (pid) => {
  try {
    return execFileSync('/bin/ps', ['-p', String(pid), '-o', 'lstart='], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return null;
  }
};

/** Explicit host-orchestrator handoff validation when external-supervisor mode is selected. */
export async function validateExternalOwnership({ environment, isolation } = {}, directory) {
  const fail = () => {
    throw new Error('ACP_EXTERNAL_OWNERSHIP_REQUIRES_H01');
  };
  const runId = environment?.runId;
  if (
    typeof runId !== 'string' ||
    !/^[a-f0-9-]{36}$/i.test(runId) ||
    environment?.env?.LILKA_HARNESS_RUN_ID !== runId ||
    isolation?.runId !== runId ||
    !isolation.enforcement ||
    !['loopback', 'externalDenied', 'outsideWriteDenied', 'envReadDenied'].every((key) => isolation[key] === true)
  )
    fail();
  const root = environment?.root;
  if (typeof root !== 'string' || !isAbsolute(root) || !isAbsolute(directory)) fail();
  const canonicalRoot = await realpath(root);
  if (canonicalRoot !== root || !(await lstat(root)).isDirectory()) fail();
  for (const candidate of [environment.paths?.data, environment.paths?.home, directory]) {
    if (typeof candidate !== 'string' || !isAbsolute(candidate)) fail();
    const canonical = await realpath(candidate);
    const rel = relative(root, canonical);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || canonical !== candidate || !(await lstat(candidate)).isDirectory()) fail();
  }
  if (environment.env.LILKA_DATA_DIR !== environment.paths.data || environment.env.HOME !== environment.paths.home) fail();
}

/** Control endpoint for launching the scripted ACP through the actual app provider adapter. */
export async function createAcpFixtureEndpoint({
  scenario: input,
  directory,
  execPath = process.execPath,
  onProcess = () => {},
  ownershipMode = 'verified-pid',
  externalOwnership,
}) {
  const scenario = validateAcpScenario(input);
  if (!['verified-pid', 'external-supervisor'].includes(ownershipMode)) throw new Error('ACP_EXTERNAL_OWNERSHIP_REQUIRES_H01');
  if (ownershipMode === 'external-supervisor') {
    if (externalOwnership !== undefined) await validateExternalOwnership(externalOwnership, directory);
    else if (!process.env.LILKA_HARNESS_RUN_ID) throw new Error('ACP_EXTERNAL_OWNERSHIP_REQUIRES_H01');
  }
  if (!isAbsolute(directory) || !isAbsolute(execPath)) throw new Error('ACP_FIXTURE_ABSOLUTE_PATH_REQUIRED');
  const nonce = randomUUID();
  const scenarioPath = join(directory, `acp-${nonce}.json`);
  // Reserve a loopback port on the actual control server (no probe/close race).
  let socketPath;
  await writeFile(scenarioPath, JSON.stringify(scenario), {
    flag: 'wx',
    mode: 0o600,
  });
  const events = [];
  const owned = new Map();
  const sockets = new Set();
  const waiters = new Set();
  let stopped = false;
  const acceptedSequence = [];
  const probeSequence = [];
  const oracleErrors = [];
  const lifecycleSequence = [];
  const server = createServer((socket) => {
    sockets.add(socket);
    let buffer = '';
    socket.on('data', (data) => {
      buffer += data;
      if (buffer.length > 1024 * 1024) {
        socket.destroy(new Error('CONTROL_RECORD_OVERSIZE'));
        return;
      }
      for (;;) {
        const at = buffer.indexOf('\n');
        if (at < 0) break;
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          socket.destroy();
          return;
        }
        if (event.nonce !== nonce || !Number.isSafeInteger(event.pid)) {
          socket.destroy();
          return;
        }
        if (event.type === 'harness-health') {
          if (event.pid !== process.pid || typeof event.token !== 'string' || !/^[0-9a-f-]{36}$/i.test(event.token)) {
            socket.destroy();
            return;
          }
          socket.write(`${JSON.stringify({ nonce, command: 'harness-health', token: event.token, alive: true })}\n`);
          continue;
        }
        if (event.type === 'ready' && !owned.has(event.pid)) {
          const startTime = identity(event.pid);
          if (!startTime && ownershipMode !== 'external-supervisor') {
            socket.destroy();
            return;
          }
          owned.set(event.pid, startTime);
          onProcess({ pid: event.pid, startTime, nonce, role: event.role });
        }
        if (event.type === 'lifecycle-request') {
          const index = lifecycleSequence.length,
            action = scenario.lifecycle?.[index];
          const ok = index < 32 && (!scenario.lifecycle || action?.method === event.method);
          if (ok)
            lifecycleSequence.push({
              index,
              pid: event.pid,
              method: event.method,
            });
          else
            oracleErrors.push({
              type: 'LIFECYCLE_SEQUENCE_MISMATCH',
              index,
              actual: event.method,
              expected: action?.method,
            });
          socket.write(`${JSON.stringify({ nonce, command: 'lifecycle-action', token: event.token, ok, action: action ?? { method: event.method } })}\n`);
        }

        if (event.type === 'readiness-probe-request') {
          const ok = scenario.readinessProbe?.maxPrompts === 1 && probeSequence.length === 0;
          if (ok) probeSequence.push({ pid: event.pid, sessionId: event.sessionId });
          else
            oracleErrors.push({
              type: 'READINESS_PROBE_CAPACITY_OR_DUPLICATE',
              pid: event.pid,
            });
          socket.write(`${JSON.stringify({ nonce, command: 'admit-turn', token: event.token, ok })}\n`);
        }
        if (event.type === 'turn-request') {
          const ok = scenario.turnSelection === 'prompt-matched' && event.turnIndex === acceptedSequence.length;
          if (ok)
            acceptedSequence.push({
              turnIndex: event.turnIndex,
              pid: event.pid,
              sessionId: event.sessionId,
            });
          else
            oracleErrors.push({
              type: 'GLOBAL_TURN_SEQUENCE_MISMATCH',
              expected: acceptedSequence.length,
              actual: event.turnIndex,
            });
          socket.write(`${JSON.stringify({ nonce, command: 'admit-turn', token: event.token, ok })}\n`);
        }
        events.push(event);
        for (const waiter of [...waiters])
          if (waiter.predicate(event)) {
            waiters.delete(waiter);
            clearTimeout(waiter.timer);
            waiter.resolve(event);
          }
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  await listenLoopback(server);
  socketPath = `tcp:${server.address().port}`;
  let healthChecks = 0;
  const health = async () => {
    if (++healthChecks > 32 || !server.listening) throw Error('ACP_FIXTURE_ENDPOINT_UNAVAILABLE');
    const token = randomUUID(),
      socket = createConnection({
        host: '127.0.0.1',
        port: server.address().port,
      });
    try {
      return await new Promise((resolve, reject) => {
        let body = '';
        const timer = setTimeout(() => {
          socket.destroy();
          reject(Error('ACP_FIXTURE_HEALTH_TIMEOUT'));
        }, 2000);
        const fail = (error) => {
          clearTimeout(timer);
          reject(error);
        };
        socket.once('error', fail);
        socket.once('close', () => {
          clearTimeout(timer);
          if (!body.includes('\n')) reject(Error('ACP_FIXTURE_HEALTH_CLOSED'));
        });
        socket.once('connect', () => socket.write(`${JSON.stringify({ nonce, pid: process.pid, type: 'harness-health', token })}\n`));
        socket.on('data', (chunk) => {
          if (chunk.length > 1024 - Buffer.byteLength(body)) {
            socket.destroy();
            fail(Error('ACP_FIXTURE_HEALTH_CAP'));
            return;
          }
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 1024) {
            socket.destroy();
            fail(Error('ACP_FIXTURE_HEALTH_CAP'));
            return;
          }
          const end = body.indexOf('\n');
          if (end < 0) return;
          try {
            const response = JSON.parse(body.slice(0, end));
            if (response.nonce !== nonce || response.command !== 'harness-health' || response.token !== token || response.alive !== true)
              throw Error('ACP_FIXTURE_HEALTH_MISMATCH');
            clearTimeout(timer);
            resolve({ alive: true, check: healthChecks });
          } catch (error) {
            fail(error);
          } finally {
            socket.destroy();
          }
        });
      });
    } finally {
      socket.destroy();
      if (!socket.closed) await new Promise((resolve) => socket.once('close', resolve));
    }
  };

  const control = (command, extra = {}) => {
    for (const socket of sockets) socket.write(`${JSON.stringify({ nonce, command, ...extra })}\n`);
  };
  const waitForEvent = (predicate, timeoutMs = 5000) => {
    const event = events.find(predicate);
    if (event) return Promise.resolve(event);
    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        reject,
        timer: setTimeout(() => {
          waiters.delete(waiter);
          reject(new Error('ACP_FIXTURE_EVENT_TIMEOUT'));
        }, timeoutMs),
      };
      waiters.add(waiter);
    });
  };
  async function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(watchdog);
    control('stop');
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const [pid, startTime] of owned)
      if (startTime && identity(pid) === startTime) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
    const deadline = Date.now() + 1000;
    while ([...owned].some(([pid, startTime]) => startTime && identity(pid) === startTime) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    const survivors = [...owned].filter(([pid, startTime]) => startTime && identity(pid) === startTime).map(([pid]) => pid);
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('ACP_FIXTURE_STOPPED'));
    }
    waiters.clear();
    // TCP port is released by server.close().
    if (survivors.length) throw new Error(`ACP_FIXTURE_CLEANUP_FAILED:${survivors.join(',')}`);
  }
  const watchdog = setTimeout(() => {
    void stop();
  }, scenario.watchdogMs + 1000);
  return {
    health,
    command: execPath,
    args: [acpFixtureEntry, scenarioPath, nonce, 'agent', socketPath],
    nonce,
    events,
    owned,
    acceptedSequence,
    probeSequence,
    lifecycleSequence,
    oracleErrors,
    assertLifecycleComplete() {
      if (oracleErrors.length || (scenario.lifecycle && lifecycleSequence.length !== scenario.lifecycle.length)) throw Error('ACP_LIFECYCLE_SCRIPT_INCOMPLETE');
    },
    assertScriptComplete() {
      if (oracleErrors.length || (scenario.turnSelection === 'prompt-matched' && acceptedSequence.length !== scenario.turns.length))
        throw new Error('ACP_SCRIPT_NOT_COMPLETE_OR_SEQUENCE_INVALID');
    },
    control,
    waitForEvent,
    stop,
  };
}

/** Direct protocol test launcher. */
export async function launchAcpFixture(options) {
  const endpoint = await createAcpFixtureEndpoint(options);
  const spawn = options.spawn ?? nodeSpawn;
  const child = await spawn(endpoint.command, endpoint.args, {
    role: 'acp-fixture',
    env:
      options.env ??
      Object.fromEntries(
        ['PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TMP', 'TEMP', 'NODE_ENV', 'LILKA_DATA_DIR', 'LILKA_HARNESS_RUN_ID']
          .filter((key) => process.env[key] !== undefined)
          .map((key) => [key, process.env[key]]),
      ),
    cwd: options.directory,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const processChild = child.child ?? child;
  let stderr = Buffer.alloc(0);
  let discardedBytes = 0;
  const stderrLimit = options.stderrLimit ?? 65536;
  if (!Number.isSafeInteger(stderrLimit) || stderrLimit < 4 || stderrLimit > 1024 * 1024) {
    await endpoint.stop();
    throw new Error('ACP_FIXTURE_INVALID_STDERR_RETENTION');
  }
  processChild.stderr.on('data', (chunk) => {
    const combined = Buffer.concat([stderr, Buffer.from(chunk)]);
    discardedBytes += Math.max(0, combined.length - stderrLimit);
    stderr = combined.subarray(Math.max(0, combined.length - stderrLimit));
  });
  const originalStop = endpoint.stop;
  endpoint.stop = async () => {
    await originalStop();
    if (processChild.exitCode === null && processChild.signalCode === null) {
      try {
        processChild.kill('SIGKILL');
      } catch {}
    }
  };
  processChild.once('error', () => {
    void endpoint.stop();
  });
  return {
    ...endpoint,
    child: processChild,
    waitForEvent: async (...args) => {
      try {
        return await endpoint.waitForEvent(...args);
      } catch (error) {
        throw new Error(`${error.message}; childExit=${processChild.exitCode}/${processChild.signalCode}; stderrTail=${stderr.toString('utf8').slice(-512)}`);
      }
    },
    stderrSnapshot: () => ({
      text: stderr.toString('utf8').replace(/^\uFFFD+/, ''),
      retainedBytes: stderr.length,
      discardedBytes,
    }),
  };
}
