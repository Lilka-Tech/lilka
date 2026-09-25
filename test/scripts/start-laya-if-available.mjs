// Starts the local laya (System 1 / typed-decisions) server for `start:dev`, but
// only when it is actually available. This runs as one branch of the dev
// `concurrently --kill-others-on-fail` group, so it MUST NOT exit non-zero when
// laya is not configured — that would tear down the whole dev stack. Instead it
// logs a notice and idles. When laya IS available it launches (or reuses) the
// server and mirrors its lifecycle.
//
// Everything is overridable by env so it works across machines/CI without edits:
//   LAYA_ENABLED=false            -> skip entirely (idle)
//   LAYA_PYTHON=/path/to/python   -> venv python (default: ~/.local/share/laya-playground/venv/bin/python)
//   LAYA_MODEL=/path/to/model     -> MLX model dir (default: ~/.lmstudio/models/aac6fef/laya-typed-decisions-mlx)
//   LAYA_HOST=127.0.0.1           LAYA_PORT=1235
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { get } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const TAG = '[laya]';
const log = (message) => console.log(`${TAG} ${message}`);

const enabled = (process.env.LAYA_ENABLED ?? 'true').toLowerCase() !== 'false';
const python = resolve(process.env.LAYA_PYTHON?.trim() || join(homedir(), '.local/share/laya-playground/venv/bin/python'));
const model = resolve(process.env.LAYA_MODEL?.trim() || join(homedir(), '.lmstudio/models/aac6fef/laya-typed-decisions-mlx'));
const host = process.env.LAYA_HOST?.trim() || '127.0.0.1';
const port = Number(process.env.LAYA_PORT ?? 1235);
const serverScript = resolve(process.cwd(), 'scripts/laya-system-one/server.py');
const healthUrl = `http://${host === 'localhost' ? '127.0.0.1' : host}:${port}/health`;

/** Idle forever without failing, so `--kill-others-on-fail` does not tear down the stack. */
function idle(reason) {
  log(`not starting: ${reason}`);
  log('the System 1 (laya) chat path will be unavailable until laya is running; the rest of the dev stack continues.');
  // Keep the process alive so concurrently treats this branch as healthy.
  setInterval(() => {}, 1 << 30);
}

function probeHealth(timeoutMs = 1500) {
  return new Promise((resolvePromise) => {
    const request = get(healthUrl, (response) => {
      response.resume();
      resolvePromise(response.statusCode === 200);
    });
    request.setTimeout(timeoutMs, () => {
      request.destroy();
      resolvePromise(false);
    });
    request.on('error', () => resolvePromise(false));
  });
}

async function main() {
  if (!enabled) return idle('LAYA_ENABLED=false');
  if (!existsSync(serverScript)) return idle(`server script not found at ${serverScript}`);
  if (!existsSync(python)) return idle(`python venv not found at ${python} (set LAYA_PYTHON to override)`);
  if (!existsSync(model)) return idle(`model not found at ${model} (set LAYA_MODEL to override)`);

  if (await probeHealth()) {
    log(`already running and healthy at ${healthUrl} — reusing it.`);
    return idle('reusing an already-running laya server');
  }

  log(`starting laya server: ${python} ${serverScript} --model ${model} --host ${host} --port ${port}`);
  const child = spawn(python, [serverScript, '--model', model, '--host', host, '--port', String(port)], {
    stdio: ['ignore', 'inherit', 'inherit'],
    detached: true,
  });

  let stopping = false;
  const stop = (signal = 'SIGTERM') => {
    if (stopping || !child.pid || child.exitCode !== null) return;
    stopping = true;
    try {
      process.kill(-child.pid, signal);
    } catch {
      child.kill(signal);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(signal));
  process.on('exit', () => stop('SIGTERM'));

  child.on('error', (error) => {
    // A spawn failure must not kill the dev stack; degrade to idle instead.
    log(`failed to launch (${error instanceof Error ? error.message : String(error)}); continuing without laya.`);
    idle('laya launch failed');
  });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    log(`laya server exited (code=${code} signal=${signal}); continuing without laya.`);
    idle('laya server exited');
  });

  // Report health once it comes up (best-effort, non-fatal).
  const startedAt = Date.now();
  const poll = setInterval(async () => {
    if (stopping) return clearInterval(poll);
    if (await probeHealth()) {
      clearInterval(poll);
      log(`healthy at ${healthUrl} (after ${Date.now() - startedAt}ms).`);
    } else if (Date.now() - startedAt > 60_000) {
      clearInterval(poll);
      log(`not healthy after 60s at ${healthUrl}; leaving it running (it may still be loading the model).`);
    }
  }, 1000);
  poll.unref?.();
}

main().catch((error) => {
  // Never fail the branch: log and idle.
  log(`unexpected error: ${error instanceof Error ? error.message : String(error)}`);
  idle('unexpected launcher error');
});
