import { mkdir } from 'node:fs/promises';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.type';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';

const fileValidator = new FileValidationService();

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
      const validatedPath = fileValidator.validatePath(path);
      try {
        await mkdir(validatedPath, { recursive: true });
        return `Created directory: ${path}`;
      } catch (error) {
        fileValidator.handleFileError(error);
      }
    },
  },
};
