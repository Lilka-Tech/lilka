import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { buildDotAgentsPreloadSource, DOTAGENTS_DIR, resolveDotAgentsSdkEntrypoint } from '@/server/shared/dotagents';
import { parseEnvFile } from '@/server/shared/dotagents/dotagents-user-config.schema';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import type { DotAgentsContext } from '@/shared/dotagents-sdk';

export type DotAgentsScriptInvocation = {
  /** Absolute path to an existing TS tool file on disk (preferred for TS-first tools). */
  modulePath?: string;
  /** Ephemeral files map when executing unsaved/in-memory tool source. */
  files?: Record<string, string>;
  entrypoint?: string;
  args: unknown;
  /** Full host DotAgentsContext; model/multimodal clients are bridged over authenticated local RPC. */
  dotAgentsContext?: DotAgentsContext<Record<string, unknown>>;
  /** Plain JSON fallback metadata when no full DotAgentsContext is supplied (isolated tests). */
  context?: Record<string, unknown>;
  timeoutMs?: number;
  maxOutputBytes?: number;
  abortSignal?: AbortSignal;
  /** Environment variables the tool explicitly declares it needs (never secrets by default). */
  env?: string[];
};

const DEFAULT_TIMEOUT_MS = 300_000;
const MAX_TIMEOUT_MS = 1_800_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_048_576;
const RUNNER_FILE = '__lilka_runner__.ts';
const PRELOAD_FILE = '__lilka_preload__.ts';
const STRUCTURED_ERROR_PREFIX = '__LILKA_TOOL_ERROR__:';

type ModelRpcTarget = 'model' | 'supportModel' | 'vision' | 'audioInput' | 'videoInput';

type RpcRequestBody =
  | { target: ModelRpcTarget; method: 'generateText' | 'generateObject'; params: Record<string, unknown> }
  | { target: 'decisions'; method: 'predicate' | 'choice' | 'score'; params: Record<string, unknown> }
  | { target: 'embeddings'; method: 'embed'; params: { input: string | string[] } }
  | { target: 'transcription'; method: 'transcribe'; params: Record<string, unknown> }
  | { target: 'image'; method: 'generate'; params: Record<string, unknown> }
  | { target: 'audio'; method: 'generateSpeech' | 'generateAudio'; params: Record<string, unknown> }
  | { target: 'video'; method: 'generate'; params: Record<string, unknown> };

/**
 * Executes a DotAgents TypeScript tool (`defineTool(...)`) in an ephemeral Bun
 * subprocess with `@dotagents/sdk` and `@agents/*` resolution via `--preload`.
 *
 * Host model capabilities (`ctx.model`, `ctx.supportModel`, `ctx.decisions`,
 * `ctx.embeddings`, `ctx.transcription`, `ctx.image`, `ctx.vision`, `ctx.audio`,
 * `ctx.audioInput`, `ctx.video`, `ctx.videoInput`) are bridged over a
 * per-invocation authenticated 127.0.0.1 RPC server so secrets never enter the
 * subprocess environment while keeping the exact same typed `DotAgentsContext`
 * contract as in-process tools.
 */
@Injectable()
export class DotAgentsScriptRunnerService {
  async execute(invocation: DotAgentsScriptInvocation): Promise<unknown> {
    const tempRoot = await mkdtemp(join(tmpdir(), 'lilka-dotagents-tool-'));
    let rpc: { url: string; token: string; stop: () => void } | null = null;
    try {
      const { targetModulePath, targetSource } = await this.materializeTargetModule(invocation, tempRoot);
      const ctx = invocation.dotAgentsContext;
      if (ctx && shouldStartContextRpc(ctx, targetSource)) {
        rpc = this.startContextRpcServer(ctx, invocation.abortSignal);
      }

      const userRoot = resolveDotAgentsUserRoot();
      const sdkEntrypoint = resolveDotAgentsSdkEntrypoint();
      const preloadPath = join(tempRoot, PRELOAD_FILE);
      await writeFile(preloadPath, buildDotAgentsPreloadSource({ userRoot, sdkEntrypoint }), { encoding: 'utf8', mode: 0o600 });

      const runnerPath = join(tempRoot, RUNNER_FILE);
      await writeFile(runnerPath, runnerSource(targetModulePath, sdkEntrypoint), { encoding: 'utf8', mode: 0o600 });

      const stdinPayload = {
        input: invocation.args ?? {},
        context: ctx ? buildStdinContextPayload(ctx) : (invocation.context ?? {}),
        rpc: rpc ? { url: rpc.url, token: rpc.token } : null,
      };

      const resolvedDeclaredEnv = await this.resolveDeclaredEnvValues(invocation, userRoot);
      return await this.spawn(runnerPath, preloadPath, stdinPayload, invocation, resolvedDeclaredEnv);
    } finally {
      rpc?.stop();
      await rm(tempRoot, { recursive: true, force: true });
    }
  }

