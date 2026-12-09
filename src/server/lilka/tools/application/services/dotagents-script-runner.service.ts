import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';

export type DotAgentsScriptInvocation = {
  /** Tool-owned files, keyed by file name (`run_js.ts`, `helper.ts`, ...). */
  files: Record<string, string>;
  entrypoint: string;
  args: unknown;
  context?: Record<string, unknown>;
  timeoutMs?: number;
  maxOutputBytes?: number;
  abortSignal?: AbortSignal;
  /** Environment variables the tool explicitly declares it needs (never secrets by default). */
  env?: string[];
};

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 300_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_048_576;
const RUNNER_FILE = '__lilka_runner__.ts';

/**
 * Executes a DotAgents TypeScript tool in an ephemeral Bun subprocess. The tool
 * entrypoint exports `default` (or `execute`) and receives the validated input
 * plus a context object; its return value is serialized back as JSON.
 */
@Injectable()
export class DotAgentsScriptRunnerService {
  async execute(invocation: DotAgentsScriptInvocation): Promise<unknown> {
    if (!invocation.files[invocation.entrypoint]) throw new BadRequestException(`Script entrypoint not found: ${invocation.entrypoint}`);
    const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-tool-'));
    try {
      for (const [name, content] of Object.entries(invocation.files)) {
        const target = resolve(root, name);
        if (!target.startsWith(`${resolve(root)}/`)) throw new BadRequestException(`Script path escapes package: ${name}`);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, content, { encoding: 'utf8', mode: 0o600 });
      }
      const runnerPath = join(root, RUNNER_FILE);
      await writeFile(runnerPath, runnerSource(invocation.entrypoint), 'utf8');
      return await this.spawn(runnerPath, invocation);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  private spawn(runnerPath: string, invocation: DotAgentsScriptInvocation): Promise<unknown> {
    return new Promise((resolvePromise, reject) => {
      if (invocation.abortSignal?.aborted) {
        reject(new BadRequestException({ code: 'DOTAGENTS_SCRIPT_CANCELLED', message: 'Script execution was cancelled' }));
        return;
      }
      const timeoutMs = Math.min(Math.max(invocation.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS);
      const maxBytes = invocation.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
      const declaredEnv = (invocation.env ?? []).filter((key) => /^[A-Z][A-Z0-9_]*$/.test(key));
      const environment = Object.fromEntries(
        [...['PATH', 'HOME', 'LANG', 'TMPDIR', 'TZ'], ...declaredEnv].flatMap((key) => (process.env[key] ? [[key, process.env[key] as string]] : [])),
      );
      const child = Bun.spawn(['bun', 'run', runnerPath], { cwd: dirname(runnerPath), env: environment, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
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

      child.stdin.write(JSON.stringify({ input: invocation.args ?? {}, context: invocation.context ?? {} }));
      child.stdin.end();
    });
  }
}

/** Wraps the tool module so the TS contract is a plain exported function. */
function runnerSource(entrypoint: string): string {
  const module = entrypoint.replace(/\.(?:ts|tsx|js|mjs|cjs)$/, '');
  return `import * as tool from './${module}';
const run = (tool as Record<string, unknown>).default ?? (tool as Record<string, unknown>).execute;
if (typeof run !== 'function') throw new Error('Tool entrypoint must export default or execute');
const chunks: Uint8Array[] = [];
for await (const chunk of Bun.stdin.stream()) chunks.push(chunk);
const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
const result = await (run as (input: unknown, context: unknown) => unknown)(payload.input ?? {}, payload.context ?? {});
process.stdout.write(JSON.stringify(result === undefined ? null : result));
`;
}
