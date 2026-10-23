import { createInterface } from 'node:readline';

// Protocol-only fixture. Three explicit requests, with a test-controlled second-turn barrier.
const sessionId = 'stderr-regression';
const prefix = 'sk-abc';
const suffix = 'defghijklmnop';
const ending = Buffer.from(`π🙂${prefix}`);
process.stderr.write(Buffer.concat([Buffer.alloc(1024 * 1024 - ending.length, 0x78), ending]));
const write = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const update = (text) =>
  write({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
const lines = createInterface({ input: process.stdin });
const watchdog = setTimeout(() => process.exit(3), 20000);
let turn = 0;
let pending;
const finish = (id) => write({ id, result: { stopReason: 'end_turn' } });
lines.on('line', (line) => {
  const message = JSON.parse(line);
  if (message.method === 'initialize') {
    write({ id: message.id, result: { protocolVersion: 1, agentCapabilities: {} } });
    return;
  }
  if (message.method === 'session/new') {
    write({ id: message.id, result: { sessionId } });
    return;
  }
  if (message.method === 'session/prompt') {
    turn++;
    if (turn === 1) {
      update('first completed');
      finish(message.id);
      return;
    }
    if (turn === 2) {
      process.stderr.write(suffix);
      pending = message.id;
      update('second ');
      return;
    }
    if (turn === 3) {
      update('quiet completed');
      finish(message.id);
      return;
    }
    write({ id: message.id, error: { code: -32602, message: 'UNSCRIPTED_TURN' } });
    return;
  }
  if (message.method === 'fixture/continue' && pending !== undefined) {
    update('completed');
    finish(pending);
    pending = undefined;
    return;
  }
  if (message.method === 'session/close') {
    write({ id: message.id, result: {} });
    clearTimeout(watchdog);
    lines.close();
    process.stdin.destroy();
    return;
  }
  if (message.method === 'session/cancel') {
    write({ id: message.id, result: {} });
    return;
  }
  write({ id: message.id, error: { code: -32601, message: 'UNSCRIPTED_METHOD' } });
});
lines.on('close', () => {
  clearTimeout(watchdog);
});
