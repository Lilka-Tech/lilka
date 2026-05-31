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
        description: 'Delete a file',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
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
        description: 'Move file',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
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
        description: 'Copy file',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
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
        description: 'Rename a file or directory (alias for file_move)',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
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
        description: 'Search text in files',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            path: { type: 'string' },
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
              for await (const entry of dir) {
                const fullPath = join(dirPath, entry.name);
                if (entry.isDirectory()) {
                  await searchInDirectory(fullPath);
                } else if (entry.isFile()) {
                  try {
                    const content = await readFile(fullPath, 'utf-8');
                    if (content.includes(query)) {
                      results.push(fullPath);
                    }
                  } catch {}
                }
              }
              await dir.close();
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
        description: 'Find files by name pattern',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            pattern: { type: 'string' },
            path: { type: 'string' },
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
              await dir.close();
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
