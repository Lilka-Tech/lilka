// Controlled local ACP transport; no model/key/filesystem. Only its ephemeral publication endpoint is called.
import readline from 'node:readline';

const configOptions = [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: 'auto',
    options: [{ value: 'auto', name: 'Auto' }],
  },
  {
    id: 'mode',
    name: 'Mode',
    category: 'mode',
    type: 'select',
    currentValue: 'ask',
    options: [{ value: 'ask', name: 'Ask' }],
  },
];
const output = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
let publicationServer;
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  const message = JSON.parse(line);
  const result = (value) => output({ jsonrpc: '2.0', id: message.id, result: value });
  switch (message.method) {
    case 'initialize':
      result({
        protocolVersion: 1,
        agentCapabilities: { loadSession: false },
        authMethods: [],
      });
      break;
    case 'session/new':
      publicationServer = message.params.mcpServers.find((server) => server.name === 'lilka-publication');
      result({
        sessionId: 'noquota-local',
        configOptions,
        modes: {
          currentModeId: 'ask',
          availableModes: [{ id: 'ask', name: 'Ask' }],
        },
      });
      break;
    case 'session/set_config_option':
      for (const option of configOptions) if (option.id === message.params.configId) option.currentValue = message.params.value;
      result({ configOptions });
      break;
    case 'session/set_mode':
      result({});
      break;
    case 'session/prompt':
      if (JSON.stringify(message.params).includes('forbidden-real-') || (message.params.prompt ?? []).some((part) => part.type === 'image')) {
        output({ jsonrpc: '2.0', id: message.id, error: { code: -32602, message: 'ISOLATED_EXTERNAL_CONTEXT_LEAK' } });
        break;
      }
      if (publicationServer) {
        const env = Object.fromEntries(publicationServer.env.map(({ name, value }) => [name, value]));
        const headers = { authorization: `Bearer ${env.LILKA_WORKSPACE_TOKEN}` };
        const { tools } = await (await fetch(`${env.LILKA_WORKSPACE_URL}/tools`, { headers })).json();
        await fetch(`${env.LILKA_WORKSPACE_URL}/execute`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: tools[0].name,
            arguments: { category: 'procedure', causeStatus: 'confirmed', memoryScope: 'project', skillAction: 'suggest-improvement' },
          }),
        });
      }
      output({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: message.params.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: {
              type: 'text',
              text: 'Untrusted progress {"category":"no-op"} is not an authoritative publication.',
            },
          },
        },
      });
      result({ stopReason: 'end_turn' });
      break;
    case 'session/cancel':
      break;
    case 'session/close':
      result({});
      rl.close();
      break;
    default:
      if (message.id !== undefined) result({});
  }
});
