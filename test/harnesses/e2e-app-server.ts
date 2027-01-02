/**
 * Unified E2E Application Server Harness.
 *
 * Boots:
 * 1. Real NestJS `AppModule` (all domain modules, real `initializeLilkaDataSource`,
 *    real `TRPCModule`, real `attachLocalSubscriptions()` WebSockets) against an
 *    isolated temporary `LILKA_DATA_DIR` / `LILKA_DATABASE_PATH` / `LILKA_AGENTS_HOME`.
 * 2. Real loopback `startModelFixture()` OpenAI-compatible HTTP server (`test/fixtures/model-http`)
 *    behind a stable loopback endpoint — zero `MockAiAdapter` overrides.
 * 3. Single Vite dev server proxying `/trpc` (with `ws: true`), `/api`, `/health`,
 *    and `/__e2e` to the NestJS backend.
 *
 * Exposes lightweight Fastify control routes strictly under `/__e2e/*`:
 * - `GET  /__e2e/health`
 * - `POST /__e2e/reset`
 * - `POST /__e2e/seed`
 * - `POST /__e2e/model/enqueue`
 * - `POST /__e2e/model/release`
 * - `GET  /__e2e/model/requests`
 *
 * Supports both programmatic import (`startUnifiedE2EServer()`) and direct CLI
 * execution (`bun run test/harnesses/e2e-app-server.ts`) for Playwright `webServer`.
 */

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import { acpFixtureEntry, createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { type FixtureChunk, type FixtureEvent, type FixtureRequest, type FixtureTurn, type ModelScenario, startModelFixture } from '../fixtures/model-http';

export interface E2EModelToolCallInput {
  id?: string;
  name: string;
  arguments: string | Record<string, unknown>;
}

export interface E2EModelEnqueueRequest {
  id?: string;
  model?: string;
  lastUserMessage?: string;
  stream?: boolean;
  toolNames?: string[];
  match?: { lastUserMessage?: string; model?: string };
  text?: string;
  reasoning?: string;
  chunks?: Array<string | FixtureChunk>;
  delayMs?: number;
  barrierId?: string;
  toolCalls?: E2EModelToolCallInput[];
  status?: number;
  errorMessage?: string;
  errorType?: string;
  retryAfter?: string;
  error?: { status: number; message: string; type?: string; retryAfter?: string };
  finishReason?: 'stop' | 'length' | 'tool_calls';
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  expectedOutcome?: 'completed' | 'cancelled' | 'disconnected' | 'error-response';
}

export interface E2EModelEnqueueBatchRequest {
  turns: E2EModelEnqueueRequest[];
}

export interface E2ECapturedModelRequest {
  index: number;
  turnId: string;
  timestamp: string;
  method: string;
  path: string;
  model: string;
  stream: boolean;
  messages: Array<Record<string, unknown>>;
  tools?: Array<{ function?: { name?: string } }>;
  body: FixtureRequest;
}

export interface E2EModelRequestsResponse {
  requests: E2ECapturedModelRequest[];
  events: FixtureEvent[];
  pendingQueue: number;
  releasedBarriers: string[];
}

export interface E2ESeedModelInput {
  name: string;
  interactionKind?: 'generative' | 'choice' | 'embedding' | 'transcription';
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
}

export interface E2ESeedProviderInput {
  name?: string;
  apiKey?: string;
  baseUrl?: string;
  modelName?: string;
  models?: E2ESeedModelInput[];
}

export interface E2ESeedProjectInput {
  name: string;
  description?: string;
  localFolderPath?: string;
  files?: Record<string, string>;
  gitInit?: boolean;
  initialCommitMessage?: string;
}

export interface E2ESeedAgentInput {
  name: string;
  description?: string;
  systemPrompt?: string;
  temperature?: number;
  type?: 'internal' | 'acp';
  modelId?: string;
  modelName?: string;
  acpProviderId?: string;
  projectId?: string | 'seeded' | null;
  linkToProject?: boolean;
}

export interface E2ESeedLineStepInput {
  name: string;
  description?: string;
  agentName?: string;
  agentId?: string;
  stepKind?: 'normal' | 'quality_gate' | 'final' | 'fail';
  allowedNextStepNames?: string[];
  maxRetries?: number;
  numberOfReexecutions?: number;
  parentStepName?: string;
  parallelChildren?: Array<{
    name: string;
    description?: string;
    agentName?: string;
    agentId?: string;
  }>;
}

export interface E2ESeedLineInput {
  name: string;
  description?: string;
  projectId?: string | 'seeded' | null;
  outputFormat?: string;
  steps: E2ESeedLineStepInput[];
}

export interface E2ESeedAcpProviderInput {
  name?: string;
  command?: string;
  args?: string[];
  envData?: Record<string, string>;
  scenario?: Record<string, unknown>;
}

export interface E2ESeedUserSettingsInput {
  interfaceLanguage?: 'en' | 'pt' | 'es';
  localDisplayName?: string | null;
  onboardingCompleted?: boolean;
  defaultTemperature?: number;
  defaultTimeout?: number;
  chatTitleEnabled?: boolean;
  taskTitleEnabled?: boolean;
  resumeInterruptedTasks?: boolean;
}

export interface E2ESeedRequest {
  userSettings?: E2ESeedUserSettingsInput;
  provider?: E2ESeedProviderInput;
  configureGlobalLilkagent?: boolean;
  acpProvider?: E2ESeedAcpProviderInput;
  project?: E2ESeedProjectInput;
  agent?: E2ESeedAgentInput;
  agents?: E2ESeedAgentInput[];
  line?: E2ESeedLineInput;
  lines?: E2ESeedLineInput[];
}

export interface E2ESeedLineResult {
  id: string;
  name: string;
  stepIds: Record<string, string>;
  finalStepId: string;
  failStepId: string;
}

export interface E2ESeedResponse {
  ok: true;
  modelBaseUrl: string;
  userSettings?: {
    id: string;
    interfaceLanguage: string;
    onboardingCompleted: boolean;
  };
  provider?: {
    id: string;
    name: string;
    baseUrl: string;
  };
  models: Array<{ id: string; name: string; providerId: string }>;
  acpProvider?: {
    id: string;
    name: string;
    command: string;
    args: string[];
  };
  project?: {
    id: string;
    name: string;
    localFolderPath: string | null;
  };
  agents: Array<{ id: string; name: string; type: string; scopeProjectId: string | null }>;
  line?: E2ESeedLineResult;
  lines: E2ESeedLineResult[];
}

export interface E2EResetRequest {
  seed?: E2ESeedRequest;
}

export interface E2EHealthResponse {
  ok: true;
  apiPort: number;
  vitePort: number;
  modelBaseUrl: string;
  dataDir: string;
  databasePath: string;
  agentsHome: string;
}

export interface UnifiedE2EServerOptions {
  /** Port for the unified Vite dev server. Defaults to `Number(process.env.LILKA_E2E_PORT ?? 5180)`. Pass `0` for ephemeral port. */
  vitePort?: number;
  /** Port for the NestJS backend. Defaults to `0` (ephemeral loopback port). */
  apiPort?: number;
  /** Log level for NestJS Pino logger. Defaults to `'warn'`. */
  logLevel?: string;
}

export interface UnifiedE2EServerHandle {
  apiPort: number;
  vitePort: number;
  apiBaseUrl: string;
  viteBaseUrl: string;
  modelBaseUrl: string;
  dataDir: string;
  databasePath: string;
  agentsHome: string;
  stop: () => Promise<void>;
}

const REPO_ROOT = path.resolve(__dirname, '../..');
const CLIENT_ROOT = path.resolve(REPO_ROOT, 'src/client/lilka');
const PRESERVED_ENTITY_NAMES = new Set(['ThemeEntity', 'IconEntity', 'UserSettingsEntity', 'ToolEntity', 'SkillEntity', 'SkillFileEntity']);

interface ActiveAcpEndpoint {
  stop: () => Promise<void>;
}

type StartedModelFixture = Awaited<ReturnType<typeof startModelFixture>>;

function normalizeChunks(spec: E2EModelEnqueueRequest, turnId: string): FixtureChunk[] {
  const chunks: FixtureChunk[] = [];
  if (spec.reasoning) chunks.push({ reasoning: spec.reasoning });

  if (spec.chunks && spec.chunks.length > 0) {
    const mapped: FixtureChunk[] = spec.chunks.map((entry) => (typeof entry === 'string' ? { text: entry } : entry));
    const hasDelay = mapped.some((chunk) => 'delayMs' in chunk);
    const hasBarrier = mapped.some((chunk) => 'barrier' in chunk);

    for (let index = 0; index < mapped.length; index++) {
      if (spec.delayMs && spec.delayMs > 0 && !hasDelay) {
        chunks.push({ delayMs: spec.delayMs });
      }
      chunks.push(mapped[index]!);
      if (index === 0 && spec.barrierId && !hasBarrier) {
        chunks.push({ barrier: spec.barrierId });
      }
    }
  } else {
    if (spec.delayMs && spec.delayMs > 0) {
      chunks.push({ delayMs: spec.delayMs });
    }
    if (spec.text !== undefined) {
      chunks.push({ text: spec.text });
    }
    if (spec.barrierId) {
      chunks.push({ barrier: spec.barrierId });
    }
  }

  if (spec.toolCalls && spec.toolCalls.length > 0) {
    for (let index = 0; index < spec.toolCalls.length; index++) {
      const toolCall = spec.toolCalls[index]!;
      const serializedArgs = typeof toolCall.arguments === 'string' ? toolCall.arguments : JSON.stringify(toolCall.arguments);
      chunks.push({
        toolCall: {
          index,
          id: toolCall.id ?? `call-${turnId}-${index}`,
          name: toolCall.name,
          arguments: serializedArgs,
        },
      });
    }
  }

  return chunks;
}

function normalizeError(spec: E2EModelEnqueueRequest): FixtureTurn['error'] | undefined {
  if (spec.error) return spec.error;
  if (spec.status !== undefined) {
    return {
      status: spec.status,
      message: spec.errorMessage ?? `Scripted HTTP ${spec.status} error`,
      type: spec.errorType ?? 'fixture_error',
      retryAfter: spec.retryAfter,
    };
  }
  return undefined;
}

function extractLastUserText(messages: Array<Record<string, unknown>>): string | undefined {
  const lastUser = messages.findLast((message) => message.role === 'user');
  if (!lastUser) return undefined;
  return typeof lastUser.content === 'string' ? lastUser.content : JSON.stringify(lastUser.content);
}

/**
 * Stable loopback HTTP hub that delegates every OpenAI `/v1/chat/completions` and
 * `/v1/models` call to a real `startModelFixture()` instance from `test/fixtures/model-http`.
 *
 * Keeps `baseUrl` invariant across `/__e2e/reset` while giving every turn isolated
 * barriers, abort propagation, and request capture.
 */
class ModelFixtureHub {
  private readonly queue: Array<{ id: string; spec: E2EModelEnqueueRequest }> = [];
  private readonly requests: E2ECapturedModelRequest[] = [];
  private readonly events: FixtureEvent[] = [];
  private readonly releasedBarriers = new Set<string>();
  private readonly activeFixtures = new Set<StartedModelFixture>();
  private readonly registeredModels = new Set<string>(['e2e-model']);
  private turnCounter = 0;
  private closed = false;
  private server: ReturnType<typeof createHttpServer> | null = null;
  public baseUrl = '';

  async start(): Promise<void> {
    const server = createHttpServer((req, res) => {
      void this.handleRequest(req, res);
    });
    this.server = server;

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host: '127.0.0.1', port: 0 }, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('E2E_MODEL_HUB_BIND_FAILED');
    }
    this.baseUrl = `http://127.0.0.1:${address.port}/v1`;
  }

  registerModels(names: string[]): void {
    for (const name of names) {
      if (name.trim()) this.registeredModels.add(name.trim());
    }
  }

  enqueue(specs: E2EModelEnqueueRequest[]): { enqueuedIds: string[]; pendingQueue: number } {
    const enqueuedIds: string[] = [];
    for (const spec of specs) {
      const id = spec.id?.trim() || `turn-${++this.turnCounter}`;
      this.queue.push({ id, spec });
      if (spec.model) this.registeredModels.add(spec.model);
      enqueuedIds.push(id);
    }
    return { enqueuedIds, pendingQueue: this.queue.length };
  }

  release(barrierId: string): { barrierId: string; activeFixtures: number } {
    this.releasedBarriers.add(barrierId);
    for (const fixture of this.activeFixtures) {
      fixture.releaseBarrier(barrierId);
    }
    return { barrierId, activeFixtures: this.activeFixtures.size };
  }

  getRequests(): E2EModelRequestsResponse {
    return {
      requests: [...this.requests],
      events: [...this.events],
      pendingQueue: this.queue.length,
      releasedBarriers: [...this.releasedBarriers],
    };
  }

  async reset(): Promise<void> {
    this.queue.length = 0;
    this.requests.length = 0;
    this.events.length = 0;
    this.releasedBarriers.clear();
    this.registeredModels.clear();
    this.registeredModels.add('e2e-model');
    await Promise.allSettled([...this.activeFixtures].map((fixture) => fixture.close()));
    this.activeFixtures.clear();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.reset();
    const server = this.server;
    this.server = null;
    if (!server) return;
    const stopped = new Promise<void>((resolve, reject) => {
      server.close((error) => (error && (error as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING' ? reject(error) : resolve()));
    });
    server.closeAllConnections();
    await stopped;
  }

  private popMatchingTurn(body: FixtureRequest): { id: string; spec: E2EModelEnqueueRequest } | null {
    if (this.queue.length === 0) return null;
    const lastUser = Array.isArray(body.messages) ? extractLastUserText(body.messages) : undefined;

    const matchedIndex = this.queue.findIndex((entry) => {
      const matcher = entry.spec.match;
      if (!matcher) return false;
      if (matcher.model !== undefined && matcher.model !== body.model) return false;
      if (matcher.lastUserMessage !== undefined && matcher.lastUserMessage !== lastUser) return false;
      return true;
    });
    if (matchedIndex >= 0) {
      return this.queue.splice(matchedIndex, 1)[0] ?? null;
    }

    const fifoIndex = this.queue.findIndex((entry) => !entry.spec.match);
    if (fifoIndex >= 0) {
      return this.queue.splice(fifoIndex, 1)[0] ?? null;
    }
    return null;
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    const sendJson = (status: number, body: unknown) => {
      if (res.headersSent) return;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    try {
      if (req.method === 'GET' && pathname === '/v1/models') {
        await this.handleModelsDiscovery(res);
        return;
      }

      if (req.method !== 'POST' || pathname !== '/v1/chat/completions') {
        sendJson(409, { error: { message: `FIXTURE_UNEXPECTED_ROUTE ${req.method} ${pathname}`, type: 'fixture_unexpected_request' } });
        return;
      }

      const rawBody = await readRawBody(req);
      let body: FixtureRequest;
      try {
        body = JSON.parse(rawBody.toString('utf8')) as FixtureRequest;
      } catch {
        sendJson(400, { error: { message: 'FIXTURE_INVALID_JSON', type: 'fixture_invalid_request' } });
        return;
      }

      const queued = this.popMatchingTurn(body);
      if (!queued) {
        sendJson(409, {
          error: {
            message: 'FIXTURE_QUEUE_EMPTY: no scripted model response enqueued for request',
            type: 'fixture_unexpected_request',
          },
        });
        return;
      }

      const { id: turnId, spec } = queued;
      const expectedModel = spec.model ?? String(body.model ?? 'e2e-model');
      const error = normalizeError(spec);
      const chunks = error ? undefined : normalizeChunks(spec, turnId);

      const scenario: ModelScenario = {
        id: `e2e-${turnId}`,
        model: expectedModel,
        turns: [
          {
            id: turnId,
            expect: {
              model: expectedModel,
              ...(spec.lastUserMessage !== undefined ? { lastUserMessage: spec.lastUserMessage } : {}),
              ...(spec.stream !== undefined ? { stream: spec.stream } : {}),
              ...(spec.toolNames !== undefined ? { toolNames: spec.toolNames } : {}),
              validate: (validatedReq) => {
                this.requests.push({
                  index: this.requests.length,
                  turnId,
                  timestamp: new Date().toISOString(),
                  method: req.method ?? 'POST',
                  path: pathname,
                  model: String(validatedReq.model ?? ''),
                  stream: Boolean(validatedReq.stream),
                  messages: Array.isArray(validatedReq.messages) ? validatedReq.messages : [],
                  tools: validatedReq.tools,
                  body: validatedReq,
                });
              },
            },
            chunks,
            finishReason: spec.finishReason,
            expectedOutcome: spec.expectedOutcome,
            usage: spec.usage,
            error,
          },
        ],
      };

      const fixture = await startModelFixture({ scenario });
      this.activeFixtures.add(fixture);
      for (const released of this.releasedBarriers) {
        fixture.releaseBarrier(released);
      }

      try {
        await this.proxyToFixture(fixture.baseUrl, '/chat/completions', req, res, rawBody);
      } finally {
        for (const event of fixture.events) {
          this.events.push({ ...event, sequence: this.events.length });
        }
        this.activeFixtures.delete(fixture);
        await fixture.close().catch(() => undefined);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (!res.headersSent) {
        sendJson(500, { error: { message: detail, type: 'fixture_hub_error' } });
      } else if (!res.writableEnded) {
        res.destroy();
      }
    }
  }

  private async handleModelsDiscovery(res: ServerResponse): Promise<void> {
    const modelIds = [...this.registeredModels];
    const primaryModel = modelIds[0] ?? 'e2e-model';
    const fixture = await startModelFixture({
      scenario: {
        id: `models-${++this.turnCounter}`,
        model: primaryModel,
        turns: [
          {
            id: 'models-placeholder',
            expect: { model: primaryModel, validate: () => undefined },
          },
        ],
      },
    });
    try {
      const response = await fetch(`${fixture.baseUrl}/models`);
      const payload = (await response.json()) as { object: 'list'; data: Array<{ id: string; object: string; created: number; owned_by: string }> };
      const existing = new Set(payload.data.map((entry) => entry.id));
      for (const id of modelIds) {
        if (!existing.has(id)) {
          payload.data.push({ id, object: 'model', created: 0, owned_by: 'fixture' });
        }
      }
      for (const event of fixture.events) {
        this.events.push({ ...event, sequence: this.events.length });
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    } finally {
      await fixture.close().catch(() => undefined);
    }
  }

  private proxyToFixture(
    fixtureBaseUrl: string,
    suffixPath: string,
    incomingReq: IncomingMessage,
    outgoingRes: ServerResponse,
    rawBody: Buffer,
  ): Promise<void> {
    const targetUrl = new URL(`${fixtureBaseUrl}${suffixPath}`);
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      const upstreamReq = httpRequest(
        {
          hostname: targetUrl.hostname,
          port: targetUrl.port,
          path: targetUrl.pathname + targetUrl.search,
          method: incomingReq.method ?? 'POST',
          headers: {
            'content-type': incomingReq.headers['content-type'] ?? 'application/json',
            'content-length': String(rawBody.length),
            accept: incomingReq.headers.accept ?? '*/*',
            ...(incomingReq.headers.authorization ? { authorization: incomingReq.headers.authorization } : {}),
          },
        },
        (upstreamRes) => {
          const statusCode = upstreamRes.statusCode ?? 200;
          const headers: Record<string, string | string[]> = {};
          for (const [key, value] of Object.entries(upstreamRes.headers)) {
            if (value !== undefined && key.toLowerCase() !== 'transfer-encoding') {
              headers[key] = value;
            }
          }
          if (!outgoingRes.headersSent) {
            outgoingRes.writeHead(statusCode, headers);
            if (String(headers['content-type'] ?? '').includes('text/event-stream')) {
              outgoingRes.flushHeaders();
            }
          }

          upstreamRes.on('data', (chunk) => {
            if (!outgoingRes.destroyed && !outgoingRes.writableEnded) {
              outgoingRes.write(chunk);
            }
          });
          upstreamRes.on('end', () => {
            if (!outgoingRes.destroyed && !outgoingRes.writableEnded) {
              outgoingRes.end();
            }
            finish();
          });
          upstreamRes.on('error', () => {
            if (!outgoingRes.destroyed && !outgoingRes.writableEnded) {
              outgoingRes.destroy();
            }
            finish();
          });
          upstreamRes.on('close', () => {
            if (!outgoingRes.writableEnded && !outgoingRes.destroyed) {
              outgoingRes.destroy();
            }
            finish();
          });
        },
      );

      const abortUpstream = () => {
        if (!outgoingRes.writableFinished) {
          upstreamReq.destroy();
          finish();
        }
      };

      outgoingRes.once('close', abortUpstream);
      incomingReq.once('aborted', abortUpstream);
      upstreamReq.once('error', () => {
        if (!outgoingRes.headersSent) {
          outgoingRes.writeHead(502, { 'content-type': 'application/json' });
          outgoingRes.end(JSON.stringify({ error: { message: 'FIXTURE_UPSTREAM_FAILED', type: 'fixture_hub_error' } }));
        } else if (!outgoingRes.destroyed) {
          outgoingRes.destroy();
        }
        finish();
      });

      upstreamReq.end(rawBody);
    });
  }
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function quoteSqliteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function cleanUserAgentsHome(agentsHome: string): void {
  for (const relativeEntry of ['config.yaml', 'projects.yaml', '.env', '.env.example', 'agents', 'projects']) {
    rmSync(path.join(agentsHome, relativeEntry), { recursive: true, force: true });
  }
}

async function findAvailableLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const probe = createNetServer();
    probe.once('error', reject);
    probe.listen({ host: '127.0.0.1', port: 0 }, () => {
      const address = probe.address();
      probe.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else if (!address || typeof address === 'string') reject(new Error('E2E_PORT_PROBE_FAILED'));
        else resolve(address.port);
      });
    });
  });
}

