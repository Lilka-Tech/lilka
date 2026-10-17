import { createInterface } from 'node:readline';

const write = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  const message = JSON.parse(line);
  if (message.method === 'initialize') write({ id: message.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  if (message.method === 'session/new') write({ id: message.id, result: { sessionId: 'runtime-regression' } });
  if (message.method === 'session/prompt') {
    const silent = message.params.prompt.some((part) => part.text?.includes('CANCEL_FIXTURE'));
    for (const text of silent ? ['waiting'] : ['a', 'a', 'b']) {
      write({
        method: 'session/update',
        params: { sessionId: 'runtime-regression', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
      });
    }
    if (!silent) write({ id: message.id, result: { stopReason: 'end_turn' } });
  }
  if (message.method === 'session/close') {
    write({ id: message.id, result: {} });
    lines.close();
    process.stdin.destroy();
  }
});
