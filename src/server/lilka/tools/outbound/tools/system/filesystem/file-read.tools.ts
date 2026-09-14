import { opendir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

interface DirEntryInfo {
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: Date;
}

@Injectable()
export class FileReadToolsProvider {
  constructor(private readonly fileValidator: FileValidationService) {}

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
      // `for await` closes the handle when iteration finishes; closing again throws ERR_DIR_CLOSED.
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
        description:
          'Read the full UTF-8 text content of a single file. Use this before editing, reviewing, explaining, or validating code and configuration. Prefer file_read_range for large files when only a small section is needed. Returns the raw file content.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to the file that should be read.' } },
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
        description:
          'Count the number of lines in a text file. Use this to size a file before choosing between full reads and targeted range reads. Returns a short "Line count: N" response.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to the target file.' } },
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
        description:
          'Inspect file or directory metadata without reading content. Returns size, created/modified/access times, and whether the path is a file or directory. Use this to verify existence, freshness, and type before destructive operations.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Absolute or workspace-relative path to inspect.' } },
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
        description:
          'Read an inclusive 1-based line range from a text file. Use this for focused inspection of large files, stack traces, generated code, or known line references. Returns only the requested lines as raw text.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative file path.' },
            start: { type: 'number', description: 'First line to read, using 1-based indexing.' },
            end: { type: 'number', description: 'Last line to read, inclusive. Must be greater than or equal to start.' },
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
        description:
          'Compare two text files line by line and return simple removed/added line markers. Use this for quick local comparisons when git diff is not the right source. For repository changes, prefer git tools.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            fileA: { type: 'string', description: 'Path to the baseline file.' },
            fileB: { type: 'string', description: 'Path to the comparison file.' },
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
        description:
          'List entries in a directory using an ls-like formatted response with type, approximate permissions, size, date, and name. Use this to discover files before reading or editing. This is an alias-like directory listing tool; it does not recurse.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Directory path to list.' } },
          required: ['path'],
        },
        async execute({ path }) {
          return listDirectoryFormatted(path);
        },
      },

      dir_list: {
        name: 'dir_list',
        description:
          'List immediate directory contents using an ls-like formatted response. Use this to inspect project structure, locate candidate files, or verify generated output. Does not recurse into subdirectories.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Directory path to inspect.' } },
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
