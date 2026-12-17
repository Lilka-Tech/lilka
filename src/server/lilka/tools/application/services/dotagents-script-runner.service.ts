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

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 600_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_048_576;
const RUNNER_FILE = '__lilka_runner__.ts';
const PRELOAD_FILE = '__lilka_preload__.ts';

type ModelRpcTarget = 'model' | 'supportModel' | 'vision' | 'audioInput' | 'videoInput';

type RpcRequestBody =
  | { target: ModelRpcTarget; method: 'generateText' | 'generateObject'; params: Record<string, unknown> }
  | { target: 'decisions'; method: 'predicate' | 'choice' | 'score'; params: Record<string, unknown> }
  | { target: 'embeddings'; method: 'embed'; params: { input: string | string[] } }
  | { target: 'transcription'; method: 'transcribe'; params: Record<string, unknown> }
  | { target: 'image'; method: 'generate'; params: Record<string, unknown> }
  | { target: 'audio'; method: 'generateSpeech'; params: Record<string, unknown> }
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
    const rpc = invocation.dotAgentsContext ? this.startContextRpcServer(invocation.dotAgentsContext, invocation.abortSignal) : null;
    try {
      let targetModulePath: string;
      if (invocation.modulePath) {
        targetModulePath = resolve(invocation.modulePath);
      } else {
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
        targetModulePath = resolve(tempRoot, invocation.entrypoint);
      }

      const userRoot = resolveDotAgentsUserRoot();
      const sdkEntrypoint = resolveDotAgentsSdkEntrypoint();
      const preloadPath = join(tempRoot, PRELOAD_FILE);
      await writeFile(preloadPath, buildDotAgentsPreloadSource({ userRoot, sdkEntrypoint }), { encoding: 'utf8', mode: 0o600 });

      const runnerPath = join(tempRoot, RUNNER_FILE);
      await writeFile(runnerPath, runnerSource(targetModulePath, sdkEntrypoint), { encoding: 'utf8', mode: 0o600 });

      const ctx = invocation.dotAgentsContext;
      const stdinPayload = {
        input: invocation.args ?? {},
        context: ctx
          ? {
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
              supportModelMeta: ctx.supportModel ? { id: ctx.supportModel.id, provider: ctx.supportModel.provider } : null,
              embeddingsMeta: ctx.embeddings ? { backend: ctx.embeddings.backend, model: ctx.embeddings.model } : null,
              transcriptionMeta: ctx.transcription ? { id: ctx.transcription.id, provider: ctx.transcription.provider } : null,
              imageMeta: ctx.image ? { id: ctx.image.id, provider: ctx.image.provider } : null,
              visionMeta: ctx.vision ? { id: ctx.vision.id, provider: ctx.vision.provider } : null,
              audioMeta: ctx.audio ? { id: ctx.audio.id, provider: ctx.audio.provider } : null,
              audioInputMeta: ctx.audioInput ? { id: ctx.audioInput.id, provider: ctx.audioInput.provider } : null,
              videoMeta: ctx.video ? { id: ctx.video.id, provider: ctx.video.provider } : null,
              videoInputMeta: ctx.videoInput ? { id: ctx.videoInput.id, provider: ctx.videoInput.provider } : null,
            }
          : (invocation.context ?? {}),
        rpc: rpc ? { url: rpc.url, token: rpc.token } : null,
      };

      const resolvedDeclaredEnv = await this.resolveDeclaredEnvValues(invocation, userRoot);
      return await this.spawn(runnerPath, preloadPath, stdinPayload, invocation, resolvedDeclaredEnv);
    } finally {
      rpc?.stop();
      await rm(tempRoot, { recursive: true, force: true });
    }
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
      const environment: Record<string, string> = {
        ...Object.fromEntries(
          ['PATH', 'HOME', 'LANG', 'TMPDIR', 'TZ', 'LILKA_AGENTS_HOME'].flatMap((key) => (process.env[key] ? [[key, process.env[key] as string]] : [])),
        ),
        ...resolvedDeclaredEnv,
      };
      const child = Bun.spawn(['bun', 'run', '--preload', preloadPath, runnerPath], {
        cwd: dirname(runnerPath),
        env: environment,
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      });
      let stdout = '';
      let stderr = '';
      let exceeded = false;
      let timedOut = false;

      const collect = async (stream: ReadableStream<Uint8Array>, append: (text: string) => void) => {
        const reader = stream.getReader();
        const decoder = new TextDecoder();
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBytes) {
            exceeded = true;
            child.kill('SIGKILL');
            break;
          }
          append(decoder.decode(value, { stream: true }));
        }
      };

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
      const abort = () => child.kill('SIGTERM');
      invocation.abortSignal?.addEventListener('abort', abort, { once: true });

      void Promise.all([collect(child.stdout, (text) => (stdout += text)), collect(child.stderr, (text) => (stderr += text))])
        .then(() => child.exited)
        .then((code) => {
          if (exceeded) reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_OUTPUT_LIMIT', message: 'Script output exceeded the declared limit' }));
          else if (timedOut) reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_TIMEOUT', message: 'Script exceeded the declared timeout' }));
          else if (invocation.abortSignal?.aborted)
            reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_CANCELLED', message: 'Script execution was cancelled' }));
          else if (code !== 0) reject(new BadRequestException(`Script exited with code ${code}: ${stderr.trim().slice(0, 4000) || 'no stderr'}`));
          else {
            try {
              resolvePromise(JSON.parse(stdout || 'null'));
            } catch {
              reject(new BadRequestException('Script stdout must contain exactly one JSON value'));
            }
          }
        })
        .catch(reject)
        .finally(() => {
          clearTimeout(timer);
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

function makeEmbeddingsProxy(meta: { backend: 'ollama' | 'openai-compatible'; model: string }) {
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
if (isDefinedTool(exported)) {
  const validated = exported.input.parse(payload.input ?? {});
  result = await exported.execute(validated, ctx as never);
} else {
  const run = typeof exported === 'function' ? exported : (mod as Record<string, unknown>).execute;
  if (typeof run !== 'function') throw new Error('Tool module must export default defineTool(...)');
  result = await (run as (input: unknown, context: unknown) => unknown)(payload.input ?? {}, ctx);
}
process.stdout.write(JSON.stringify(result === undefined ? null : result));
`;
}
