import { exec, execFile } from 'node:child_process';
import { isAbsolute, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Injectable, Optional } from '@nestjs/common';
import type { ToolDefinition, ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const execFileAsync = promisify(execFile);
const execAsync = promisify(exec);

@Injectable()
export class AstGrepToolsProvider {
  constructor(@Optional() private readonly fileValidator?: FileValidationService) {}

  private async resolveTarget(userPath: string, scope?: ToolExecutionScope, writable = false): Promise<{ targetPath: string; workspaceRoot?: string }> {
    const workspaceRoot = (await scope?.resolveWorkspaceRoot?.()) ?? scope?.workspacePath ?? undefined;
    if (!workspaceRoot && this.fileValidator) {
      throw new Error('This tool requires an active project workspace');
    }
    const candidate = !workspaceRoot || isAbsolute(userPath) || userPath === '~' || userPath.startsWith('~/') ? userPath : resolve(workspaceRoot, userPath);
    if (this.fileValidator && workspaceRoot) {
      const validated = writable
        ? await this.fileValidator.validateWritablePath(candidate, workspaceRoot)
        : await this.fileValidator.validatePath(candidate, workspaceRoot);
      return { targetPath: validated, workspaceRoot };
    }
    return { targetPath: candidate, workspaceRoot };
  }

  build(): Record<string, ToolDefinition> {
    return {
      ast_grep: {
        name: 'ast_grep',
        description: 'Search code using ast-grep (sg) based on structural patterns.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'The AST pattern to search for (e.g., "console.log($A)").' },
            path: { type: 'string', description: 'Absolute or workspace-relative path to the directory or file to search.' },
          },
          required: ['pattern', 'path'],
        },
        execute: async ({ pattern, path }: { pattern: string; path: string }, _abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          try {
            await execAsync('which sg');
          } catch (_error) {
            return 'Error: ast-grep (sg) is not installed. Please instruct the user to run "brew install ast-grep".';
          }

          try {
            const { targetPath, workspaceRoot } = await this.resolveTarget(path, scope, false);
            const { stdout } = await execFileAsync('sg', ['run', '--pattern', pattern, '--json', '--', targetPath], {
              ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
              maxBuffer: 10 * 1024 * 1024,
              timeout: 60_000,
            });
            return this.formatOutput(stdout);
          } catch (error: any) {
            if (error.stdout) {
              return this.formatOutput(error.stdout);
            }
            return `Error executing ast-grep: ${error.message}`;
          }
        },
      },

      ast_edit: {
        name: 'ast_edit',
        description: 'Structural refactoring via AST using ast-grep (sg).',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'The AST pattern to search for.' },
            replacement: { type: 'string', description: 'The replacement string for the matched AST.' },
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file or directory.' },
            dryRun: { type: 'boolean', description: 'If true, returns a diff preview without applying changes.', default: true },
          },
          required: ['pattern', 'replacement', 'path'],
        },
        execute: async (
          { pattern, replacement, path, dryRun }: { pattern: string; replacement: string; path: string; dryRun?: boolean },
          _abortSignal?: AbortSignal,
          scope?: ToolExecutionScope,
        ) => {
          try {
            await execAsync('which sg');
          } catch (_error) {
            return 'Error: ast-grep (sg) is not installed. Please instruct the user to run "brew install ast-grep".';
          }

          const isDryRun = dryRun !== false; // defaults to true
          const { targetPath, workspaceRoot } = await this.resolveTarget(path, scope, !isDryRun);

          if (isDryRun) {
            try {
              const { stdout } = await execFileAsync('sg', ['run', '--pattern', pattern, '--rewrite', replacement, '--json', '--', targetPath], {
                ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
                maxBuffer: 10 * 1024 * 1024,
                timeout: 60_000,
              });
              const diffPreview = this.formatEditPreview(stdout);
              return `${diffPreview}\n\nReview the preview above. To apply, call again with dryRun: false`;
            } catch (error: any) {
              if (error.stdout) {
                const diffPreview = this.formatEditPreview(error.stdout);
                return `${diffPreview}\n\nReview the preview above. To apply, call again with dryRun: false`;
              }
              return `Error executing ast-edit preview: ${error.message}`;
            }
          } else {
            try {
              const { stdout } = await execFileAsync('sg', ['run', '--pattern', pattern, '--rewrite', replacement, '--update-all', '--', targetPath], {
                ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
                maxBuffer: 10 * 1024 * 1024,
                timeout: 60_000,
              });

              // Try to generate a diff using git to show what actually changed
              try {
                const { stdout: diffOutput } = await execFileAsync('git', ['diff', '--', targetPath], {
                  ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
                });
                if (diffOutput.trim()) {
                  return diffOutput;
                }
              } catch (_e) {
                // Ignore git diff errors
              }

              return stdout || 'Changes applied successfully.';
            } catch (error: any) {
              return `Error applying ast-edit changes: ${error.message}`;
            }
          }
        },
      },
    };
  }

  private formatOutput(stdout: string): string {
    if (!stdout.trim()) {
      return 'No matches found.';
    }
    try {
      const results = JSON.parse(stdout);
      if (!Array.isArray(results) || results.length === 0) {
        return 'No matches found.';
      }
      return results
        .map((result: any) => {
          const filePath = result.file || 'Unknown file';
          const startLine = (result.range?.start?.line ?? 0) + 1;
          const text = result.text || '';
          return `File: ${filePath}:${startLine}\nMatch:\n${text}\n---`;
        })
        .join('\n');
    } catch (_e) {
      return `Failed to parse ast-grep JSON output. Raw output: ${stdout.substring(0, 500)}`;
    }
  }

  private formatEditPreview(stdout: string): string {
    if (!stdout.trim()) {
      return 'No matches found to replace.';
    }
    try {
      const results = JSON.parse(stdout);
      if (!Array.isArray(results) || results.length === 0) {
        return 'No matches found to replace.';
      }
      return results
        .map((result: any) => {
          const filePath = result.file || 'Unknown file';
          const startLine = (result.range?.start?.line ?? 0) + 1;
          const text = result.text || '';
          const replacement = result.replacement || '';
          return `File: ${filePath}:${startLine}\n- ${text}\n+ ${replacement}\n---`;
        })
        .join('\n');
    } catch (_e) {
      return `Failed to parse ast-grep JSON output. Raw output: ${stdout.substring(0, 500)}`;
    }
  }
}
