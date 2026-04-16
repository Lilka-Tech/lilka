import { opendir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  formatDirEntry,
  handleFileError,
  validatePath,
} from '@/server/shared/common/utils/file.util';
import type { ToolDefinition } from '../../../../domain/types/tool.type';

export const FileReadTools: Record<string, ToolDefinition> = {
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
      const validatedPath = validatePath(path);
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
      const validatedPath = validatePath(path);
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
      const validatedPath = validatePath(path);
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
      const validatedPath = validatePath(path);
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
      const validatedA = validatePath(fileA);
      const validatedB = validatePath(fileB);
      try {
        const [contentA, contentB] = await Promise.all([
          readFile(validatedA, 'utf-8'),
          readFile(validatedB, 'utf-8'),
        ]);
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
      const validatedPath = validatePath(path);
      try {
        const dir = await opendir(validatedPath);
        const entries: { name: string; isDirectory: boolean; size?: number; mtime?: Date }[] = [];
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
        return entries.map((entry) => formatDirEntry(entry)).join('\n');
      } catch (error) {
        handleFileError(error);
      }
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
      const validatedPath = validatePath(path);
      try {
        const dir = await opendir(validatedPath);
        const entries: { name: string; isDirectory: boolean; size: number; mtime: Date }[] = [];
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
        return entries.map(formatDirEntry).join('\n');
      } catch (error) {
        handleFileError(error);
      }
    },
  },
};
