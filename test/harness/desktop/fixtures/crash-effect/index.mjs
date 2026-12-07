import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listenNamedFixture } from '../network/listen.mjs';

const quote = (value) => "'" + String(value).replace(/'/g, "'\\''") + "'";
export async function createCrashEffectFixture({ directory, mode, runtime = process.execPath }) {
  if (!path.isAbsolute(directory) || !path.isAbsolute(runtime) || !['before-effect', 'after-effect', 'complete'].includes(mode))
    throw Error('CRASH_EFFECT_FIXTURE_CONFIG');
  await mkdir(directory, { recursive: true });
  const root = await realpath(directory);
  const entry = path.join(root, 'entry.mjs');
  await copyFile(fileURLToPath(new URL('./entry.mjs', import.meta.url)), entry);
  const nonce = randomBytes(24).toString('hex'),
    events = [],
    held = new Set(),
    sockets = new Set();
  let closed = false;
  const server = createServer(async (request, response) => {
    const pieces = (request.url ?? '').split('/');
    const stage = pieces[2];
    if (
      request.method !== 'POST' ||
      pieces.length !== 3 ||
      pieces[1] !== nonce ||
      !['started', 'ownership-ready', 'before-effect', 'effect-committed', 'after-effect'].includes(stage)
    ) {
      response.writeHead(403);
      response.end('refused');
      return;
    }
    let body = '',
      valid = true;
    for await (const piece of request) {
      body += piece;
      if (body.length > 1024) {
        valid = false;
        break;
      }
    }
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      valid = false;
    }
    if (!valid || !Number.isSafeInteger(payload?.pid) || payload.pid <= 1 || events.length >= 16) {
      response.writeHead(400);
      response.end('invalid');
      return;
    }
    events.push({ stage, pid: payload.pid });
    if (stage === mode || (mode === 'complete' && stage === 'ownership-ready')) {
      held.add(response);
      response.once('close', () => held.delete(response));
      return;
    }
    response.end('ok');
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await listenNamedFixture(server);
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    argv: [runtime, entry, origin, nonce, mode],
    command: [runtime, entry, origin, nonce, mode].map(quote).join(' '),
    directory: root,
    events,
    async count() {
      try {
        const value = Number(await readFile(path.join(root, 'counter.json'), 'utf8'));
        if (!Number.isSafeInteger(value) || value < 0 || value > 1) throw Error('CRASH_COUNTER_INVALID');
        return value;
      } catch (error) {
        if (error.code === 'ENOENT') return 0;
        throw error;
      }
    },
    release() {
      for (const response of held) response.end('released');
    },
    async close() {
      if (closed) return;
      closed = true;
      for (const response of held) response.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