  private async materializeTargetModule(
    invocation: DotAgentsScriptInvocation,
    tempRoot: string,
  ): Promise<{ targetModulePath: string; targetSource: string | null }> {
    if (invocation.modulePath) {
      const targetModulePath = resolve(invocation.modulePath);
      const targetSource = await readFile(targetModulePath, 'utf8').catch(() => null);
      return { targetModulePath, targetSource };
    }
    if (!invocation.entrypoint || !invocation.files?.[invocation.entrypoint]) {
      throw new BadRequestException(`Script entrypoint not found: ${invocation.entrypoint ?? '(missing)'}`);
    }
    for (const [name, content] of Object.entries(invocation.files)) {
      const target = resolve(tempRoot, name);
      if (!target.startsWith(`${resolve(tempRoot)}/`)) {
        throw new BadRequestException(`Script path escapes package: ${name}`);
      }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content, { encoding: 'utf8', mode: 0o600 });
    }
    return {
      targetModulePath: resolve(tempRoot, invocation.entrypoint),
      targetSource: invocation.files[invocation.entrypoint] ?? null,
    };
  }

  private startContextRpcServer(ctx: DotAgentsContext<Record<string, unknown>>, abortSignal?: AbortSignal): { url: string; token: string; stop: () => void } {
    const token = randomBytes(32).toString('hex');
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (request) => {
        if (request.method !== 'POST' || request.headers.get('authorization') !== `Bearer ${token}`) {
          return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401 });
        }
        try {
          const body = (await request.json()) as RpcRequestBody;
          const result = await this.handleRpc(ctx, body, abortSignal);
          return new Response(JSON.stringify({ ok: true, result }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        } catch (error) {
          return new Response(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
      },
    });
    return {
      url: `http://127.0.0.1:${server.port}`,
      token,
      stop: () => server.stop(true),
    };
  }

  private async handleRpc(ctx: DotAgentsContext<Record<string, unknown>>, body: RpcRequestBody, abortSignal?: AbortSignal): Promise<unknown> {
    if (body.target === 'model' || body.target === 'supportModel' || body.target === 'vision' || body.target === 'audioInput' || body.target === 'videoInput') {
      return await this.handleLanguageModelRpc(ctx, body, abortSignal);
    }
    if (body.target === 'decisions') {
      return await this.handleDecisionsRpc(ctx, body, abortSignal);
    }
    return await this.handleCapabilityRpc(ctx, body, abortSignal);
  }

  private async handleLanguageModelRpc(
    ctx: DotAgentsContext<Record<string, unknown>>,
    body: Extract<RpcRequestBody, { target: 'model' | 'supportModel' | 'vision' | 'audioInput' | 'videoInput' }>,
    abortSignal?: AbortSignal,
  ): Promise<unknown> {
    const client = ctx[body.target];
    if (!client) throw new Error(`DOTAGENTS_RPC_${body.target.toUpperCase()}_UNAVAILABLE`);
    if (body.method === 'generateText') {
      return await client.generateText({ ...body.params, signal: abortSignal } as Parameters<typeof client.generateText>[0]);
    }
    if (body.method === 'generateObject') {
      const schemaHint = typeof body.params.jsonSchema === 'object' ? JSON.stringify(body.params.jsonSchema) : '{}';
      const system = [
        typeof body.params.system === 'string' ? body.params.system : '',
        `Return ONLY valid JSON matching this JSON Schema (no markdown fences): ${schemaHint}`,
      ]
        .filter(Boolean)
        .join('\n\n');
      const textResult = await client.generateText({
        ...body.params,
        system,
        signal: abortSignal,
      } as Parameters<typeof client.generateText>[0]);
      const cleaned = textResult.text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      return {
        object: JSON.parse(cleaned),
        finishReason: textResult.finishReason,
        usage: textResult.usage,
      };
    }
    throw new Error('DOTAGENTS_RPC_METHOD_UNSUPPORTED');
  }

  private async handleDecisionsRpc(
    ctx: DotAgentsContext<Record<string, unknown>>,
    body: Extract<RpcRequestBody, { target: 'decisions' }>,
    abortSignal?: AbortSignal,
  ): Promise<unknown> {
    if (!ctx.decisions) throw new Error('DOTAGENTS_RPC_DECISIONS_UNAVAILABLE');
    if (body.method === 'predicate') {
      return await ctx.decisions.predicate({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.decisions.predicate>[0]);
    }
    if (body.method === 'choice') {
      return await ctx.decisions.choice({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.decisions.choice>[0]);
    }
    if (body.method === 'score') {
      return await ctx.decisions.score({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.decisions.score>[0]);
    }
    throw new Error('DOTAGENTS_RPC_METHOD_UNSUPPORTED');
  }

  private async handleCapabilityRpc(ctx: DotAgentsContext<Record<string, unknown>>, body: RpcRequestBody, abortSignal?: AbortSignal): Promise<unknown> {
    if (body.target === 'embeddings' && body.method === 'embed') {
      if (!ctx.embeddings) throw new Error('DOTAGENTS_RPC_EMBEDDINGS_UNAVAILABLE');
      return await ctx.embeddings.embed(body.params.input, { signal: abortSignal });
    }
    if (body.target === 'transcription' && body.method === 'transcribe') {
      if (!ctx.transcription) throw new Error('DOTAGENTS_RPC_TRANSCRIPTION_UNAVAILABLE');
      return await ctx.transcription.transcribe({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.transcription.transcribe>[0]);
    }
    if (body.target === 'image' && body.method === 'generate') {
      if (!ctx.image) throw new Error('DOTAGENTS_RPC_IMAGE_UNAVAILABLE');
      return await ctx.image.generate({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.image.generate>[0]);
    }
    if (body.target === 'audio' && body.method === 'generateSpeech') {
      if (!ctx.audio) throw new Error('DOTAGENTS_RPC_AUDIO_UNAVAILABLE');
      return await ctx.audio.generateSpeech({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.audio.generateSpeech>[0]);
    }
    if (body.target === 'audio' && body.method === 'generateAudio') {
      if (!ctx.audio) throw new Error('DOTAGENTS_RPC_AUDIO_UNAVAILABLE');
      return await ctx.audio.generateAudio({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.audio.generateAudio>[0]);
    }
    if (body.target === 'video' && body.method === 'generate') {
      if (!ctx.video) throw new Error('DOTAGENTS_RPC_VIDEO_UNAVAILABLE');
      return await ctx.video.generate({ ...body.params, signal: abortSignal } as Parameters<typeof ctx.video.generate>[0]);
    }
    throw new Error('DOTAGENTS_RPC_METHOD_UNSUPPORTED');
  }

  private async resolveDeclaredEnvValues(invocation: DotAgentsScriptInvocation, userRoot: string): Promise<Record<string, string>> {
    const declaredEnv = (invocation.env ?? []).filter((key) => /^[A-Z][A-Z0-9_]*$/.test(key));
    if (declaredEnv.length === 0) return {};

    const projectRoot = invocation.dotAgentsContext?.workspace.projectRoot?.trim();
    const [projectEnvSource, userEnvSource] = await Promise.all([
      projectRoot ? readFile(join(projectRoot, DOTAGENTS_DIR, '.env'), 'utf8').catch(() => '') : Promise.resolve(''),
      readFile(join(userRoot, '.env'), 'utf8').catch(() => ''),
    ]);
    const projectEnv = parseEnvFile(projectEnvSource);
    const userEnv = parseEnvFile(userEnvSource);

    const NonSecretRuntimeEnv = new Set(['LILKA_SEARXNG_BASE_URL', 'LILKA_WEB_SEARCH_PROVIDER']);
    const resolved: Record<string, string> = {};
    for (const key of declaredEnv) {
      const value = projectEnv.get(key) ?? userEnv.get(key) ?? (NonSecretRuntimeEnv.has(key) ? process.env[key] : undefined);
      if (value !== undefined && value !== '') {
        resolved[key] = value;
      }
    }
    return resolved;
  }

  private spawn(
    runnerPath: string,
    preloadPath: string,
    stdinPayload: Record<string, unknown>,
    invocation: DotAgentsScriptInvocation,
    resolvedDeclaredEnv: Record<string, string>,
  ): Promise<unknown> {
    return new Promise((resolvePromise, reject) => {
      if (invocation.abortSignal?.aborted) {
        reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_CANCELLED', message: 'Script execution was cancelled' }));
        return;
      }
      const timeoutMs = Math.min(Math.max(invocation.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS);
      const maxBytes = invocation.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
      const child = Bun.spawn([process.execPath, 'run', '--preload', preloadPath, runnerPath], {
        cwd: dirname(runnerPath),
        env: buildSandboxEnv(resolvedDeclaredEnv),
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
        ...(process.platform !== 'win32' ? { detached: true } : {}),
      });
      let stdout = '';
      let stderr = '';
      let exceeded = false;
      let timedOut = false;
      let abortKillTimer: ReturnType<typeof setTimeout> | undefined;

      const stdoutReader = child.stdout.getReader();
      const stderrReader = child.stderr.getReader();
      const cancelReaders = () => {
        void stdoutReader.cancel().catch(() => undefined);
        void stderrReader.cancel().catch(() => undefined);
      };
      const terminateChild = (signal: NodeJS.Signals) => {
        killSpawnedProcessTree(child, signal);
        cancelReaders();
      };

      const onLimitExceeded = () => {
        exceeded = true;
        terminateChild('SIGKILL');
      };

      const timer = setTimeout(() => {
        timedOut = true;
        terminateChild('SIGKILL');
      }, timeoutMs);
      const abort = () => {
        killSpawnedProcessTree(child, 'SIGTERM');
        abortKillTimer = setTimeout(() => terminateChild('SIGKILL'), 250);
        abortKillTimer.unref?.();
        cancelReaders();
      };
      invocation.abortSignal?.addEventListener('abort', abort, { once: true });

      void Promise.all([
        collectBoundedStream(stdoutReader, maxBytes, onLimitExceeded, (text) => {
          stdout += text;
        }),
        collectBoundedStream(stderrReader, maxBytes, onLimitExceeded, (text) => {
          stderr += text;
        }),
      ])
        .then(() => child.exited)
        .then((code) =>
          settleSpawnResult({ code, stdout, stderr, exceeded, timedOut, aborted: Boolean(invocation.abortSignal?.aborted), resolvePromise, reject }),
        )
        .catch(reject)
        .finally(() => {
          clearTimeout(timer);
          if (abortKillTimer) clearTimeout(abortKillTimer);
          invocation.abortSignal?.removeEventListener('abort', abort);
        });

      child.stdin.write(JSON.stringify(stdinPayload));
      child.stdin.end();
    });
  }
}

/**
 * Wraps the target TS module inside the sandbox subprocess, supporting
 * `defineTool(...)` default exports and exposing the bridged `DotAgentsContext`.
 */
function runnerSource(modulePath: string, sdkEntrypoint: string): string {
  return `import { isDefinedTool, toolInputToJsonSchema } from ${JSON.stringify(`dotagents:${resolve(sdkEntrypoint)}`)};
import * as mod from ${JSON.stringify(`dotagents:${resolve(modulePath)}`)};

const chunks: Uint8Array[] = [];
for await (const chunk of Bun.stdin.stream()) chunks.push(chunk);
const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');

async function callRpc(target: string, method: string, params: Record<string, unknown>) {
  if (!payload.rpc) throw new Error('DotAgents host RPC bridge is unavailable in this invocation');
  const response = await fetch(payload.rpc.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + payload.rpc.token },
    body: JSON.stringify({ target, method, params }),
  });
  const data = (await response.json()) as { ok: boolean; result?: unknown; error?: string };
  if (!response.ok || !data.ok) throw new Error(data.error || 'DOTAGENTS_RPC_ERROR');
  return data.result;
}

function makeModelProxy(target: 'model' | 'supportModel' | 'vision' | 'audioInput' | 'videoInput', meta: { id: string; provider: string }) {
  return {
    id: meta.id,
    provider: meta.provider,
    generateText: (req: Record<string, unknown>) => callRpc(target, 'generateText', req),
    generateObject: async (req: { schema: { parse: (v: unknown) => unknown } } & Record<string, unknown>) => {
      const { schema, ...rest } = req;
      const jsonSchema = toolInputToJsonSchema(schema as never);
      const res = (await callRpc(target, 'generateObject', { ...rest, jsonSchema })) as { object: unknown; finishReason?: string; usage?: unknown };
      return { ...res, object: schema.parse(res.object) };
    },
  };
}

function makeDecisionsProxy() {
  return {
    predicate: (req: Record<string, unknown>) => callRpc('decisions', 'predicate', req),
    choice: (req: Record<string, unknown>) => callRpc('decisions', 'choice', req),
    score: (req: Record<string, unknown>) => callRpc('decisions', 'score', req),
  };
}

function makeEmbeddingsProxy(meta: { backend: 'ollama' | 'openai-compatible' | 'local-onnx'; model: string }) {
  return {
    backend: meta.backend,
    model: meta.model,
    embed: (input: string | readonly string[]) => callRpc('embeddings', 'embed', { input }),
  };
}

function makeTranscriptionProxy(meta: { id: string; provider: string }) {
  return {
    id: meta.id,
    provider: meta.provider,
    transcribe: (req: Record<string, unknown>) => callRpc('transcription', 'transcribe', req),
  };
}

function makeImageProxy(meta: { id: string; provider: string }) {
  return {
    id: meta.id,
    provider: meta.provider,
    generate: (req: Record<string, unknown>) => callRpc('image', 'generate', req),
  };
}

function makeAudioProxy(meta: { id: string; provider: string }) {
  return {
    id: meta.id,
    provider: meta.provider,
    generateSpeech: (req: Record<string, unknown>) => callRpc('audio', 'generateSpeech', req),
    generateAudio: (req: Record<string, unknown>) => callRpc('audio', 'generateAudio', req),
  };
}

function makeVideoProxy(meta: { id: string; provider: string }) {
  return {
    id: meta.id,
    provider: meta.provider,
    generate: (req: Record<string, unknown>) => callRpc('video', 'generate', req),
  };
}

const rawCtx = payload.context ?? {};
const logger = {
  debug: (m: string) => console.error('[debug]', m),
  info: (m: string) => console.error('[info]', m),
  warn: (m: string) => console.error('[warn]', m),
  error: (m: string) => console.error('[error]', m),
};

const ctx = payload.rpc && rawCtx.modelMeta
  ? {
      model: makeModelProxy('model', rawCtx.modelMeta),
      ...(rawCtx.hasSupportModel && rawCtx.supportModelMeta ? { supportModel: makeModelProxy('supportModel', rawCtx.supportModelMeta) } : {}),
      ...(rawCtx.hasDecisions ? { decisions: makeDecisionsProxy() } : {}),
      ...(rawCtx.hasEmbeddings && rawCtx.embeddingsMeta ? { embeddings: makeEmbeddingsProxy(rawCtx.embeddingsMeta) } : {}),
      ...(rawCtx.hasTranscription && rawCtx.transcriptionMeta ? { transcription: makeTranscriptionProxy(rawCtx.transcriptionMeta) } : {}),
      ...(rawCtx.hasImage && rawCtx.imageMeta ? { image: makeImageProxy(rawCtx.imageMeta) } : {}),
      ...(rawCtx.hasVision && rawCtx.visionMeta ? { vision: makeModelProxy('vision', rawCtx.visionMeta) } : {}),
      ...(rawCtx.hasAudio && rawCtx.audioMeta ? { audio: makeAudioProxy(rawCtx.audioMeta) } : {}),
      ...(rawCtx.hasAudioInput && rawCtx.audioInputMeta ? { audioInput: makeModelProxy('audioInput', rawCtx.audioInputMeta) } : {}),
      ...(rawCtx.hasVideo && rawCtx.videoMeta ? { video: makeVideoProxy(rawCtx.videoMeta) } : {}),
      ...(rawCtx.hasVideoInput && rawCtx.videoInputMeta ? { videoInput: makeModelProxy('videoInput', rawCtx.videoInputMeta) } : {}),
      actor: rawCtx.actor,
      workspace: rawCtx.workspace,
      session: rawCtx.session,
      log: logger,
      host: {},
    }
  : { ...rawCtx, log: logger, host: {} };

const exported = (mod as Record<string, unknown>).default;
let result: unknown;
try {
  if (isDefinedTool(exported)) {
    const rawArgs = payload.input ?? {};
    const inputSchema = exported.input as { parse?: (value: unknown) => unknown } | null | undefined;
    const validated = typeof inputSchema?.parse === 'function' ? inputSchema.parse(rawArgs) : rawArgs;
    result = await exported.execute(validated, ctx as never);
  } else {
    const run = typeof exported === 'function' ? exported : (mod as Record<string, unknown>).execute;
    if (typeof run !== 'function') throw new Error('Tool module must export default defineTool(...)');
    result = await (run as (input: unknown, context: unknown) => unknown)(payload.input ?? {}, ctx);
  }
} catch (error) {
  const record = error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const message = error instanceof Error ? error.message : typeof record.message === 'string' ? record.message : String(error);
  const code = typeof record.code === 'string' && record.code ? record.code : undefined;
  process.stderr.write(${JSON.stringify(STRUCTURED_ERROR_PREFIX)} + JSON.stringify({ __lilkaToolError: { message, ...(code ? { code } : {}) } }) + '\\n');
  process.exit(1);
}
process.stdout.write(JSON.stringify(result === undefined ? null : result));
`;
}

const OPTIONAL_RPC_SLOTS = [
  'supportModel',
  'decisions',
  'embeddings',
  'transcription',
  'image',
  'vision',
  'audio',
  'audioInput',
  'video',
  'videoInput',
] as const;

const RPC_SLOT_NAMES = 'model|supportModel|decisions|embeddings|transcription|image|vision|audio|audioInput|video|videoInput';
const SCRIPT_RPC_ACCESS_RE = new RegExp(
  `\\b(?:ctx|context)\\s*(?:\\?\\.)?\\.\\s*(?:${RPC_SLOT_NAMES}|dotagents)\\b|\\{\\s*[^}]*\\b(?:${RPC_SLOT_NAMES})\\b[^}]*\\}\\s*=\\s*(?:ctx|context)\\b|\\bexecute\\s*\\([^,)]+,\\s*\\{[^}]*\\b(?:${RPC_SLOT_NAMES})\\b`,
);
const RELATIVE_IMPORT_RE = /(?:from\s+['"]\.|import\s*\(\s*['"]\.)/;

function hasRpcCapabilities(ctx: DotAgentsContext<Record<string, unknown>>): boolean {
  if (ctx.model && ctx.model.provider !== 'unavailable' && ctx.model.id !== 'unavailable') {
    return true;
  }
  return OPTIONAL_RPC_SLOTS.some((slot) => Boolean(ctx[slot]));
}

function scriptUsesCustomCtxSlot(source: string): boolean {
  const match = /\bexecute\s*\(\s*[^,)]+,\s*([A-Za-z_$][\w$]*)/.exec(source) ?? /export\s+default\s+async\s*\(\s*[^,)]+,\s*([A-Za-z_$][\w$]*)/.exec(source);
  if (!match) return false;
  const param = match[1];
  if (param === 'ctx' || param === 'context') return false;
  return new RegExp(`\\b${param}\\s*(?:\\?\\.)?\\.\\s*(?:${RPC_SLOT_NAMES})\\b`).test(source);
}

function shouldStartContextRpc(ctx: DotAgentsContext<Record<string, unknown>>, targetSource: string | null): boolean {
  if (!hasRpcCapabilities(ctx)) return false;
  if (targetSource === null) return true;
  return RELATIVE_IMPORT_RE.test(targetSource) || SCRIPT_RPC_ACCESS_RE.test(targetSource) || scriptUsesCustomCtxSlot(targetSource);
}

function toProviderMeta(client: { id: string; provider: string } | undefined): { id: string; provider: string } | null {
  return client ? { id: client.id, provider: client.provider } : null;
}

function buildStdinContextPayload(ctx: DotAgentsContext<Record<string, unknown>>): Record<string, unknown> {
  return {
    actor: ctx.actor,
    workspace: ctx.workspace,
    session: ctx.session,
    hasSupportModel: Boolean(ctx.supportModel),
    hasDecisions: Boolean(ctx.decisions),
    hasEmbeddings: Boolean(ctx.embeddings),
    hasTranscription: Boolean(ctx.transcription),
    hasImage: Boolean(ctx.image),
    hasVision: Boolean(ctx.vision),
    hasAudio: Boolean(ctx.audio),
    hasAudioInput: Boolean(ctx.audioInput),
    hasVideo: Boolean(ctx.video),
    hasVideoInput: Boolean(ctx.videoInput),
    modelMeta: { id: ctx.model.id, provider: ctx.model.provider },
    supportModelMeta: toProviderMeta(ctx.supportModel),
    embeddingsMeta: ctx.embeddings ? { backend: ctx.embeddings.backend, model: ctx.embeddings.model } : null,
    transcriptionMeta: toProviderMeta(ctx.transcription),
    imageMeta: toProviderMeta(ctx.image),
    visionMeta: toProviderMeta(ctx.vision),
    audioMeta: toProviderMeta(ctx.audio),
    audioInputMeta: toProviderMeta(ctx.audioInput),
    videoMeta: toProviderMeta(ctx.video),
    videoInputMeta: toProviderMeta(ctx.videoInput),
  };
}

function buildSandboxEnv(resolvedDeclaredEnv: Record<string, string>): Record<string, string> {
  return {
    ...Object.fromEntries(
      ['PATH', 'HOME', 'LANG', 'TMPDIR', 'TZ', 'SHELL', 'LILKA_AGENTS_HOME', 'LILKA_CLI_UNRESTRICTED_FS'].flatMap((key) =>
        process.env[key] ? [[key, process.env[key] as string]] : [],
      ),
    ),
    ...resolvedDeclaredEnv,
    ...Object.fromEntries([['BUN_BE_BUN', '1']]),
  };
}

function killSpawnedProcessTree(child: { pid?: number; kill: (signal?: NodeJS.Signals | number) => void }, signal: NodeJS.Signals): void {
  if (process.platform !== 'win32' && typeof child.pid === 'number' && child.pid > 0) {
    try {
      process.kill(-child.pid, signal);
    } catch {
      // Process group may already have exited.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Process may already have exited.
  }
}

async function collectBoundedStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
  onExceeded: () => void,
  append: (text: string) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        onExceeded();
        break;
      }
      append(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
}

function buildScriptExitError(code: number, stderr: string): BadRequestException {
  const structured = parseStructuredToolError(stderr);
  if (!structured) {
    return new BadRequestException(`Script exited with code ${code}: ${stderr.trim().slice(0, 4000) || 'no stderr'}`);
  }
  return new BadRequestException(structured.code ? { code: structured.code, message: structured.message } : structured.message);
}

function settleSpawnResult(params: {
  code: number;
  stdout: string;
  stderr: string;
  exceeded: boolean;
  timedOut: boolean;
  aborted: boolean;
  resolvePromise: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}): void {
  if (params.exceeded) {
    params.reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_OUTPUT_LIMIT', message: 'Script output exceeded the declared limit' }));
    return;
  }
  if (params.timedOut) {
    params.reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_TIMEOUT', message: 'Script exceeded the declared timeout' }));
    return;
  }
  if (params.aborted) {
    params.reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_CANCELLED', message: 'Script execution was cancelled' }));
    return;
  }
  if (params.code !== 0) {
    params.reject(buildScriptExitError(params.code, params.stderr));
    return;
  }
  try {
    params.resolvePromise(JSON.parse(params.stdout || 'null'));
  } catch {
    params.reject(new BadRequestException('Script stdout must contain exactly one JSON value'));
  }
}

function parseStructuredToolError(stderr: string): { message: string; code?: string } | null {
  const lines = stderr.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line.startsWith(STRUCTURED_ERROR_PREFIX)) continue;
    const parsed = parseToolErrorLine(line.slice(STRUCTURED_ERROR_PREFIX.length));
    if (parsed) return parsed;
  }
  return null;
}

function parseToolErrorLine(json: string): { message: string; code?: string } | null {
  try {
    const parsed = JSON.parse(json) as { __lilkaToolError?: { message?: unknown; code?: unknown } };
    const payload = parsed.__lilkaToolError;
    if (!payload || typeof payload.message !== 'string' || !payload.message.trim()) return null;
    return {
      message: payload.message.trim(),
      ...(typeof payload.code === 'string' && payload.code ? { code: payload.code } : {}),
    };
  } catch {
    return null;
  }
}
