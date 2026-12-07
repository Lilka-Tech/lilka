import { execFileSync } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { WebSocket as InspectorWebSocket } from 'ws';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(message) {
  throw Error(`OWNED_WINDOW_CONTROL:${message}`);
}
export function validateInspectorTarget(targets, port) {
  if (!Array.isArray(targets) || targets.length !== 1) fail('unique inspector target required');
  const url = new URL(targets[0].webSocketDebuggerUrl);
  if (
    url.protocol !== 'ws:' ||
    url.hostname !== '127.0.0.1' ||
    url.port !== String(port) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/[a-zA-Z0-9-]+$/.test(url.pathname)
  )
    fail('foreign inspector endpoint');
  return url.href;
}
export async function connectOwnedInspector(port, { signal, timeoutMs = 5000, fetchImpl = fetch, WebSocketImpl = InspectorWebSocket } = {}) {
  const until = performance.now() + timeoutMs;
  let endpoint;
  while (!endpoint) {
    signal?.throwIfAborted();
    try {
      const response = await fetchImpl(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(Math.min(500, Math.max(1, until - performance.now()))),
      });
      let text = '';
      const reader = response.body.getReader();
      try {
        for (;;) {
          const item = await reader.read();
          if (item.done) break;
          if (Buffer.byteLength(text) + item.value.byteLength > 16384) fail('target metadata too large');
          text += new TextDecoder().decode(item.value);
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      endpoint = validateInspectorTarget(JSON.parse(text), port);
    } catch (error) {
      if (performance.now() >= until) throw error;
      await delay(50);
    }
  }
  const ws = new WebSocketImpl(endpoint, { maxPayload: 65536, followRedirects: false, handshakeTimeout: timeoutMs });
  let closed = false,
    nextId = 0,
    pending;
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(Error('Inspector socket open failed')), { once: true });
  });
  let openTimer;
  try {
    await Promise.race([
      opened,
      new Promise((_, j) => {
        openTimer = setTimeout(() => j(Error('Inspector open deadline')), timeoutMs);
      }),
    ]);
  } catch (e) {
    ws.close();
    throw e;
  } finally {
    clearTimeout(openTimer);
  }
  ws.addEventListener('message', (event) => {
    if (typeof event.data !== 'string' || event.data.length > 65536) {
      pending?.reject(Error('Inspector frame limit'));
      ws.close();
      return;
    }
    let value;
    try {
      value = JSON.parse(event.data);
    } catch {
      pending?.reject(Error('Inspector invalid JSON'));
      ws.close();
      return;
    }
    if (value.id === pending?.id) {
      const current = pending;
      pending = undefined;
      clearTimeout(current.timer);
      if (value.error || value.result?.exceptionDetails) current.reject(Error('Inspector evaluation failed'));
      else current.resolve(value.result?.result?.value);
    }
  });
  ws.addEventListener('close', () => {
    closed = true;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(Error('Inspector closed'));
      pending = undefined;
    }
  });
  return {
    evaluate(expression) {
      if (closed || pending) return Promise.reject(Error('Inspector closed or busy'));
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          pending = undefined;
          reject(Error('Inspector command deadline'));
          ws.close();
        }, timeoutMs);
        pending = { id, timer, resolve, reject };
        try {
          ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
        } catch (error) {
          clearTimeout(timer);
          pending = undefined;
          reject(error);
        }
      });
    },
    async close() {
      if (closed) return;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Inspector close deadline')), 1000);
        ws.addEventListener(
          'close',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
        ws.close();
      });
    },
  };
}
/** Never operates a window before Node PID/executable and OS ownership match. */
export function assertOwnedInspectorListener(pid, port, { exec = execFileSync } = {}) {
  let output;
  try {
    output = exec('/usr/sbin/lsof', ['-nP', '-a', '-p', String(pid), `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpn'], {
      encoding: 'utf8',
      timeout: 3000,
      maxBuffer: 16384,
    });
  } catch {
    fail('listener ownership unavailable');
  }
  const lines = output.trim().split('\n');
  if (
    lines.filter((x) => x.startsWith('p')).length !== 1 ||
    !lines.includes(`p${pid}`) ||
    !lines.includes(`n127.0.0.1:${port}`) ||
    lines.some((x) => x.startsWith('n') && x !== `n127.0.0.1:${port}`)
  )
    fail('foreign or nonloopback listener');
  return true;
}
export async function createOwnedWindowController({
  port,
  pid,
  executable,
  supervisor,
  rendererUrl,
  signal,
  connect = connectOwnedInspector,
  assertListener = assertOwnedInspectorListener,
}) {
  if (!Number.isSafeInteger(pid) || pid < 1 || !Number.isInteger(port) || port < 1 || port > 65535) fail('invalid owned endpoint');
  const expectedExec = await realpath(executable),
    urlBase = new URL(rendererUrl);
  urlBase.hash = '';
  assertListener(pid, port);
  const client = await connect(port, { signal });
  let ownership,
    windowId,
    closed = false;
  const assertOwner = async () => {
    if (closed) fail('controller closed');
    signal?.throwIfAborted();
    const rows = await supervisor.snapshot(),
      row = rows.find((x) => x.pid === pid && x.role === 'electron-main');
    if (!row || !row.startTime || (ownership && ownership.startTime !== row.startTime)) fail('OS PID identity changed');
    assertListener(pid, port);
    const identity = await client.evaluate(
      `({pid:process.pid,execPath:process.execPath,electron:process.versions.electron,requireAvailable:typeof require==='function',builtinModuleAvailable:typeof process.getBuiltinModule==='function'})`,
    );
    if (
      identity?.pid !== pid ||
      typeof identity.electron !== 'string' ||
      (!identity.requireAvailable && !identity.builtinModuleAvailable) ||
      (await realpath(identity.execPath)) !== expectedExec
    )
      fail('foreign main inspector');
    ownership = { pid, startTime: row.startTime, execPath: expectedExec, scope: 'owned-electron-main-node-inspector' };
  };
  const expression = (action) =>
    `(()=>{const load=typeof require==='function'?require:process.getBuiltinModule('module').createRequire(process.execPath);const {BrowserWindow}=load('electron');const base=${JSON.stringify(urlBase.href)};const eligible=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&!w.webContents.isDestroyed()&&w.webContents.getType()==='window'&&w.webContents.getURL().split('#')[0]===base);if(eligible.length!==1)throw Error('UNIQUE_MAIN_WINDOW_REQUIRED');const w=eligible[0];${windowId === undefined ? '' : `if(w.id!==${windowId})throw Error('WINDOW_ID_CHANGED');`}${action === 'minimize' ? 'w.minimize();' : action === 'restore' ? 'if(w.isMinimized())w.restore();w.show();w.focus();' : ''}return{windowId:w.id,nativeMinimized:w.isMinimized(),isVisible:w.isVisible(),isFocused:w.isFocused()};})()`;
  const operate = async (action) => {
    await assertOwner();
    const state = await client.evaluate(expression(action));
    if (
      !state ||
      !Number.isInteger(state.windowId) ||
      typeof state.nativeMinimized !== 'boolean' ||
      typeof state.isVisible !== 'boolean' ||
      typeof state.isFocused !== 'boolean'
    )
      fail('invalid native state');
    windowId ??= state.windowId;
    if (windowId !== state.windowId) fail('window identity changed');
    return { ...state, pid, ownership: { ...ownership } };
  };
  const settle = async (action, minimized) => {
    let state = await operate(action),
      until = performance.now() + 3000;
    while (state.nativeMinimized !== minimized) {
      if (performance.now() > until) fail('native state deadline');
      await delay(50);
      state = await operate('snapshot');
    }
    return state;
  };
  try {
    await operate('snapshot');
  } catch (error) {
    closed = true;
    await client.close().catch(() => {});
    throw error;
  }
  return Object.freeze({
    snapshot: () => operate('snapshot'),
    minimize: () => settle('minimize', true),
    restore: () => settle('restore', false),
    async close() {
      if (closed) return;
      closed = true;
      await client.close();
    },
  });
}