function createTempProjectWorkspace(workspacesRoot: string, input: E2ESeedProjectInput): string {
  if (input.localFolderPath?.trim()) {
    mkdirSync(input.localFolderPath, { recursive: true });
    return realpathSync(input.localFolderPath);
  }
  mkdirSync(workspacesRoot, { recursive: true });
  const workspaceDir = realpathSync(mkdtempSync(path.join(workspacesRoot, 'project-')));
  if (input.files) {
    for (const [relativePath, content] of Object.entries(input.files)) {
      const normalized = relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
      const fullPath = path.resolve(workspaceDir, normalized);
      if (!fullPath.startsWith(`${workspaceDir}${path.sep}`)) {
        throw new Error(`Invalid seed file path outside workspace: ${relativePath}`);
      }
      mkdirSync(path.dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content, 'utf8');
    }
  }
  if (input.gitInit) {
    if (!input.files || Object.keys(input.files).length === 0) {
      writeFileSync(path.join(workspaceDir, 'README.md'), `# ${input.name}\n`, 'utf8');
    }
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Lilka E2E',
      GIT_AUTHOR_EMAIL: 'e2e@lilka.local',
      GIT_COMMITTER_NAME: 'Lilka E2E',
      GIT_COMMITTER_EMAIL: 'e2e@lilka.local',
    };
    execFileSync('git', ['init', '-b', 'main'], { cwd: workspaceDir, env: gitEnv, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Lilka E2E'], { cwd: workspaceDir, env: gitEnv, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'e2e@lilka.local'], { cwd: workspaceDir, env: gitEnv, stdio: 'ignore' });
    execFileSync('git', ['add', '-A'], { cwd: workspaceDir, env: gitEnv, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', input.initialCommitMessage ?? 'Initial E2E commit'], { cwd: workspaceDir, env: gitEnv, stdio: 'ignore' });
  }
  return workspaceDir;
}

export async function startUnifiedE2EServer(options: UnifiedE2EServerOptions = {}): Promise<UnifiedE2EServerHandle> {
  const tempRoot = realpathSync(mkdtempSync(path.join(tmpdir(), 'lilka-e2e-app-')));
  const dataDir = path.join(tempRoot, 'data');
  const databasePath = path.join(dataDir, 'lilka-e2e.sqlite');
  const agentsHome = path.join(tempRoot, 'agents-home');
  const viteCacheDir = path.join(tempRoot, 'vite-cache');
  const workspacesRoot = path.join(tempRoot, 'workspaces');
  const acpRoot = path.join(tempRoot, 'acp');
  const memoryUserRoot = path.join(tempRoot, 'memory', 'users');
  const memoryProjectRoot = path.join(tempRoot, 'memory', 'projects');

  for (const dir of [dataDir, agentsHome, viteCacheDir, workspacesRoot, acpRoot, memoryUserRoot, memoryProjectRoot]) {
    mkdirSync(dir, { recursive: true });
  }

  const managedEnvKeys = [
    'LILKA_DATA_DIR',
    'LILKA_DATABASE_PATH',
    'LILKA_AGENTS_HOME',
    'LILKA_RUNTIME_HEARTBEAT_FILE',
    'LILKA_MEMORY_USER_ROOT',
    'LILKA_MEMORY_PROJECT_ROOT',
    'LILKA_COMPACT_LOGS',
    'LILKA_LOG_LEVEL',
    'LILKA_DESKTOP_ENDPOINT_FILE',
    'LILKA_DISABLE_DEFAULT_HOOKS',
  ] as const;

  const previousEnv: Partial<Record<(typeof managedEnvKeys)[number], string | undefined>> = {};
  for (const key of managedEnvKeys) {
    previousEnv[key] = process.env[key];
  }

  process.env.LILKA_DATA_DIR = dataDir;
  process.env.LILKA_DATABASE_PATH = databasePath;
  process.env.LILKA_AGENTS_HOME = agentsHome;
  process.env.LILKA_RUNTIME_HEARTBEAT_FILE = path.join(dataDir, 'runtime-heartbeat.json');
  process.env.LILKA_MEMORY_USER_ROOT = memoryUserRoot;
  process.env.LILKA_MEMORY_PROJECT_ROOT = memoryProjectRoot;
  process.env.LILKA_COMPACT_LOGS = 'true';
  process.env.LILKA_LOG_LEVEL = options.logLevel ?? process.env.LILKA_E2E_LOG_LEVEL ?? 'warn';
  process.env.LILKA_DISABLE_DEFAULT_HOOKS = 'true';
  delete process.env.LILKA_DESKTOP_ENDPOINT_FILE;

  const modelHub = new ModelFixtureHub();
  const activeAcpEndpoints = new Set<ActiveAcpEndpoint>();
  const createdWorkspaces = new Set<string>();
  let app: NestFastifyApplication | null = null;
  let vite: ViteDevServer | null = null;
  let apiPort = 0;
  let vitePort = 0;
  let stopped = false;

  const restoreEnv = () => {
    for (const key of managedEnvKeys) {
      const original = previousEnv[key];
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    }
  };

  const cleanupTempWorkspaces = () => {
    for (const workspace of createdWorkspaces) {
      rmSync(workspace, { recursive: true, force: true });
    }
    createdWorkspaces.clear();
  };

  const stopActiveAcpEndpoints = async () => {
    await Promise.allSettled([...activeAcpEndpoints].map((endpoint) => endpoint.stop()));
    activeAcpEndpoints.clear();
  };

  const onProcessExit = () => {
    cleanupTempWorkspaces();
    rmSync(tempRoot, { recursive: true, force: true });
  };
  process.once('exit', onProcessExit);

  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    process.removeListener('exit', onProcessExit);
    try {
      if (vite) {
        await vite.close().catch(() => undefined);
        vite = null;
      }
      await stopActiveAcpEndpoints();
      if (app) {
        await app.close().catch(() => undefined);
        app = null;
      }
      await modelHub.close().catch(() => undefined);
    } finally {
      cleanupTempWorkspaces();
      rmSync(tempRoot, { recursive: true, force: true });
      restoreEnv();
    }
  };

  try {
    await modelHub.start();

    // Dynamic imports AFTER isolated env vars are applied so AppModule's LogModule
    // and data/agent directory helpers bind exclusively to the isolated temp paths.
    const [
      { AppRouterHost },
      { DataSource },
      { CreateNestAppHelper },
      { installHttpOwnership },
      { isAllowedLocalHost, isAllowedLocalOrigin },
      { attachLocalSubscriptions },
      { serializeDataSourceWrite },
      { AppModule },
      { LilkaBootstrapOrchestrator },
      { DesktopTrpcContext },
      { GetOrCreateDefaultUserSettingsUseCase },
      { UpdateUserSettingsUseCase },
      { CreateProviderUseCase },
      { UpdateProviderUseCase },
      { ProvidersSeed },
      { LilkaFreeSeed },
      { CreateModelUseCase },
      { CreateProjectUseCase },
      { LinkAgentToProjectUseCase },
      { LinkAgencyToProjectUseCase },
      { CreateAgentUseCase },
      { QueryAgentsUseCase },
      { UpdateAgentUseCase },
      { GlobalDefaultAgentSeed },
      { CreateAgencyUseCase },
      { CreateStepUseCase },
      { AgencyFinalStepService },
      { CreateAcpProviderUseCase },
      { LILKAGENT_NAME },
      { AgentScopeType },
      { AgentType },
      { OutputFormat },
    ] = await Promise.all([
      import('nestjs-trpc'),
      import('typeorm'),
      import('@/server/shared/helpers/create-nest-app.helper.js'),
      import('@/server/shared/helpers/http/install-http-ownership.js'),
      import('@/server/shared/helpers/http/local-origin-policy.js'),
      import('@/server/shared/helpers/http/local-subscriptions.js'),
      import('@/server/shared/helpers/sqlite-write-coordinator.helper.js'),
      import('@/server/lilka/app.module.js'),
      import('@/server/lilka/bootstrap/lilka-bootstrap.orchestrator.js'),
      import('@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context.js'),
      import('@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case.js'),
      import('@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case.js'),
      import('@/server/lilka/providers/domain/use-cases/create-provider.use-case.js'),
      import('@/server/lilka/providers/domain/use-cases/update-provider.use-case.js'),
      import('@/server/lilka/providers/outbound/seed/provider.seed.js'),
      import('@/server/lilka/providers/outbound/seed/lilka-free.seed.js'),
      import('@/server/lilka/models/domain/use-cases/create-model.use-case.js'),
      import('@/server/lilka/projects/domain/use-cases/create-project.use-case.js'),
      import('@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case.js'),
      import('@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case.js'),
      import('@/server/lilka/agents/domain/use-cases/create-agent.use-case.js'),
      import('@/server/lilka/agents/domain/use-cases/query-agents.use-case.js'),
      import('@/server/lilka/agents/domain/use-cases/update-agent.use-case.js'),
      import('@/server/lilka/agents/outbound/seed/global-default-agent.seed.js'),
      import('@/server/lilka/agencies/domain/use-cases/create-agency.use-case.js'),
      import('@/server/lilka/steps/domain/use-cases/create-step.use-case.js'),
      import('@/server/lilka/steps/domain/services/agency-final-step.service.js'),
      import('@/server/lilka/acps/domain/use-cases/create-acp-provider.use-case.js'),
      import('@/server/shared/constants/lilkagent.constants.js'),
      import('@/server/shared/enums/agents/agent-scope-type.enum.js'),
      import('@/server/shared/enums/agents/agent-type.enum.js'),
      import('@/server/shared/enums/system/output-format.enum.js'),
    ]);

    const nestApp: NestFastifyApplication = await CreateNestAppHelper.create(AppModule, {
      cors: {
        origin: (origin, callback) => callback(null, isAllowedLocalOrigin(origin)),
        credentials: true,
      },
    });
    app = nestApp;
    const fastify = nestApp.getHttpAdapter().getInstance();
    fastify.addHook('onRequest', async (request, reply) => {
      if (!isAllowedLocalHost(request.headers.host)) {
        await reply.code(403).send({ error: 'FORBIDDEN_HOST' });
      }
    });
    installHttpOwnership(fastify);

    const seedState = async (payload: E2ESeedRequest = {}): Promise<E2ESeedResponse> => {
      const dataSource = nestApp.get(DataSource);
      const response: E2ESeedResponse = {
        ok: true,
        modelBaseUrl: modelHub.baseUrl,
        models: [],
        agents: [],
        lines: [],
      };

      // 1. User Settings
      const defaultSettings = await nestApp.get(GetOrCreateDefaultUserSettingsUseCase).execute();
      if (payload.userSettings) {
        const { onboardingCompleted, ...settingsPatch } = payload.userSettings;
        const updated =
          Object.keys(settingsPatch).length > 0
            ? await nestApp.get(UpdateUserSettingsUseCase).execute({
                id: defaultSettings.id,
                ...settingsPatch,
              })
            : defaultSettings;
        if (onboardingCompleted !== undefined) {
          await dataSource.getRepository('UserSettingsEntity').update(defaultSettings.id, { onboardingCompleted });
        }
        const finalSettings = updated ?? defaultSettings;
        response.userSettings = {
          id: finalSettings.id,
          interfaceLanguage: finalSettings.interfaceLanguage,
          onboardingCompleted: onboardingCompleted ?? finalSettings.onboardingCompleted,
        };
      } else {
        response.userSettings = {
          id: defaultSettings.id,
          interfaceLanguage: defaultSettings.interfaceLanguage,
          onboardingCompleted: defaultSettings.onboardingCompleted,
        };
      }

      // 2. Provider + Models (pointing at real loopback model-http server)
      let primaryModelId: string | undefined;
      const modelIdByName = new Map<string, string>();
      if (payload.provider) {
        const providerName = payload.provider.name?.trim() || 'e2e-fixture';
        const targetBaseUrl = payload.provider.baseUrl?.trim() || modelHub.baseUrl;
        const targetApiKey = payload.provider.apiKey ?? 'fixture-only';
        const providerRepo = dataSource.getRepository('ProviderEntity');
        const existingProvider = (await providerRepo.findOne({ where: { name: providerName } })) as { id: string; name: string; baseUrl: string } | null;

        let provider: { id: string; name: string; baseUrl: string };
        if (existingProvider) {
          const updated = await nestApp.get(UpdateProviderUseCase).execute({
            id: existingProvider.id,
            baseUrl: targetBaseUrl,
            apiKey: targetApiKey,
          });
          provider = updated ?? { ...existingProvider, baseUrl: targetBaseUrl };
        } else {
          provider = await nestApp.get(CreateProviderUseCase).execute({
            name: providerName,
            baseUrl: targetBaseUrl,
            apiKey: targetApiKey,
          });
        }
        response.provider = { id: provider.id, name: provider.name, baseUrl: provider.baseUrl };

        const requestedModels: E2ESeedModelInput[] =
          payload.provider.models && payload.provider.models.length > 0
            ? payload.provider.models
            : [{ name: payload.provider.modelName?.trim() || 'e2e-model', supportsTools: true, supportsStreaming: true }];

        const modelRepo = dataSource.getRepository('ModelEntity');
        for (const modelInput of requestedModels) {
          const existingModel = (await modelRepo.findOne({
            where: { name: modelInput.name, provider: { id: provider.id } },
            relations: { provider: true },
          })) as { id: string; name: string } | null;
          const model =
            existingModel ??
            (await nestApp.get(CreateModelUseCase).execute({
              providerId: provider.id,
              name: modelInput.name,
              interactionKind: modelInput.interactionKind ?? 'generative',
              supportsTools: modelInput.supportsTools ?? true,
              supportsStreaming: modelInput.supportsStreaming ?? true,
              ...(modelInput.contextWindow !== undefined ? { contextWindow: modelInput.contextWindow } : {}),
            }));
          response.models.push({ id: model.id, name: model.name, providerId: provider.id });
          modelIdByName.set(model.name, model.id);
          primaryModelId ??= model.id;
        }
        modelHub.registerModels(requestedModels.map((item) => item.name));

        if (primaryModelId && payload.configureGlobalLilkagent !== false) {
          const allAgents = await nestApp.get(QueryAgentsUseCase).execute();
          const globalLilkagent = allAgents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase() && !agent.scopeProjectId);
          if (globalLilkagent?.id) {
            await nestApp.get(UpdateAgentUseCase).execute(
              globalLilkagent.id,
              {
                executionSequence: [{ type: 'model', id: primaryModelId as never }],
              },
              { nativeIdentityMigration: true },
            );
          }
        }
      }

      // 3. ACP Provider (pointing at test/fixtures/acp/entry.mjs)
      let seededAcpProviderId: string | undefined;
      if (payload.acpProvider) {
        let command = payload.acpProvider.command?.trim() || process.execPath;
        let args = payload.acpProvider.args ?? [acpFixtureEntry];
        if (payload.acpProvider.scenario) {
          const scenarioDir = realpathSync(mkdtempSync(path.join(acpRoot, 'acp-')));
          const endpoint = await createAcpFixtureEndpoint({
            scenario: payload.acpProvider.scenario as never,
            directory: scenarioDir,
            execPath: command,
          });
          activeAcpEndpoints.add(endpoint);
          command = endpoint.command;
          args = endpoint.args;
        }
        const acpProvider = await nestApp.get(CreateAcpProviderUseCase).execute({
          name: payload.acpProvider.name?.trim() || 'E2E ACP Fixture',
          command,
          args,
          ...(payload.acpProvider.envData ? { envData: payload.acpProvider.envData } : {}),
        });
        seededAcpProviderId = acpProvider.id;
        response.acpProvider = {
          id: acpProvider.id,
          name: acpProvider.name,
          command: acpProvider.command,
          args: acpProvider.args ?? [],
        };
      }

      // 4. Project (with real temp workspace dir + optional files & git init)
      let seededProjectId: string | undefined;
      if (payload.project) {
        const workspaceDir = createTempProjectWorkspace(workspacesRoot, payload.project);
        if (!payload.project.localFolderPath) {
          createdWorkspaces.add(workspaceDir);
        }
        const [project, error] = await nestApp.get(CreateProjectUseCase).execute(
          {
            name: payload.project.name,
            description: payload.project.description,
            localFolderPath: workspaceDir,
          },
          defaultSettings.id,
        );
        if (error || !project) {
          throw new Error(error?.message ?? 'Failed to create seeded project');
        }
        seededProjectId = project.id;
        response.project = {
          id: project.id,
          name: project.name,
          localFolderPath: project.localFolderPath ?? workspaceDir,
        };

        // Configure the project's default lilkagent with the seeded model when available.
        if (primaryModelId) {
          const projectAgents = (await nestApp.get(QueryAgentsUseCase).execute()).filter((agent) => agent.scopeProjectId === project.id);
          const projectDefaultAgent = projectAgents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase());
          if (projectDefaultAgent?.id) {
            await nestApp.get(UpdateAgentUseCase).execute(
              projectDefaultAgent.id,
              {
                executionSequence: [{ type: 'model', id: primaryModelId as never }],
              },
              { nativeIdentityMigration: true },
            );
          }
        }
      }

      // 5. Agents
      const agentInputs: E2ESeedAgentInput[] = [...(payload.agent ? [payload.agent] : []), ...(payload.agents ?? [])];
      const agentIdByName = new Map<string, string>();
      for (const agentInput of agentInputs) {
        const targetProjectId =
          agentInput.projectId === 'seeded' ? (seededProjectId ?? null) : agentInput.projectId === undefined ? (seededProjectId ?? null) : agentInput.projectId;
        const resolvedModelId = agentInput.modelId ?? (agentInput.modelName ? modelIdByName.get(agentInput.modelName) : undefined) ?? primaryModelId;
        const isAcp = agentInput.type === 'acp' || Boolean(agentInput.acpProviderId);
        const resolvedAcpProviderId = agentInput.acpProviderId ?? (isAcp ? seededAcpProviderId : undefined);

        const createdAgent = await nestApp.get(CreateAgentUseCase).execute({
          name: agentInput.name,
          description: agentInput.description ?? `E2E agent: ${agentInput.name}`,
          systemPrompt: agentInput.systemPrompt ?? `You are ${agentInput.name}.`,
          ...(agentInput.temperature !== undefined ? { temperature: agentInput.temperature } : {}),
          ...(targetProjectId
            ? { scopeType: AgentScopeType.PROJECT, scopeProjectId: targetProjectId as never }
            : { scopeType: AgentScopeType.GLOBAL, scopeProjectId: null }),
          ...(isAcp && resolvedAcpProviderId
            ? {
                type: AgentType.ACP,
                acpProviderId: resolvedAcpProviderId,
                executionSequence: [{ type: 'acp', id: resolvedAcpProviderId as never }],
              }
            : resolvedModelId
              ? {
                  type: AgentType.INTERNAL,
                  modelId: resolvedModelId,
                  executionSequence: [{ type: 'model', id: resolvedModelId as never }],
                }
              : {}),
        });

        if (targetProjectId && agentInput.linkToProject !== false) {
          await nestApp
            .get(LinkAgentToProjectUseCase)
            .execute({ projectId: targetProjectId as never, agentId: createdAgent.id as never })
            .catch(() => undefined);
        }

        agentIdByName.set(createdAgent.name, createdAgent.id);
        response.agents.push({
          id: createdAgent.id,
          name: createdAgent.name,
          type: createdAgent.type,
          scopeProjectId: createdAgent.scopeProjectId ?? null,
        });
      }

      // 6. Lines & Stations (Agencies + Steps)
      const lineInputs: E2ESeedLineInput[] = [...(payload.line ? [payload.line] : []), ...(payload.lines ?? [])];
      const stepRepo = dataSource.getRepository('StepEntity');
      for (const lineInput of lineInputs) {
        const targetProjectId =
          lineInput.projectId === 'seeded' ? (seededProjectId ?? null) : lineInput.projectId === undefined ? (seededProjectId ?? null) : lineInput.projectId;

        const agency = await nestApp.get(CreateAgencyUseCase).execute({
          name: lineInput.name,
          description: lineInput.description ?? `E2E line: ${lineInput.name}`,
          outputFormat: (lineInput.outputFormat ?? OutputFormat.MD) as (typeof OutputFormat)[keyof typeof OutputFormat],
          projectId: (targetProjectId ?? null) as never,
        });

        if (targetProjectId) {
          await nestApp
            .get(LinkAgencyToProjectUseCase)
            .execute({ projectId: targetProjectId as never, agencyId: agency.id as never })
            .catch(() => undefined);
        }

        const { finalStep, failStep } = await nestApp.get(AgencyFinalStepService).ensureTerminalSteps(agency.id as never);
        const stepIds: Record<string, string> = {
          [finalStep.name]: finalStep.id,
          Completed: finalStep.id,
          Finalizado: finalStep.id,
          final: finalStep.id,
          [failStep.name]: failStep.id,
          Failed: failStep.id,
          Falhou: failStep.id,
          fail: failStep.id,
        };

        const resolveAgentId = (name?: string, id?: string): string | undefined => id ?? (name ? agentIdByName.get(name) : undefined);

        for (const stepInput of lineInput.steps) {
          const step = await nestApp.get(CreateStepUseCase).execute({
            agencyId: agency.id as never,
            name: stepInput.name,
            description: stepInput.description,
            agentId: resolveAgentId(stepInput.agentName, stepInput.agentId) as never,
            maxRetries: stepInput.maxRetries ?? 3,
            numberOfReexecutions: stepInput.numberOfReexecutions,
          });
          stepIds[stepInput.name] = step.id;
        }

        for (let index = 0; index < lineInput.steps.length; index++) {
          const stepInput = lineInput.steps[index]!;
          const currentStepId = stepIds[stepInput.name]!;
          if (stepInput.parentStepName && stepIds[stepInput.parentStepName]) {
            await stepRepo.update(currentStepId, { parentId: stepIds[stepInput.parentStepName] });
          }
          if (stepInput.stepKind) {
            await stepRepo.update(currentStepId, { stepKind: stepInput.stepKind });
          }

          const nextNames =
            stepInput.allowedNextStepNames !== undefined
              ? stepInput.allowedNextStepNames
              : index < lineInput.steps.length - 1
                ? [lineInput.steps[index + 1]!.name]
                : [finalStep.name];
          const allowedNextStepIds = nextNames.map((name) => stepIds[name]).filter((id): id is string => Boolean(id));
          if (allowedNextStepIds.length > 0) {
            await stepRepo.update(currentStepId, { allowedNextStepIds });
          }

          if (stepInput.parallelChildren?.length) {
            for (const child of stepInput.parallelChildren) {
              const childStep = await nestApp.get(CreateStepUseCase).execute({
                agencyId: agency.id as never,
                name: child.name,
                description: child.description,
                agentId: resolveAgentId(child.agentName, child.agentId) as never,
                maxRetries: 3,
                parentId: currentStepId as never,
              });
              stepIds[child.name] = childStep.id;
            }
          }
        }

        const lineResult: E2ESeedLineResult = {
          id: agency.id,
          name: agency.name,
          stepIds,
          finalStepId: finalStep.id,
          failStepId: failStep.id,
        };
        response.lines.push(lineResult);
        if (!response.line) response.line = lineResult;
      }

      return response;
    };

    const resetState = async (requestBody?: E2EResetRequest) => {
      await stopActiveAcpEndpoints();
      await modelHub.reset();
      cleanupTempWorkspaces();
      cleanUserAgentsHome(agentsHome);

      const dataSource = nestApp.get(DataSource);
      await serializeDataSourceWrite(dataSource, async () => {
        const queryRunner = dataSource.createQueryRunner();
        await queryRunner.connect();
        try {
          await queryRunner.query('PRAGMA foreign_keys = OFF');
          const prioritizedTables = ['trace_event_entity', 'execution_model_call_entity', 'execution_trace_entity'];
          const orderedMetadatas = [...dataSource.entityMetadatas].sort((left, right) => {
            const leftIdx = prioritizedTables.indexOf(left.tableName);
            const rightIdx = prioritizedTables.indexOf(right.tableName);
            if (leftIdx !== -1 || rightIdx !== -1) {
              if (leftIdx === -1) return 1;
              if (rightIdx === -1) return -1;
              return leftIdx - rightIdx;
            }
            return 0;
          });
          for (const metadata of orderedMetadatas) {
            if (metadata.tableType !== 'regular') continue;
            if (metadata.tableName === 'diagnostic_storage_budget') continue;
            const table = quoteSqliteIdentifier(metadata.tableName);
            if (PRESERVED_ENTITY_NAMES.has(metadata.name)) {
              if (metadata.name === 'SkillEntity') {
                await queryRunner.query(`DELETE FROM ${table} WHERE "installationOrigin" IS NULL OR "installationOrigin" != 'system'`).catch(() => undefined);
              } else if (metadata.name === 'SkillFileEntity') {
                await queryRunner
                  .query(`DELETE FROM ${table} WHERE "skillId" NOT IN (SELECT "id" FROM "skill_entity" WHERE "installationOrigin" = 'system')`)
                  .catch(() => undefined);
              } else if (metadata.name === 'ToolEntity') {
                await queryRunner.query(`DELETE FROM ${table} WHERE "kind" IS NULL OR "kind" != 'builtin'`).catch(() => undefined);
              }
              continue;
            }
            await queryRunner.query(`DELETE FROM ${table}`);
          }
        } finally {
          await queryRunner.query('PRAGMA foreign_keys = ON').catch(() => undefined);
          await queryRunner.release();
        }
      });

      // Reset UserSettingsEntity to clean default values while preserving its row ID.
      const defaultSettings = await nestApp.get(GetOrCreateDefaultUserSettingsUseCase).execute();
      await nestApp.get(UpdateUserSettingsUseCase).execute({
        id: defaultSettings.id,
        activeAccountId: null,
        activeAccountName: null,
        localDisplayName: null,
        interfaceLanguage: 'en',
        defaultTemperature: 0.7,
        defaultTimeout: 120000,
        chatTitleEnabled: true,
        taskTitleEnabled: true,
        resumeInterruptedTasks: true,
        contextWindowCapTokens: null,
        transcriptionModelId: null,
        transcriptionCredentialId: null,
        embeddingModelId: null,
        embeddingCredentialId: null,
      });
      await dataSource.getRepository('UserSettingsEntity').update(defaultSettings.id, { onboardingCompleted: false });

      // Re-seed local canonical catalog rows (fast local SQLite only, no external HTTP).
      await nestApp.get(LilkaFreeSeed).seed();
      await nestApp.get(ProvidersSeed).seed();
      await nestApp.get(GlobalDefaultAgentSeed).runBootstrap();

      const seeded = requestBody?.seed ? await seedState(requestBody.seed) : undefined;
      return { ok: true as const, ...(seeded ? { seeded } : {}) };
    };

    // Register lightweight Fastify control routes strictly under `/__e2e/*`.
    fastify.get(
      '/__e2e/health',
      async (): Promise<E2EHealthResponse> => ({
        ok: true,
        apiPort,
        vitePort,
        modelBaseUrl: modelHub.baseUrl,
        dataDir,
        databasePath,
        agentsHome,
      }),
    );

    fastify.post('/__e2e/reset', async (req, reply) => {
      try {
        const body = (req.body ?? {}) as E2EResetRequest;
        const result = await resetState(body);
        return reply.code(200).send(result);
      } catch (error) {
        return reply.code(500).send({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    fastify.post('/__e2e/seed', async (req, reply) => {
      try {
        const body = (req.body ?? {}) as E2ESeedRequest;
        const result = await seedState(body);
        return reply.code(200).send(result);
      } catch (error) {
        return reply.code(500).send({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    fastify.post('/__e2e/model/enqueue', async (req, reply) => {
      try {
        const body = (req.body ?? {}) as E2EModelEnqueueRequest | E2EModelEnqueueBatchRequest;
        const turns = 'turns' in body && Array.isArray(body.turns) ? body.turns : [body as E2EModelEnqueueRequest];
        const result = modelHub.enqueue(turns);
        return reply.code(200).send({ ok: true, ...result });
      } catch (error) {
        return reply.code(400).send({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });

    fastify.post('/__e2e/model/release', async (req, reply) => {
      const body = (req.body ?? {}) as { barrierId?: string; barrier?: string };
      const barrierId = body.barrierId ?? body.barrier;
      if (!barrierId?.trim()) {
        return reply.code(400).send({ ok: false, error: 'barrierId is required' });
      }
      const result = modelHub.release(barrierId.trim());
      return reply.code(200).send({ ok: true, ...result });
    });

    fastify.get('/__e2e/model/requests', async () => modelHub.getRequests());

    await nestApp.init();

    const subscriptions = attachLocalSubscriptions(nestApp.getHttpServer(), nestApp.get(AppRouterHost).appRouter, () =>
      nestApp.get(DesktopTrpcContext).create(),
    );
    fastify.addHook('preClose', async () => subscriptions.close());

    const requestedApiPort = options.apiPort ?? 0;
    await nestApp.listen(requestedApiPort, '127.0.0.1');

    const address = nestApp.getHttpServer().address();
    apiPort = typeof address === 'object' && address ? address.port : requestedApiPort;

    // Ensure post-listen deferred bootstrap (themes, icons, default lilkagent, skills, tools)
    // settles before tests start hitting routes so `/health` reports `database: 'ready'`.
    await nestApp.get(LilkaBootstrapOrchestrator).runDeferredBootstrap();

    const apiBaseUrl = `http://127.0.0.1:${apiPort}`;
    const rawVitePort = options.vitePort ?? Number(process.env.LILKA_E2E_PORT ?? 5180);
    const requestedVitePort = rawVitePort === 0 ? await findAvailableLoopbackPort() : rawVitePort;
    const reactPlugin = (await import('@vitejs/plugin-react')).default;

    vite = await createViteServer({
      appType: 'spa',
      root: CLIENT_ROOT,
      configFile: false,
      cacheDir: viteCacheDir,
      logLevel: 'warn',
      plugins: [reactPlugin()],
      resolve: {
        alias: {
          '@': path.resolve(REPO_ROOT, 'src'),
          '@brand': path.resolve(REPO_ROOT, 'src/assets/brand'),
          '@client': path.resolve(REPO_ROOT, 'src/client'),
          '@server': path.resolve(REPO_ROOT, 'src/server'),
          '@shared': path.resolve(REPO_ROOT, 'src/server/shared'),
        },
      },
      server: {
        host: '127.0.0.1',
        port: requestedVitePort,
        strictPort: true,
        proxy: {
          '/trpc': {
            ws: true,
            target: apiBaseUrl,
            changeOrigin: true,
            timeout: 0,
            proxyTimeout: 0,
            configure: (proxy) => {
              proxy.on('proxyRes', (proxyRes) => {
                if (proxyRes.headers['content-type']?.includes('text/event-stream')) {
                  proxyRes.headers['cache-control'] = 'no-cache';
                  proxyRes.headers['x-accel-buffering'] = 'no';
                }
              });
            },
          },
          '/api': { target: apiBaseUrl, changeOrigin: true },
          '/health': { target: apiBaseUrl, changeOrigin: true },
          '/__e2e': { target: apiBaseUrl, changeOrigin: true },
        },
      },
      optimizeDeps: {
        exclude: ['monaco-editor'],
      },
    });

    await vite.listen();
    const viteAddress = vite.httpServer?.address();
    vitePort = typeof viteAddress === 'object' && viteAddress ? viteAddress.port : requestedVitePort;

    return {
      apiPort,
      vitePort,
      apiBaseUrl,
      viteBaseUrl: `http://127.0.0.1:${vitePort}`,
      modelBaseUrl: modelHub.baseUrl,
      dataDir,
      databasePath,
      agentsHome,
      stop,
    };
  } catch (error) {
    await stop().catch(() => undefined);
    throw error;
  }
}

function installOrphanAncestorGuard(onOrphaned: () => Promise<void>, intervalMs = 5_000): () => void {
  const ancestors: number[] = [];
  let pid = process.ppid;
  for (let depth = 0; depth < 12 && pid > 1; depth++) {
    ancestors.push(pid);
    try {
      const output = execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim();
      const parent = Number.parseInt(output, 10);
      if (Number.isNaN(parent)) break;
      pid = parent;
    } catch {
      break;
    }
  }
  if (ancestors.length === 0) return () => undefined;

  let shuttingDown = false;
  const timer = setInterval(() => {
    if (shuttingDown) return;
    const missing = ancestors.find((candidate) => {
      try {
        process.kill(candidate, 0);
        return false;
      } catch {
        return true;
      }
    });
    if (missing !== undefined) {
      shuttingDown = true;
      clearInterval(timer);
      console.error(`[e2e-app-server] ancestor process ${missing} is gone; tearing down.`);
      void onOrphaned().finally(() => process.exit(1));
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

async function runCli(): Promise<void> {
  const handle = await startUnifiedE2EServer();
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearOrphanGuard();
    console.info(JSON.stringify({ event: 'lilka-e2e-server-stopping', signal, pid: process.pid }));
    await handle.stop();
    process.exit(0);
  };

  const clearOrphanGuard = installOrphanAncestorGuard(async () => {
    await handle.stop();
  });

  // Replace Vite's built-in SIGINT/SIGTERM listeners so our unified shutdown owns
  // closing Vite, WebSockets, NestJS, model-http, and removing temp directories.
  process.removeAllListeners('SIGINT');
  process.removeAllListeners('SIGTERM');
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  console.info(
    JSON.stringify({
      event: 'lilka-e2e-server-ready',
      viteBaseUrl: handle.viteBaseUrl,
      apiBaseUrl: handle.apiBaseUrl,
      modelBaseUrl: handle.modelBaseUrl,
      dataDir: handle.dataDir,
      pid: process.pid,
    }),
  );

  // Confirm no .server-url files were created and the temp dir exists.
  if (!existsSync(handle.dataDir)) {
    throw new Error(`E2E dataDir missing after boot (${randomUUID()})`);
  }
}

const isDirectCliExecution = Boolean(process.argv[1]) && path.resolve(process.argv[1]!) === __filename;

if (isDirectCliExecution) {
  runCli().catch((error) => {
    console.error('[e2e-app-server] failed to start:', error instanceof Error ? error.stack || error.message : String(error));
    process.exit(1);
  });
}
