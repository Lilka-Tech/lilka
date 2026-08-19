import { randomUUID } from 'node:crypto';
import { unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { RunShellCommandUseCase } from '@/server/lilka/terminal/domain/use-cases/run-shell-command.use-case';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

const CODE_MODE_GROUP = 'code_mode';
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 120_000;
const MAX_CODE_SIZE = 1_048_576; // 1MB
const MAX_HTML_SIZE = 512_000; // 500KB

@Injectable()
export class CodeModeToolsProvider {
  constructor(private readonly runShellCommandUseCase: RunShellCommandUseCase) {}

  build(): Record<string, ToolDefinition> {
    return {
      run_js: {
        name: 'run_js',
        description:
          'Execute JavaScript/TypeScript code in an ephemeral Bun subprocess (TypeScript is transpiled without type checking). The code runs in /tmp with no access to workspace files via relative paths — use absolute paths if needed. No shared state between calls. Returns combined output (stdout+stderr merged by PTY), exit code, signal, and timeout status.',
        group: CODE_MODE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            code: { type: 'string', description: 'JavaScript or TypeScript source code to execute.' },
            timeoutMs: {
              type: 'number',
              description: `Execution timeout in milliseconds. Default: ${DEFAULT_TIMEOUT_MS}, max: ${MAX_TIMEOUT_MS}.`,
            },
          },
          required: ['code'],
        },
        execute: async (args: { code: string; timeoutMs?: number }, abortSignal?: AbortSignal) => {
          return this.executeCode(args.code, 'ts', 'bun', args.timeoutMs, abortSignal);
        },
      },

      run_python: {
        name: 'run_python',
        description:
          'Execute Python code in an ephemeral python3 subprocess. The code runs in /tmp with no access to workspace files via relative paths — use absolute paths if needed. No shared state between calls. Returns combined output (stdout+stderr merged by PTY), exit code, signal, and timeout status.',
        group: CODE_MODE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            code: { type: 'string', description: 'Python source code to execute.' },
            timeoutMs: {
              type: 'number',
              description: `Execution timeout in milliseconds. Default: ${DEFAULT_TIMEOUT_MS}, max: ${MAX_TIMEOUT_MS}.`,
            },
          },
          required: ['code'],
        },
        execute: async (args: { code: string; timeoutMs?: number }, abortSignal?: AbortSignal) => {
          return this.executeCode(args.code, 'py', 'python3', args.timeoutMs, abortSignal);
        },
      },

      render_html: {
        name: 'render_html',
        description:
          'Render HTML content inline in the conversation. Use for data visualizations, charts, interactive previews, formatted reports, or any rich content that benefits from browser rendering. The HTML is displayed in a sandboxed iframe in the chat. Scripts are allowed within the sandbox.',
        group: CODE_MODE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            html: { type: 'string', description: 'Complete HTML content to render (can include <style> and <script> tags).' },
            title: { type: 'string', description: 'Optional title for the preview panel.' },
          },
          required: ['html'],
        },
        execute: async (args: { html: string; title?: string }) => {
          if (!args.html || args.html.trim().length === 0) {
            throw new Error('HTML content cannot be empty.');
          }
          if (Buffer.byteLength(args.html, 'utf-8') > MAX_HTML_SIZE) {
            throw new Error(`HTML content exceeds maximum size of ${MAX_HTML_SIZE} bytes (${Math.round(MAX_HTML_SIZE / 1024)}KB).`);
          }
          return { __lilka_render: 'html', html: args.html, title: args.title ?? 'Preview' };
        },
      },
    };
  }

  private async executeCode(
    code: string,
    extension: string,
    runtime: string,
    timeoutMs?: number,
    abortSignal?: AbortSignal,
  ): Promise<{ output: string; exitCode: number | null; signal: number | null; timedOut: boolean }> {
    if (!code || code.trim().length === 0) {
      return { output: '', exitCode: 0, signal: null, timedOut: false };
    }

    if (Buffer.byteLength(code, 'utf-8') > MAX_CODE_SIZE) {
      return { output: `Code exceeds maximum size of ${MAX_CODE_SIZE} bytes (1MB).`, exitCode: 1, signal: null, timedOut: false };
    }

    const timeout = Math.min(Math.max(timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS);
    const fileName = `lilka-code-mode-${randomUUID()}.${extension}`;
    const filePath = join(tmpdir(), fileName);

    try {
      await writeFile(filePath, code, 'utf-8');

      const command = runtime === 'bun' ? `bun run "${filePath}"` : `${runtime} "${filePath}"`;

      const result = await this.runShellCommandUseCase.execute({
        command,
        cwd: tmpdir(),
        timeoutMs: timeout,
        abortSignal,
      });

      return {
        output: result.output ?? '',
        exitCode: result.exitCode,
        signal: result.signal ?? null,
        timedOut: result.timedOut,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        output: message,
        exitCode: 1,
        signal: null,
        timedOut: message.toLowerCase().includes('timeout') || message.toLowerCase().includes('timed out'),
      };
    } finally {
      unlink(filePath).catch(() => {});
    }
  }
}
