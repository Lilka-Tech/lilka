import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { handleFileError, validatePath } from '@/server/shared/common/utils/file.util';
import type { ToolDefinition } from '../../../../domain/types/tool.type';

export const FileWriteTools: Record<string, ToolDefinition> = {
  file_write: {
    name: 'file_write',
    description: 'Write content to file',
    group: 'filesystem',
    parametersSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['path', 'content'],
    },
    async execute({ path, content }) {
      const validatedPath = validatePath(path);
      try {
        await writeFile(validatedPath, content, 'utf-8');
        return `Successfully wrote to ${path}`;
      } catch (error) {
        handleFileError(error);
      }
    },
  },

  file_create: {
    name: 'file_create',
    description: 'Create a new empty file',
    group: 'filesystem',
    parametersSchema: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
    async execute({ path }) {
      const validatedPath = validatePath(path);
      try {
        await writeFile(validatedPath, '', 'utf-8');
        return `Created file: ${path}`;
      } catch (error) {
        handleFileError(error);
      }
    },
  },

  file_append: {
    name: 'file_append',
    description: 'Append content to file',
    group: 'filesystem',
    parametersSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['path', 'content'],
    },
    async execute({ path, content }) {
      const validatedPath = validatePath(path);
      try {
        await appendFile(validatedPath, content, 'utf-8');
        return `Appended to ${path}`;
      } catch (error) {
        handleFileError(error);
      }
    },
  },

  file_replace_text: {
    name: 'file_replace_text',
    description: 'Replace text inside a file',
    group: 'filesystem',
    parametersSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        search: { type: 'string' },
        replace: { type: 'string' },
      },
      required: ['path', 'search', 'replace'],
    },
    async execute({ path, search, replace }) {
      const validatedPath = validatePath(path);
      if (!search) {
        throw new Error('Search text cannot be empty');
      }
      try {
        const content = await readFile(validatedPath, 'utf-8');
        const newContent = content.split(search).join(replace);
        await writeFile(validatedPath, newContent, 'utf-8');
        return `Replaced all occurrences of "${search}" in ${path}`;
      } catch (error) {
        handleFileError(error);
      }
    },
  },
};
