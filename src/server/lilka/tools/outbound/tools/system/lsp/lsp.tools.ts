import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { LspContract } from '@/server/lilka/lsp/domain/contracts/lsp.contract';
import { LspEntity } from '@/server/lilka/lsp/domain/entities/lsp.entity';
import { LspAdapter } from '@/server/lilka/lsp/outbound/adapters/lsp.adapter';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

@Injectable()
export class LspToolsProvider {
  constructor(
    private readonly fileValidator: FileValidationService,
    private readonly lsp: LspContract,
  ) {}

  private async executeLspRequest(filePath: string, method: string, paramsBuilder: (uri: string) => any, timeoutMs: number) {
    const validatedPath = await this.fileValidator.validatePath(filePath);
    // Find a reasonable root path (e.g. project root). For now we just use the directory of the file if it's the only info.
    // However, usually we can just use the workspace root or fallback to the file's directory.
    const rootPath = validatedPath.substring(0, validatedPath.lastIndexOf('/'));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const lspAdapter = this.lsp as LspAdapter;

    try {
      const session = await lspAdapter.createSession(LspEntity.subscription(rootPath, 'typescript'), controller.signal);

      const requestId = 2; // initialize is 1
      let result: any = null;

      for await (const message of session.stream) {
        const payload = message.payload as any;

        if (payload?.id === 1) {
          // initialize response received
          session.send({ jsonrpc: '2.0', method: 'initialized', params: {} });

          // open file
          const content = await readFile(validatedPath, 'utf8');
          const uri = pathToFileURL(validatedPath).toString();
          session.send({
            jsonrpc: '2.0',
            method: 'textDocument/didOpen',
            params: {
              textDocument: {
                uri,
                languageId: 'typescript',
                version: 1,
                text: content,
              },
            },
          });

          // send our request
          session.send({
            jsonrpc: '2.0',
            id: requestId,
            method,
            params: paramsBuilder(uri),
          });
        } else if (payload?.id === requestId) {
          result = payload.result;
          session.close();
          break;
        }
      }

      return result;
    } catch (err) {
      if (!(err instanceof Error) || err.name !== 'AbortError') throw err;
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  build(): Record<string, ToolDefinition> {
    return {
      lsp_get_diagnostics: {
        name: 'lsp_get_diagnostics',
        description: 'Get TypeScript diagnostics (errors/warnings) for a file using LSP.',
        group: 'lsp',
        parametersSchema: {
          type: 'object',
          properties: {
            filePath: { type: 'string', description: 'Absolute path to the file.' },
            timeoutMs: { type: 'number', description: 'Timeout in milliseconds.', default: 5000 },
          },
          required: ['filePath'],
        },
        execute: async ({ filePath, timeoutMs = 5000 }: { filePath: string; timeoutMs?: number }) => {
          const validatedPath = await this.fileValidator.validatePath(filePath);
          const rootPath = validatedPath.substring(0, validatedPath.lastIndexOf('/'));
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), timeoutMs);
          const uriToMatch = pathToFileURL(validatedPath).toString();

          const diagnostics: string[] = [];
          try {
            const stream = this.lsp.subscribeLsp(LspEntity.subscription(rootPath, 'typescript'), controller.signal);

            for await (const message of stream) {
              const payload = message.payload as any;
              if (payload?.method === 'textDocument/publishDiagnostics') {
                const params = payload.params;
                if (params?.uri === uriToMatch && params?.diagnostics?.length) {
                  params.diagnostics.forEach((d: any) => {
                    diagnostics.push(
                      `[${d.severity === 1 ? 'Error' : 'Warning'}] ${params.uri}:${d.range.start.line + 1}:${d.range.start.character + 1} - ${d.message}`,
                    );
                  });
                }
              }
            }
          } catch (err) {
            if (!(err instanceof Error) || err.name !== 'AbortError') throw err;
          } finally {
            clearTimeout(timeout);
          }

          return diagnostics.length ? diagnostics.join('\n') : 'No diagnostics found.';
        },
      },

      lsp_get_definition: {
        name: 'lsp_get_definition',
        description: 'Finds the definition of a symbol at a specific location.',
        group: 'lsp',
        parametersSchema: {
          type: 'object',
          properties: {
            filePath: { type: 'string', description: 'Absolute path to the file.' },
            line: { type: 'number', description: '0-indexed line number' },
            character: { type: 'number', description: '0-indexed character offset' },
            timeoutMs: { type: 'number', default: 5000 },
          },
          required: ['filePath', 'line', 'character'],
        },
        execute: async ({ filePath, line, character, timeoutMs = 5000 }) => {
          const result = await this.executeLspRequest(
            filePath,
            'textDocument/definition',
            (uri) => ({ textDocument: { uri }, position: { line, character } }),
            timeoutMs,
          );
          return result ? JSON.stringify(result, null, 2) : 'No definition found.';
        },
      },

      lsp_get_references: {
        name: 'lsp_get_references',
        description: 'Finds references to a symbol at a specific location.',
        group: 'lsp',
        parametersSchema: {
          type: 'object',
          properties: {
            filePath: { type: 'string', description: 'Absolute path to the file.' },
            line: { type: 'number', description: '0-indexed line number' },
            character: { type: 'number', description: '0-indexed character offset' },
            timeoutMs: { type: 'number', default: 5000 },
          },
          required: ['filePath', 'line', 'character'],
        },
        execute: async ({ filePath, line, character, timeoutMs = 5000 }) => {
          const result = await this.executeLspRequest(
            filePath,
            'textDocument/references',
            (uri) => ({
              textDocument: { uri },
              position: { line, character },
              context: { includeDeclaration: true },
            }),
            timeoutMs,
          );
          return result ? JSON.stringify(result, null, 2) : 'No references found.';
        },
      },

      lsp_format_document: {
        name: 'lsp_format_document',
        description: 'Formats a document using the language server. Returns the text edits.',
        group: 'lsp',
        parametersSchema: {
          type: 'object',
          properties: {
            filePath: { type: 'string', description: 'Absolute path to the file.' },
            timeoutMs: { type: 'number', default: 5000 },
          },
          required: ['filePath'],
        },
        execute: async ({ filePath, timeoutMs = 5000 }) => {
          const result = await this.executeLspRequest(
            filePath,
            'textDocument/formatting',
            (uri) => ({
              textDocument: { uri },
              options: { tabSize: 2, insertSpaces: true },
            }),
            timeoutMs,
          );
          return result ? JSON.stringify(result, null, 2) : 'No formatting edits returned.';
        },
      },
    };
  }
}
