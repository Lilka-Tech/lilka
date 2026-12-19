import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin });

const state = {
  model: 'opencode-go/deepseek-v4.1-flash',
  mode: 'build',
};

const write = (payload) => process.stdout.write(`${JSON.stringify(payload)}\n`);

const buildConfigOptions = () => [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: state.model,
    options: [
      { value: 'opencode-go/deepseek-v4.1-flash', name: 'OpenCode Go / DeepSeek V4.1 Flash' },
      { value: 'opencode-go/iceman-contributor-free', name: 'OpenCode Go / Iceman Contributor Free' },
      { value: 'qwen4/qwen4-35b-a3b', name: 'Qwen4 Local / Qwen4 35B A3B (local)' },
    ],
  },
  {
    id: 'mode',
    name: 'Session Mode',
    category: 'mode',
    type: 'select',
    currentValue: state.mode,
    options: [
      { value: 'build', name: 'Build' },
      { value: 'plan', name: 'Plan' },
    ],
  },
];

const handleSetConfigOption = (msg) => {
  const { configId, optionId, value } = msg.params;
  const key = configId || optionId;
  if (key in state) state[key] = value;
  write({ jsonrpc: '2.0', id: msg.id, result: { configOptions: buildConfigOptions() } });
};

const handlePrompt = (msg) => {
  if (state.model === 'opencode-go/deepseek-v4.1-flash') {
    write({
      jsonrpc: '2.0',
      id: msg.id,
      error: {
        code: -32603,
        message:
          'Internal error: OpenCode Go monthly usage limit reached. Switch to a free model, or turn on Extra Usage on the Go page in OpenCode Console to keep going.',
        data: { service: 'session', errorName: 'provider.go-limit' },
      },
    });
    return;
  }
  write({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: msg.params?.sessionId,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `ACP E2E response (${state.model})` } },
    },
  });
  write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
};

const handlers = {
  initialize: (msg) =>
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'OpenCode', version: '2.5.1' } },
    }),
  'session/new': (msg) =>
    write({
      jsonrpc: '2.0',
      id: msg.id,
      result: { sessionId: 'opencode-quota-stub-session', configOptions: buildConfigOptions() },
    }),
  'session/set_config_option': handleSetConfigOption,
  'session/close': () => {
    rl.close();
    process.exit(0);
  },
  'session/prompt': handlePrompt,
};

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  handlers[msg.method]?.(msg);
});
