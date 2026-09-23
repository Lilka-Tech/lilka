import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin });

rl.on('line', (line) => {
  if (!line.trim()) return;

  const msg = JSON.parse(line);

  if (msg.method === 'initialize') {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} })}\n`);
    return;
  }

  if (msg.method === 'session/new') {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          sessionId: 'e2e-stub-session',
          configOptions: [],
          modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }] },
        },
      })}\n`,
    );
    return;
  }

  if (msg.method === 'session/close') {
    rl.close();
    process.exit(0);
  }

  if (msg.method === 'session/prompt') {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: msg.params?.sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ACP E2E response' } },
        },
      })}\n`,
    );
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })}\n`);
    return;
  }
});
