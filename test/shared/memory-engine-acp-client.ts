import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';

/** Diagnostic ACP transport. No file/terminal/MCP capability or permission approval. */
export class MemoryEngineAcpValidationClient {
  private child: ChildProcessWithoutNullStreams;
  private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private nextId = 0;
  private sessionId: string | undefined;
  private text = '';
  private cwd = '';
  public deniedRequests = 0;
  public selections: Array<{ model: string; mode: string }> = [];
  constructor(provider: { command: string; args: string[]; envData?: Record<string, string> }) {
    this.child = spawn(provider.command, provider.args, { stdio: ['pipe', 'pipe', 'pipe'], cwd: tmpdir(), env: { ...process.env, ...provider.envData } });
    const lines = createInterface({ input: this.child.stdout });
    lines.on('line', (line) => {
      try {
        this.receive(JSON.parse(line));
      } catch {
        this.fail('ACP_INVALID_MESSAGE');
      }
    });
    this.child.stderr.resume();
    this.child.on('error', () => this.fail('ACP_PROCESS_UNAVAILABLE'));
    this.child.on('exit', () => this.fail('ACP_PROCESS_EXITED'));
  }
  private send(message: unknown) {
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  private fail(code: string) {
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error(code));
    }
    this.pending.clear();
  }
  private receive(message: any) {
    if (message.method && message.id !== undefined) {
      this.deniedRequests++;
      this.send(
        message.method === 'session/request_permission'
          ? { jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'cancelled' } } }
          : { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Capabilities unavailable in isolated evaluation' } },
      );
      return;
    }
    if (message.id !== undefined) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error('ACP_RPC_REJECTED_' + message.error.code));
      else pending.resolve(message.result);
      return;
    }
    if (message.method === 'session/update') {
      const update = message.params?.update;
      if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') this.text += update.content.text;
    }
  }
  private rpc(method: string, params: unknown = {}, timeout = 30000): Promise<any> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('ACP_TIMEOUT_' + method));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }
  async initialize() {
    this.cwd = await mkdtemp(tmpdir() + '/lilka-memory-auto-');
    const initialized = await this.rpc('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, _meta: { parameterizedModelPicker: true } },
      clientInfo: { name: 'lilka-memory-evaluation', version: '3' },
    });
    if (initialized.authMethods?.length) await this.rpc('authenticate', { methodId: initialized.authMethods[0].id });
  }
  async generate(prompt: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const abort = () => {
      if (this.sessionId) this.send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } });
      this.fail('ACP_EVALUATION_DEADLINE');
      this.child.kill('SIGTERM');
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const session = await this.rpc('session/new', { cwd: this.cwd, mcpServers: [] });
      this.sessionId = session.sessionId;
      const mode = session.configOptions?.find((option: any) => option.category === 'mode' || option.id === 'mode');
      const ask = mode?.options?.find((option: any) => option.value === 'ask');
      const model = session.configOptions?.find((option: any) => option.category === 'model' || option.id === 'model');
      const auto = model?.options?.find((option: any) => option.name?.toLowerCase() === 'auto' || option.value === 'auto');
      if (!ask || !auto) throw new Error('ACP_AUTO_OR_ASK_UNAVAILABLE');
      const changedMode = await this.rpc('session/set_config_option', { sessionId: this.sessionId, configId: mode.id, value: ask.value });
      const changedModel = await this.rpc('session/set_config_option', { sessionId: this.sessionId, configId: model.id, value: auto.value });
      if (
        changedMode.configOptions?.find((option: any) => option.id === mode.id)?.currentValue !== ask.value ||
        changedModel.configOptions?.find((option: any) => option.id === model.id)?.currentValue !== auto.value
      )
        throw new Error('ACP_SELECTION_UNCONFIRMED');
      this.selections.push({ model: auto.value, mode: ask.value });
      this.text = '';
      await this.rpc(
        'session/prompt',
        {
          sessionId: this.sessionId,
          prompt: [{ type: 'text', text: prompt + '\nThis is pure text evaluation with supplied synthetic evidence. No tools or files. Respond directly.' }],
        },
        115000,
      );
      signal?.throwIfAborted();
      if (this.deniedRequests) throw new Error('ACP_TOOL_REQUEST_DENIED');
      if (/resource_exhausted|rate.?limit|quota exceeded/i.test(this.text)) throw new Error('ACP_PROVIDER_CAPACITY_ERROR');
      if (/^\s*(?:Error|Authentication failed):/i.test(this.text)) throw new Error('ACP_PROVIDER_ERROR');
      if (!this.text.trim()) throw new Error('ACP_EMPTY_RESPONSE');
      return this.text;
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }
  async close() {
    this.fail('ACP_CLOSED');
    this.child.kill('SIGTERM');
    if (this.cwd) await rm(this.cwd, { recursive: true, force: true });
  }
}
