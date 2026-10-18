import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

@Injectable()
export class FileWriteToolsProvider {
  constructor(private readonly fileValidator: FileValidationService) {}

  build(): Record<string, ToolDefinition> {
    const fileValidator = this.fileValidator;
    const handleFileError = (error: unknown) => this.handleFileError(error);

    return {
      file_write: {
        name: 'file_write',
        description:
          'Overwrite a text file with the exact UTF-8 content provided, or create a new file. Do NOT use this for partial edits (use file_edit_range instead). This is the lowest priority editing tool and should only be used when creating files or replacing the entire file content.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative destination file path.' },
            content: { type: 'string', description: 'Complete file content to write. This replaces any existing content unless createOnly is true.' },
            createOnly: { type: 'boolean', description: 'Create exclusively and fail without modifying an existing file. Defaults to false.' },
          },
          required: ['path', 'content'],
        },
        async execute({ path, content, createOnly }) {
          const validatedPath = await fileValidator.validateWritablePath(path);
          try {
            await writeFile(validatedPath, content, { encoding: 'utf-8', flag: createOnly === true ? 'wx' : 'w' });
            return `Successfully wrote to ${path}`;
          } catch (error) {
            handleFileError(error);
          }
        },
      },

      file_create: {
        name: 'file_create',
        description:
          'Create or truncate a file to empty content at a writable path. Use when a blank file is explicitly needed. Prefer file_write when initial content is already known.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Absolute or workspace-relative file path to create.' } },
          required: ['path'],
        },
        async execute({ path }) {
          const validatedPath = await fileValidator.validateWritablePath(path);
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
        description:
          'Append UTF-8 text to the end of an existing or newly created file. Use for logs, generated notes, or additive content where preserving all existing content is required.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative file path.' },
            content: { type: 'string', description: 'Text to append exactly as provided.' },
          },
          required: ['path', 'content'],
        },
        async execute({ path, content }) {
          const validatedPath = await fileValidator.validateWritablePath(path);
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
        description:
          'Fallback tool to replace every exact occurrence of a search string inside a text file. Use ONLY when file_edit_range cannot be used, for narrow mechanical edits. For general code editing, prefer file_edit_range. For semantic refactoring, prefer ast_edit.',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'File path to update.' },
            search: { type: 'string', description: 'Exact text to replace. Must not be empty.' },
            replace: { type: 'string', description: 'Replacement text.' },
          },
          required: ['path', 'search', 'replace'],
        },
        async execute({ path, search, replace }) {
          const validatedPath = await fileValidator.validatePath(path);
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
  }

  private handleFileError(error: unknown): never {
    throw error instanceof Error ? error : new Error(String(error));
  }
}
