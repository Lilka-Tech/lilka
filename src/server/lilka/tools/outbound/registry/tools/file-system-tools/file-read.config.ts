import { opendir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';

interface DirEntryInfo {
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: Date;
}

@Injectable()
export class FileReadToolsProvider {
  constructor(private readonly fileValidator: FileValidationService) {}

  /**
   * List a directory and format each entry with its stats.
   * Entries whose stats can't be read (permissions, race with deletion) are
   * intentionally skipped so one bad entry doesn't break the whole listing.
   */
  private async listDirectoryFormatted(path: string): Promise<string> {
    const validatedPath = await this.fileValidator.validatePath(path);
    try {
      const dir = await opendir(validatedPath);
      const entries: DirEntryInfo[] = [];
      for await (const entry of dir) {
        const fullPath = join(validatedPath, entry.name);
        try {
          const stats = await stat(fullPath);
          entries.push({
            name: entry.name,
            isDirectory: entry.isDirectory(),
            size: stats.size,
            mtime: stats.mtime,
          });
        } catch {}
      }
      await dir.close();
      return entries.map((entry) => this.formatDirEntry(entry)).join('\n');
    } catch (error) {
      return this.handleFileError(error);
    }
  }

  build(): Record<string, ToolDefinition> {
    const fileValidator = this.fileValidator;
    const listDirectoryFormatted = (path: string) => this.listDirectoryFormatted(path);
    const handleFileError = (error: unknown) => this.handleFileError(error);

    return {
      file_read: {
        name: 'file_read',
        description: 'Read file content',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
        async execute({ path }) {
          const validatedPath = await fileValidator.validatePath(path);
          try {
            const content = await readFile(validatedPath, 'utf-8');
            return content;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_line_count: {
        name: 'file_line_count',
        description: 'Count lines in a file',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
        async execute({ path }) {
          const validatedPath = await fileValidator.validatePath(path);
          try {
            const content = await readFile(validatedPath, 'utf-8');
            const lines = content.split('\n').length;
            return `Line count: ${lines}`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_stat: {
        name: 'file_stat',
        description: 'Get file metadata',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
        async execute({ path }) {
          const validatedPath = await fileValidator.validatePath(path);
          try {
            const stats = await stat(validatedPath);
            return [
              `File: ${path}`,
              `Size: ${stats.size} bytes`,
              `Created: ${stats.birthtime?.toISOString() || 'N/A'}`,
              `Modified: ${stats.mtime.toISOString()}`,
              `Accessed: ${stats.atime.toISOString()}`,
              `Is Directory: ${stats.isDirectory()}`,
              `Is File: ${stats.isFile()}`,
            ].join('\n');
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_read_range: {
        name: 'file_read_range',
        description: 'Read a specific range of lines from a file',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            start: { type: 'number' },
            end: { type: 'number' },
          },
          required: ['path', 'start', 'end'],
        },
        async execute({ path, start, end }) {
          const validatedPath = await fileValidator.validatePath(path);
          if (start < 1 || end < start) {
            throw new Error('Invalid line range');
          }
          try {
            const content = await readFile(validatedPath, 'utf-8');
            const lines = content.split('\n');
            const range = lines.slice(start - 1, end);
            return range.join('\n');
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_diff: {
        name: 'file_diff',
        description: 'Show differences between two files',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            fileA: { type: 'string' },
            fileB: { type: 'string' },
          },
          required: ['fileA', 'fileB'],
        },
        async execute({ fileA, fileB }) {
          const validatedA = await fileValidator.validatePath(fileA);
          const validatedB = await fileValidator.validatePath(fileB);
          try {
            const [contentA, contentB] = await Promise.all([readFile(validatedA, 'utf-8'), readFile(validatedB, 'utf-8')]);
            const linesA = contentA.split('\n');
            const linesB = contentB.split('\n');
            const maxLines = Math.max(linesA.length, linesB.length);
            const diff: string[] = [];
            for (let i = 0; i < maxLines; i++) {
              const lineA = linesA[i] ?? '';
              const lineB = linesB[i] ?? '';
              if (lineA !== lineB) {
                diff.push(`- ${lineA}`);
                diff.push(`+ ${lineB}`);
              }
            }
            return diff.length > 0 ? diff.join('\n') : 'Files are identical';
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_list: {
        name: 'file_list',
        description: 'List files in directory',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
        async execute({ path }) {
          return listDirectoryFormatted(path);
        },
      },

      dir_list: {
        name: 'dir_list',
        description: 'List directory contents',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
        async execute({ path }) {
          return listDirectoryFormatted(path);
        },
      },
    };
  }

  private formatDirEntry(entry: DirEntryInfo): string {
    const type = entry.isDirectory ? 'd' : '-';
    const permissions = entry.isDirectory ? 'rwxr-xr-x' : 'rw-r--r--';
    const size = entry.size.toString().padStart(10);
    const date = entry.mtime.toISOString().split('T')[0];

    return `${type}${permissions} 1 user group ${size} ${date} ${entry.name}`;
  }

  private handleFileError(error: unknown): never {
    throw error instanceof Error ? error : new Error(String(error));
  }
}
