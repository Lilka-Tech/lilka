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
            // `for await ... of dir` only auto-closes the handle when the iteration
            // completes normally. Any early `break` (visited cap) or a thrown abort
            // leaves the Dir handle open, leaking a directory file descriptor per call.
            // Traversing large trees repeatedly then exhausts fds → `EBADF` on posix_spawn.
            // Close the handle explicitly in `finally` so no descriptor is ever leaked.
            const entries = await opendir(directory);
            try {
              for await (const entry of entries) {
                if (++visited > 10_000) break;
                // Never descend into VCS/dependency/build directories: opening a handle
                // per node_modules subtree is both useless here and the main fd sink.
                if (!entry.isDirectory() || entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.hg' || entry.name === '.svn') continue;
                const path = await fileValidator.validatePath(join(directory, entry.name), root);
                if (query.toLocaleLowerCase().includes(entry.name.toLocaleLowerCase())) paths.push(path);
                pending.push(path);
              }
            } finally {
              await entries.close().catch(() => undefined);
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
