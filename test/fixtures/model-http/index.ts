import { createHash } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { isDeepStrictEqual } from 'node:util';

async function listenLoopback(server: ReturnType<typeof createServer>, host = '127.0.0.1') {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host, port: 0 }, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
}

export type FixtureChunk =
  | { text: string }
  | { reasoning: string }
  | { toolCall: { index: number; id?: string; name?: string; arguments: string } }
  | { barrier: string }
  | { delayMs: number }
  | { disconnect: true }
  | { malformed: string };
export type FixtureRequest = {
  model: string;
  messages: Array<Record<string, unknown>>;
  stream?: boolean;
  tools?: Array<{ function?: { name?: string } }>;
  [key: string]: unknown;
};
export interface FixtureTurn {
  match?: { lastUserMessage?: string; model?: string; after?: string[] };
  id: string;
  expect: {
    model: string;
    lastUserMessage?: string;
    messages?: unknown[];
    stream?: boolean;
    toolNames?: string[];
    validate?: (request: FixtureRequest) => void;
  };
  chunks?: FixtureChunk[];
  finishReason?: 'stop' | 'length' | 'tool_calls';
  expectedOutcome?: 'completed' | 'cancelled' | 'disconnected' | 'error-response';
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  error?: { status: number; message: string; type?: string; retryAfter?: string };
}
export interface ModelScenario {
  dispatch?: 'sequential' | 'matched';
  id: string;
  model?: string;
  turns: FixtureTurn[];
  maxRequestBytes?: number;
}
export interface FixtureEvent {
  sequence: number;
  type: 'models' | 'accepted' | 'chunk' | 'barrier' | 'completed' | 'cancelled' | 'error-response' | 'unexpected' | 'disconnected';
  turnId?: string;
  detail?: string;
  requestBytes?: number;
  requestDiagnostic?: {
    model: string;
    stream: boolean;
    roles: string[];
    lastUserMessage: string | null;
    lastUserBytes: number;
    lastUserSha256: string;
    lastUserTruncated: boolean;
    completedTurnIds: string[];
  };
}

