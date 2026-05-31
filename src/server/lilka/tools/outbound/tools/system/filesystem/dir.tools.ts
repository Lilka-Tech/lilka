import { mkdir } from 'node:fs/promises';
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
      dir_create: {
        name: 'dir_create',
        description: 'Create directory',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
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
