import { mkdir } from 'node:fs/promises';
import { handleFileError, validatePath } from '@/server/shared/common/utils/file.util';
import type { ToolDefinition } from '../../../../domain/types/tool.type';

export const DirTools: Record<string, ToolDefinition> = {
  dir_create: {
    name: 'dir_create',
    description: 'Create directory',
    group: 'filesystem',
    parametersSchema: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
    async execute({ path }) {
      const validatedPath = validatePath(path);
      try {
        await mkdir(validatedPath, { recursive: true });
        return `Created directory: ${path}`;
      } catch (error) {
        handleFileError(error);
      }
    },
  },
};
