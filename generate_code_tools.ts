import fs from 'node:fs';

const content = `import { Injectable } from '@nestjs/common';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { FileSearchContract } from '@/server/lilka/filesystem/domain/contracts/file-search.contract';
import { LspContract } from '@/server/lilka/lsp/domain/contracts/lsp.contract';
import { LspEntity } from '@/server/lilka/lsp/domain/entities/lsp.entity';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { readFile, writeFile } from 'node:fs/promises';
import ts from 'typescript';

@Injectable()
export class CodeToolsProvider {
  constructor(
    private readonly fileValidator: FileValidationService,
    private readonly fileSearch: FileSearchContract,
    private readonly lsp: LspContract,
  ) {}

  build(): Record<string, ToolDefinition> {
    return {
      extract_symbols: {
        name: 'extract_symbols',
        description: 'Extract symbols (classes, interfaces, functions, variables) from a TypeScript/JavaScript file using AST.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' }
          },
          required: ['path'],
        },
        execute: async ({ path }: { path: string }) => {
          const validatedPath = await this.fileValidator.validatePath(path);
          const sourceText = await readFile(validatedPath, 'utf8');
          const sourceFile = ts.createSourceFile(validatedPath, sourceText, ts.ScriptTarget.Latest, true);
          
          const symbols: string[] = [];
          
          function visit(node: ts.Node) {
            if (ts.isClassDeclaration(node) && node.name) {
              symbols.push(\`Class: \${node.name.text}\`);
            } else if (ts.isInterfaceDeclaration(node)) {
              symbols.push(\`Interface: \${node.name.text}\`);
            } else if (ts.isFunctionDeclaration(node) && node.name) {
              symbols.push(\`Function: \${node.name.text}\`);
            } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
              symbols.push(\`Method: \${node.name.text}\`);
            } else if (ts.isVariableStatement(node)) {
              node.declarationList.declarations.forEach(decl => {
                if (ts.isIdentifier(decl.name)) {
                  symbols.push(\`Variable: \${decl.name.text}\`);
                }
              });
            }
            ts.forEachChild(node, visit);
          }
          
          visit(sourceFile);
          return symbols.length ? symbols.join('\\n') : 'No symbols found.';
        }
      },

      class_diagram: {
        name: 'class_diagram',
        description: 'Generate a Mermaid class diagram from a TypeScript file.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' }
          },
          required: ['path'],
        },
        execute: async ({ path }: { path: string }) => {
          const validatedPath = await this.fileValidator.validatePath(path);
          const sourceText = await readFile(validatedPath, 'utf8');
          const sourceFile = ts.createSourceFile(validatedPath, sourceText, ts.ScriptTarget.Latest, true);
          
          let mermaid = 'classDiagram\\n';
          
          function visit(node: ts.Node) {
            if (ts.isClassDeclaration(node) && node.name) {
              mermaid += \`  class \${node.name.text} {\\n\`;
              node.members.forEach(member => {
                if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
                  mermaid += \`    +\${member.name.text}\\n\`;
                } else if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
                  mermaid += \`    +\${member.name.text}()\\n\`;
                }
              });
              mermaid += \`  }\\n\`;
              
              if (node.heritageClauses) {
                node.heritageClauses.forEach(clause => {
                  clause.types.forEach(type => {
                    if (ts.isIdentifier(type.expression)) {
                      const relation = clause.token === ts.SyntaxKind.ExtendsKeyword ? '<|--' : '..|>';
                      mermaid += \`  \${type.expression.text} \${relation} \${node.name!.text}\\n\`;
                    }
                  });
                });
              }
            }
            ts.forEachChild(node, visit);
          }
          
          visit(sourceFile);
          return mermaid;
        }
      },

      file_edit_range: {
        name: 'file_edit_range',
        description: 'Replace a specific line range in a file. Lines are 1-indexed and inclusive.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' },
            startLine: { type: 'number', description: 'Starting line number (1-indexed).' },
            endLine: { type: 'number', description: 'Ending line number (1-indexed, inclusive).' },
            content: { type: 'string', description: 'New content to replace the range.' }
          },
          required: ['path', 'startLine', 'endLine', 'content'],
        },
        execute: async ({ path, startLine, endLine, content }: { path: string; startLine: number; endLine: number; content: string }) => {
          const validatedPath = await this.fileValidator.validatePath(path);
          const sourceText = await readFile(validatedPath, 'utf8');
          const lines = sourceText.split('\\n');
          
          if (startLine < 1 || endLine < startLine || startLine > lines.length) {
            throw new Error('Invalid line range');
          }
          
          const before = lines.slice(0, startLine - 1);
          const after = lines.slice(endLine);
          
          const newText = [...before, content, ...after].join('\\n');
          await writeFile(validatedPath, newText, 'utf8');
          return \`Successfully replaced lines \${startLine} to \${endLine} in \${path}.\`;
        }
      },

      grep_search: {
        name: 'grep_search',
        description: 'Advanced file search using Grep.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query.' },
            dirPath: { type: 'string', description: 'Absolute or workspace-relative path to the directory to search in. Default is workspace root.' }
          },
          required: ['query'],
        },
        execute: async ({ query, dirPath }: { query: string; dirPath?: string }) => {
          const targetDir = dirPath || '.';
          const results = await this.fileSearch.searchFiles(targetDir, query);
          return results.length ? results.map(r => \`\${r.path}:\${r.line || 0}: \${r.content || ''}\`).join('\\n') : 'No results found.';
        }
      },

      get_diagnostics: {
        name: 'get_diagnostics',
        description: 'Get TypeScript diagnostics (errors/warnings) for a project or file using LSP.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            rootPath: { type: 'string', description: 'Absolute path to the project root or workspace.' },
            timeoutMs: { type: 'number', description: 'Timeout in milliseconds to wait for diagnostics.', default: 5000 }
          },
          required: ['rootPath'],
        },
        execute: async ({ rootPath, timeoutMs = 5000 }: { rootPath: string; timeoutMs?: number }) => {
          const validatedPath = await this.fileValidator.validatePath(rootPath);
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), timeoutMs);
          
          const diagnostics: string[] = [];
          try {
            const stream = this.lsp.subscribeLsp(LspEntity.subscription(validatedPath, 'typescript'), controller.signal);
            
            for await (const message of stream) {
              const payload = message.payload as any;
              if (payload?.method === 'textDocument/publishDiagnostics') {
                const params = payload.params;
                if (params?.diagnostics?.length) {
                  const uri = params.uri;
                  params.diagnostics.forEach((d: any) => {
                    diagnostics.push(\`[\${d.severity === 1 ? 'Error' : 'Warning'}] \${uri}:\${d.range.start.line + 1}:\${d.range.start.character + 1} - \${d.message}\`);
                  });
                }
              }
            }
          } catch (err) {
            if (!(err instanceof Error) || err.name !== 'AbortError') {
              throw err;
            }
          } finally {
            clearTimeout(timeout);
          }
          
          return diagnostics.length ? diagnostics.join('\\n') : 'No diagnostics found or timed out waiting for them.';
        }
      }
    };
  }
}
`;

fs.writeFileSync('/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/system/code/code.tools.ts', content);
console.log('CodeToolsProvider implemented.');
