import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

const execFileAsync = promisify(execFile);

export const VALIDATION_WORKSPACE_TOOL_NAMES = ['run_validation'] as const;

const OUTPUT_MAX_LEN = 4000;

function truncateOutput(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= OUTPUT_MAX_LEN) return trimmed;
  return `${trimmed.slice(0, OUTPUT_MAX_LEN - 1).trimEnd()}…`;
}

@Injectable()
export class ValidationTools {
  constructor(private readonly toolRegistry: ToolRegistry) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'run_validation',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Run a project validation command (tests, lint, typecheck) and return a structured pass/fail result. ' +
          'Prefer narrow commands that prove the change (e.g. "bun test path/to.test.ts", "npm run lint -- file.ts"). ' +
          'Do not use for open-ended shell exploration — use run_shell instead.',
        parametersSchema: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'Shell command to execute. Must be a validation/test/lint command.' },
            cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path when available.' },
            timeoutSeconds: { type: 'number', description: 'Max runtime in seconds. Defaults to 120.' },
            label: { type: 'string', description: 'Optional label for the validation (e.g. "unit tests", "eslint").' },
          },
          required: ['command'],
        },
        execute: async ({
          command,
          cwd,
          timeoutSeconds = 120,
          label,
          workspaceCwd,
        }: {
          command: string;
          cwd?: string;
          timeoutSeconds?: number;
          label?: string;
          workspaceCwd?: string;
        }) => {
          const resolvedCwd = cwd?.trim() || workspaceCwd?.trim();
          const timeoutMs = Math.max(1, Math.min(Math.floor(timeoutSeconds), 600)) * 1000;

          try {
            const { stdout, stderr } = await execFileAsync('bash', ['-lc', command], {
              ...(resolvedCwd ? { cwd: resolvedCwd } : {}),
              timeout: timeoutMs,
              maxBuffer: 1024 * 1024,
            });
            const output = truncateOutput([stdout, stderr].filter(Boolean).join('\n'));
            return WorkspaceToolResultHelper.build('validation', 'passed', {
              extra: {
                passed: true,
                exitCode: 0,
                label: label ?? null,
                command,
                cwd: resolvedCwd ?? null,
                output,
              },
            });
          } catch (error) {
            const err = error as { code?: number | string; stdout?: string; stderr?: string; message?: string };
            const exitCode = typeof err.code === 'number' ? err.code : 1;
            const output = truncateOutput([err.stdout ?? '', err.stderr ?? '', err.message ?? 'Validation failed'].filter(Boolean).join('\n'));
            return WorkspaceToolResultHelper.build('validation', 'failed', {
              extra: {
                passed: false,
                exitCode,
                label: label ?? null,
                command,
                cwd: resolvedCwd ?? null,
                output,
              },
            });
          }
        },
      },
    ]);
  }
}
