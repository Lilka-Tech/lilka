import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
export async function holdOwnedSqlite({ spawnOwned, environment, signal }) {
  if (typeof spawnOwned !== 'function') throw Error('SQLITE_LOCK_OWNED_SPAWN_REQUIRED');
  const nonce = randomBytes(24).toString('hex'),
    events = [],
    entry = fileURLToPath(new URL('../fixtures/sqlite-pressure/entry.mjs', import.meta.url));
  const child = await spawnOwned(process.execPath, [entry, environment.env.LILKA_DATABASE_PATH, nonce], {
    role: 'sqlite-pressure-holder',
    cwd: environment.root,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let exit, streamError;
  const exited = new Promise((resolve, reject) => {
    child.once('close', (code) => {
      exit = code;
      resolve(code);
    });
    child.once('error', reject);
  });
  const terminate = async () => {
    if (exit !== undefined) return;
    child.kill('SIGTERM');
    let killTimer, deadline;
    try {
      killTimer = setTimeout(() => child.kill('SIGKILL'), 1000);
      await Promise.race([
        exited,
        new Promise((_, reject) => {
          deadline = setTimeout(() => reject(Error('SQLITE_LOCK_CLEANUP_TIMEOUT')), 5000);
        }),
      ]);
    } finally {
      clearTimeout(killTimer);
      clearTimeout(deadline);
    }
  };
  if (
    !child.stdin ||
    typeof child.stdin.write !== 'function' ||
    !child.stdout ||
    typeof child.stdout.on !== 'function' ||
    !child.stderr ||
    typeof child.stderr.resume !== 'function'
  ) {
    await terminate();
    throw Error('SQLITE_LOCK_PIPE_CONTRACT_REQUIRED');
  }
  child.stderr.resume();
  child.stdin.on('error', (error) => {
    streamError = error;
  });
  child.stdout.on('error', (error) => {
    streamError = error;
  });
  child.stderr.on('error', (error) => {
    streamError = error;
  });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    try {
      const value = JSON.parse(line);
      if (value.nonce !== nonce || events.length >= 8) throw Error('SQLITE_LOCK_IPC_INVALID');
      events.push(value);
    } catch (error) {
      streamError = error;
    }
  });
  const wait = async (stage, cleanup = false) => {
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      if (!cleanup) signal?.throwIfAborted();
      if (streamError) throw streamError;
      if (events.some((row) => row.stage === stage)) return;
      if (exit !== undefined) throw Error(`SQLITE_LOCK_EARLY_EXIT:${exit}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error(`SQLITE_LOCK_STAGE_TIMEOUT:${stage}`);
  };
  const send = (command) => child.stdin.write(JSON.stringify({ nonce, command }) + '\n');
  let closing;
  const close = () =>
    (closing ??= (async () => {
      try {
        if (exit === undefined) {
          send('release');
          child.stdin.end();
          await wait('closed', true);
        }
        const code = await exited;
        if (code !== 0) throw Error(`SQLITE_LOCK_EXIT:${code}`);
      } finally {
        lines.close();
        await terminate();
      }
    })());
  try {
    await wait('ready');
    send('acquire');
    await wait('held');
    return { events, close, pid: child.pid };
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
}
