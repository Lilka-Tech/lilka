import { opendir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

@Injectable()
export class FileOpsToolsProvider {
  constructor(private readonly fileValidator: FileValidationService) {}

  build(): Record<string, ToolDefinition> {
    const fileValidator = this.fileValidator;
    const handleFileError = (error: unknown) => this.handleFileError(error);

    return {
      file_delete: {
        name: 'file_delete',
        description:
          'Delete a file or path after validation. This is destructive and should only be used when the user requested removal or the workflow clearly requires cleanup. Verify the path first with file_stat or directory listing when there is any ambiguity.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Path to delete.' } },
          required: ['path'],
        },
        async execute({ path }) {
          const validatedPath = await fileValidator.validatePath(path);
          try {
            await rm(validatedPath);
            return `Deleted: ${path}`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_move: {
        name: 'file_move',
        description:
          'Move a file or directory from one path to another. Use for relocation within a workspace, preserving content and replacing neither path intentionally unless the filesystem allows it. Validate destination intent before use.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'Existing source path.' },
            to: { type: 'string', description: 'Writable destination path.' },
          },
          required: ['from', 'to'],
        },
        async execute({ from, to }) {
          const validatedFrom = await fileValidator.validatePath(from);
          const validatedTo = await fileValidator.validateWritablePath(to);
          try {
            await rename(validatedFrom, validatedTo);
            return `Moved ${from} to ${to}`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_copy: {
        name: 'file_copy',
        description:
          'Copy a UTF-8 text file from one path to another. Use when the original must remain unchanged. This implementation reads and writes text content, so do not use it for binary files.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'Existing source file path.' },
            to: { type: 'string', description: 'Writable destination file path.' },
          },
          required: ['from', 'to'],
        },
        async execute({ from, to }) {
          const validatedFrom = await fileValidator.validatePath(from);
          const validatedTo = await fileValidator.validateWritablePath(to);
          try {
            const content = await readFile(validatedFrom, 'utf-8');
            await writeFile(validatedTo, content, 'utf-8');
            return `Copied ${from} to ${to}`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_rename: {
        name: 'file_rename',
        description:
          'Rename a file or directory by moving it from one path to another. Functionally equivalent to file_move, but use this name when the intent is a rename within the same location.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'Existing path to rename.' },
            to: { type: 'string', description: 'New path or name.' },
          },
          required: ['from', 'to'],
        },
        async execute({ from, to }) {
          const validatedFrom = await fileValidator.validatePath(from);
          const validatedTo = await fileValidator.validateWritablePath(to);
          try {
            await rename(validatedFrom, validatedTo);
            return `Renamed ${from} to ${to}`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_search: {
        name: 'file_search',
        description:
          'Fallback tool to search text files for an exact query. For advanced searches or regex, always prefer grep_search. Use run_shell (rg/grep) as an escape hatch.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Exact text to search for. Must not be empty.' },
            path: { type: 'string', description: 'Directory path to search recursively.' },
          },
          required: ['query', 'path'],
        },
        async execute({ query, path }) {
          const validatedPath = await fileValidator.validatePath(path);
          if (!query) {
            throw new Error('Query cannot be empty');
          }
          try {
            const results: string[] = [];
            const searchInDirectory = async (dirPath: string) => {
              const dir = await opendir(dirPath);
              // Close the handle even if a nested walk throws mid-iteration; an
              // interrupted `for await` does not auto-close, which would leak an fd.
              try {
                for await (const entry of dir) {
                  if (entry.isDirectory()) {
                    // Skip VCS/dependency directories: descending them is useless here
                    // and opening a handle per node_modules subtree exhausts fds.
                    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.hg' || entry.name === '.svn') continue;
                    await searchInDirectory(join(dirPath, entry.name));
                  } else if (entry.isFile()) {
                    try {
                      const content = await readFile(join(dirPath, entry.name), 'utf-8');
                      if (content.includes(query)) {
                        results.push(join(dirPath, entry.name));
                      }
                    } catch {}
                  }
                }
              } finally {
                await dir.close().catch(() => undefined);
              }
            };
            await searchInDirectory(validatedPath);
            return results.length > 0 ? results.join('\n') : `No matches for "${query}"`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_find: {
        name: 'file_find',
        description:
          'Recursively find files whose names contain a given substring. Use for locating candidate files by filename when the exact path is unknown. This is substring matching, not regex or glob matching.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'Filename substring to match. Must not be empty.' },
            path: { type: 'string', description: 'Directory path to search recursively.' },
          },
          required: ['pattern', 'path'],
        },
        async execute({ pattern, path }) {
          const validatedPath = await fileValidator.validatePath(path);
          if (!pattern) {
            throw new Error('Pattern cannot be empty');
          }
          try {
            const results: string[] = [];
            const searchInDirectory = async (dirPath: string) => {
              const dir = await opendir(dirPath);
              for await (const entry of dir) {
                const fullPath = join(dirPath, entry.name);
                if (entry.isDirectory()) {
                  await searchInDirectory(fullPath);
                } else if (entry.isFile() && entry.name.includes(pattern)) {
                  results.push(fullPath);
                }
              }
              // `for await` already closed the handle; closing again throws ERR_DIR_CLOSED.
            };
            await searchInDirectory(validatedPath);
            return results.length > 0 ? results.join('\n') : `No files matching "${pattern}"`;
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