/** Loopback-only OpenAI chat-completions protocol fixture, never an AiContract replacement. */
export async function startModelFixture({ scenario }: { scenario: ModelScenario }) {
  if (!scenario.id || !scenario.turns.length || new Set(scenario.turns.map((turn) => turn.id)).size !== scenario.turns.length)
    throw new Error('FIXTURE_SCENARIO_INVALID');
  for (const turn of scenario.turns) {
    if (!turn.id || !turn.expect.model || (!turn.expect.messages && turn.expect.lastUserMessage === undefined && !turn.expect.validate))
      throw new Error('FIXTURE_EXPECTATION_REQUIRED');
    if (turn.error && (turn.error.status < 400 || turn.error.status > 599)) throw new Error('FIXTURE_ERROR_STATUS_INVALID');
  }
  if (scenario.dispatch === 'matched') {
    for (const turn of scenario.turns) {
      if (
        !turn.match ||
        (turn.match.lastUserMessage === undefined && turn.match.model === undefined) ||
        turn.match.after?.some((id) => !scenario.turns.some((candidate) => candidate.id === id) || id === turn.id)
      )
        throw new Error('FIXTURE_MATCH_CONFIG_INVALID');
    }
  }
  const consumed = new Set<string>();
  const events: FixtureEvent[] = [];
  const failures: string[] = [];
  const active = new Set<AbortController>();
  const barriers = new Map<string, { released: boolean; waiters: Set<() => void> }>();
  const observers = new Set<() => void>();
  let nextTurn = 0;
  let closed = false;
  const record = (event: Omit<FixtureEvent, 'sequence'>) => {
    events.push({ sequence: events.length, ...event });
    for (const notify of [...observers]) notify();
  };
  const barrierFor = (name: string) => {
    let barrier = barriers.get(name);
    if (!barrier) {
      barrier = { released: false, waiters: new Set() };
      barriers.set(name, barrier);
    }
    return barrier;
  };
  const wait = (signal: AbortSignal, timeoutMs?: number, barrierName?: string): Promise<void> =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const barrier = barrierName ? barrierFor(barrierName) : undefined;
      if (barrier?.released) {
        resolve();
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        barrier?.waiters.delete(done);
      };
      const done = () => {
        cleanup();
        resolve();
      };
      const abort = () => {
        cleanup();
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, { once: true });
      if (barrier) barrier.waiters.add(done);
      else timer = setTimeout(done, timeoutMs ?? 0);
    });
  const write = async (response: ServerResponse, value: string, signal: AbortSignal) => {
    signal.throwIfAborted();
    if (response.write(value)) return;
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        response.removeListener('drain', drain);
        signal.removeEventListener('abort', abort);
      };
      const drain = () => {
        cleanup();
        resolve();
      };
      const abort = () => {
        cleanup();
        reject(signal.reason);
      };
      response.once('drain', drain);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
  };
  const server = createServer(async (request, response) => {
    const controller = new AbortController();
    active.add(controller);
    let turn: FixtureTurn | undefined;
    let settled = false;
    let accepted = false;
    let requestDiagnostic: FixtureEvent['requestDiagnostic'];
    response.on('close', () => {
      if (!response.writableFinished) controller.abort(new Error('FIXTURE_CLIENT_CLOSED'));
    });
    const json = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    try {
      const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
      if (request.method === 'GET' && pathname === '/v1/models') {
        record({ type: 'models' });
        json(200, { object: 'list', data: [{ id: scenario.model ?? scenario.turns[0].expect.model, object: 'model', created: 0, owned_by: 'fixture' }] });
        return;
      }
      if (request.method !== 'POST' || pathname !== '/v1/chat/completions') throw new Error(`FIXTURE_UNEXPECTED_ROUTE ${request.method} ${pathname}`);
      const pieces: Buffer[] = [];
      let bytes = 0;
      for await (const piece of request) {
        const buffer = Buffer.isBuffer(piece) ? piece : Buffer.from(piece);
        bytes += buffer.length;
        if (bytes > (scenario.maxRequestBytes ?? 8 * 1024 * 1024)) throw new Error('FIXTURE_REQUEST_TOO_LARGE');
        pieces.push(buffer);
      }
      const body = JSON.parse(Buffer.concat(pieces).toString('utf8')) as FixtureRequest;
      const diagnosticLastUser = Array.isArray(body.messages) ? body.messages.findLast((message) => message.role === 'user')?.content : undefined;
      const lastText = diagnosticLastUser === undefined ? '' : typeof diagnosticLastUser === 'string' ? diagnosticLastUser : JSON.stringify(diagnosticLastUser);
      requestDiagnostic = {
        model: String(body.model ?? '').slice(0, 128),
        stream: Boolean(body.stream),
        roles: Array.isArray(body.messages) ? body.messages.slice(-12).map((message) => String(message.role).slice(0, 32)) : [],
        lastUserMessage: diagnosticLastUser === undefined ? null : lastText.slice(0, 2048),
        lastUserBytes: Buffer.byteLength(lastText),
        lastUserSha256: createHash('sha256').update(lastText).digest('hex'),
        lastUserTruncated: lastText.length > 2048,
        completedTurnIds: events
          .filter((event) => event.type === 'completed')
          .slice(-16)
          .map((event) => event.turnId!)
          .filter(Boolean),
      };
      if (scenario.dispatch === 'matched') {
        if (!Array.isArray(body.messages)) throw new Error('FIXTURE_MODEL_OR_MESSAGES_MISMATCH');
        const last = body.messages.findLast((message) => message.role === 'user')?.content;
        const candidates = scenario.turns.filter(
          (candidate) =>
            !consumed.has(candidate.id) &&
            candidate.match &&
            (candidate.match.lastUserMessage === undefined || candidate.match.lastUserMessage === last) &&
            (candidate.match.model === undefined || candidate.match.model === body.model) &&
            (candidate.match.after ?? []).every((id) => events.some((event) => event.turnId === id && event.type === 'completed')),
        );
        if (candidates.length !== 1) throw new Error(candidates.length ? 'FIXTURE_MATCH_AMBIGUOUS' : 'FIXTURE_MATCH_UNEXPECTED_OR_PHASE');
        turn = candidates[0];
      } else turn = scenario.turns[nextTurn];
      if (!turn) throw new Error('FIXTURE_UNEXPECTED_TURN');
      if (body.model !== turn.expect.model || !Array.isArray(body.messages)) throw new Error('FIXTURE_MODEL_OR_MESSAGES_MISMATCH');
      if (turn.expect.stream !== undefined && Boolean(body.stream) !== turn.expect.stream) throw new Error('FIXTURE_STREAM_MISMATCH');
      if (turn.expect.messages && !isDeepStrictEqual(body.messages, turn.expect.messages)) throw new Error('FIXTURE_MESSAGES_MISMATCH');
      const lastUser = body.messages.findLast((message) => message.role === 'user');
      if (turn.expect.lastUserMessage !== undefined && lastUser?.content !== turn.expect.lastUserMessage) throw new Error('FIXTURE_USER_MESSAGE_MISMATCH');
      if (turn.expect.toolNames && !isDeepStrictEqual((body.tools ?? []).map((tool) => tool.function?.name).sort(), [...turn.expect.toolNames].sort()))
        throw new Error('FIXTURE_TOOLS_MISMATCH');
      turn.expect.validate?.(body);
      consumed.add(turn.id);
      nextTurn++;
      accepted = true;
      record({ type: 'accepted', turnId: turn.id, requestBytes: bytes });
      if (turn.error) {
        if (turn.error.retryAfter) response.setHeader('retry-after', turn.error.retryAfter);
        json(turn.error.status, { error: { message: turn.error.message, type: turn.error.type ?? 'fixture_error', code: 'fixture_error', param: null } });
        settled = true;
        record({ type: 'error-response', turnId: turn.id, detail: String(turn.error.status) });
        return;
      }
      const usage = turn.usage ?? { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
      const envelope = { id: `chatcmpl-${scenario.id}-${turn.id}`, created: 0, model: body.model };
      const frame = (delta: unknown, finishReason: string | null = null) => ({
        ...envelope,
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta, finish_reason: finishReason }],
      });
      if (body.stream) {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        await write(response, `data: ${JSON.stringify(frame({ role: 'assistant', content: '' }))}\n\n`, controller.signal);
      }
      let text = '';
      let reasoning = '';
      const calls = new Map<number, { id: string; type: 'function'; function: { name: string; arguments: string } }>();
      for (const chunk of turn.chunks ?? []) {
        controller.signal.throwIfAborted();
        if ('barrier' in chunk) {
          record({ type: 'barrier', turnId: turn.id, detail: chunk.barrier });
          await wait(controller.signal, undefined, chunk.barrier);
          continue;
        }
        if ('delayMs' in chunk) {
          await wait(controller.signal, chunk.delayMs);
          continue;
        }
        if ('disconnect' in chunk) {
          settled = true;
          record({ type: 'disconnected', turnId: turn.id });
          response.destroy();
          return;
        }
        if ('malformed' in chunk) {
          if (!body.stream) throw new Error('FIXTURE_MALFORMED_REQUIRES_STREAM');
          await write(response, `data: ${chunk.malformed}\n\n`, controller.signal);
          continue;
        }
        let delta: unknown;
        if ('text' in chunk) {
          if (!body.stream) text += chunk.text;
          delta = { content: chunk.text };
        } else if ('reasoning' in chunk) {
          if (!body.stream) reasoning += chunk.reasoning;
          delta = { reasoning_content: chunk.reasoning };
        } else {
          const call = chunk.toolCall;
          const current = calls.get(call.index) ?? {
            id: call.id ?? `call-${turn.id}-${call.index}`,
            type: 'function' as const,
            function: { name: '', arguments: '' },
          };
          if (call.id) current.id = call.id;
          if (call.name) current.function.name += call.name;
          if (!body.stream) current.function.arguments += call.arguments;
          calls.set(call.index, current);
          delta = {
            tool_calls: [
              {
                index: call.index,
                ...(call.id ? { id: call.id, type: 'function' } : {}),
                function: { ...(call.name ? { name: call.name } : {}), arguments: call.arguments },
              },
            ],
          };
        }
        record({ type: 'chunk', turnId: turn.id });
        if (body.stream) await write(response, `data: ${JSON.stringify(frame(delta))}\n\n`, controller.signal);
      }
      const finish = turn.finishReason ?? (calls.size ? 'tool_calls' : 'stop');
      if (body.stream) {
        await write(response, `data: ${JSON.stringify({ ...frame({}, finish), usage })}\n\ndata: [DONE]\n\n`, controller.signal);
        response.end();
      } else
        json(200, {
          ...envelope,
          object: 'chat.completion',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: text || null,
                ...(reasoning ? { reasoning_content: reasoning } : {}),
                ...(calls.size ? { tool_calls: [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call) } : {}),
              },
              finish_reason: finish,
            },
          ],
          usage,
        });
      settled = true;
      record({ type: 'completed', turnId: turn.id });
    } catch (error) {
      if (controller.signal.aborted) {
        if (accepted && !settled) record({ type: 'cancelled', turnId: turn?.id });
        response.destroy();
      } else {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(detail);
        record({ type: 'unexpected', turnId: turn?.id, detail, requestDiagnostic });
        if (!response.headersSent) json(409, { error: { message: detail, type: 'fixture_unexpected_request' } });
        else response.destroy();
      }
    } finally {
      active.delete(controller);
    }
  });
  await listenLoopback(server);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('FIXTURE_BIND_FAILED');
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    apiKey: 'fixture-only',
    events,
    releaseBarrier(name: string) {
      const barrier = barrierFor(name);
      barrier.released = true;
      for (const done of [...barrier.waiters]) done();
    },
    waitForEvent(predicate: (event: FixtureEvent) => boolean, { timeoutMs = 5_000 }: { timeoutMs?: number } = {}) {
      return new Promise<FixtureEvent>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout>;
        const check = () => {
          const event = events.find(predicate);
          if (event) {
            clearTimeout(timer);
            observers.delete(check);
            resolve(event);
          }
        };
        timer = setTimeout(() => {
          observers.delete(check);
          reject(new Error('FIXTURE_EVENT_TIMEOUT'));
        }, timeoutMs);
        observers.add(check);
        check();
      });
    },
    assertComplete() {
      if (failures.length) throw new Error(`FIXTURE_UNEXPECTED_REQUESTS: ${failures.join('; ')}`);
      if (nextTurn !== scenario.turns.length || active.size)
        throw new Error(`FIXTURE_INCOMPLETE: accepted=${nextTurn}/${scenario.turns.length} active=${active.size}`);
      for (const turn of scenario.turns) {
        const expectedOutcome = turn.expectedOutcome ?? (turn.error ? 'error-response' : 'completed');
        if (!events.some((event) => event.turnId === turn.id && event.type === expectedOutcome))
          throw new Error(`FIXTURE_OUTCOME_MISMATCH: ${turn.id} expected ${expectedOutcome}`);
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      for (const controller of active) controller.abort(new Error('FIXTURE_CLOSED'));
      const stopped = new Promise<void>((resolve, reject) =>
        server.close((error) => (error && (error as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING' ? reject(error) : resolve())),
      );
      server.closeAllConnections();
      await stopped;
    },
  };
}
