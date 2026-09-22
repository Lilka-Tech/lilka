import { mkdir, opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

@Injectable()
export class DirToolsProvider {
  constructor(private readonly fileValidator: FileValidationService) {}

  build(): Record<string, ToolDefinition> {
    const fileValidator = this.fileValidator;
    const handleFileError = (error: unknown) => this.handleFileError(error);

    return {
      find_project_folders: {
        name: 'find_project_folders',
        description: 'Find directories named in the request inside the active project. Read-only bounded traversal, no symbolic links.',
        readOnly: true,
        group: 'filesystem',
        parametersSchema: {
          'x-capability-kind': 'filesystem',
          type: 'object',
          properties: {
            cwd: { type: 'string' },
            query: { type: 'string', minLength: 1 },
          },
          required: ['cwd', 'query'],
          additionalProperties: false,
        },
        async execute({ cwd, query }: { cwd: string; query: string }, signal?: AbortSignal) {
          const root = await fileValidator.validatePath(cwd);
          const paths: string[] = [];
          const pending = [root];
          let visited = 0;
          while (pending.length && visited < 10_000 && paths.length < 100) {
            signal?.throwIfAborted();
            const directory = pending.pop()!;
            const entries = await opendir(directory);
            for await (const entry of entries) {
              if (++visited > 10_000) break;
              if (!entry.isDirectory() || entry.name === '.git') continue;
              const path = await fileValidator.validatePath(join(directory, entry.name), root);
              if (query.toLocaleLowerCase().includes(entry.name.toLocaleLowerCase())) paths.push(path);
              pending.push(path);
            }
          }
          return {
            root,
            paths,
            visited,
            truncated: pending.length > 0,
            evidence: paths,
          };
        },
      },
      dir_create: {
        name: 'dir_create',
        description:
          'Create a directory path recursively when it does not already exist. Use this before writing files into a new output or project folder. Validates the target as writable and returns a short confirmation.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'Directory path to create. Parent directories are created as needed.',
            },
          },
          required: ['path'],
        },
        async execute({ path }: { path: string }) {
          const validatedPath = await fileValidator.validateWritablePath(path);
          try {
            await mkdir(validatedPath, { recursive: true });
            return `Created directory: ${path}`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },
    };
  }

  private handleFileError(error: unknown): never {
    throw error instanceof Error ? error : new Error(String(error));
  }
}
