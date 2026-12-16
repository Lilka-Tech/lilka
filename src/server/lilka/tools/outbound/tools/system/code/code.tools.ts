import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition, ToolExecutionScope } from '@server/lilka/tools/domain/types/tool.types';
import type ts from 'typescript';
import { FileSearchContract } from '@/server/lilka/filesystem/domain/contracts/file-search.contract';
import { LspContract } from '@/server/lilka/lsp/domain/contracts/lsp.contract';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const loadTypeScript = lazyModule(async () => (await import('typescript')).default);

@Injectable()
export class CodeToolsProvider {
  constructor(
    private readonly fileValidator: FileValidationService,
    private readonly fileSearch: FileSearchContract,
    readonly _lsp: LspContract,
  ) {}

  private async resolveWorkspaceInput(userPath: string, scope?: ToolExecutionScope): Promise<{ targetPath: string; workspaceRoot?: string }> {
    const workspaceRoot = (await scope?.resolveWorkspaceRoot?.()) ?? scope?.workspacePath ?? undefined;
    if (!workspaceRoot || isAbsolute(userPath) || userPath === '~' || userPath.startsWith('~/')) {
      return { targetPath: userPath, workspaceRoot };
    }
    return { targetPath: resolve(workspaceRoot, userPath), workspaceRoot };
  }

  build(): Record<string, ToolDefinition> {
    return {
      extract_symbols: {
        name: 'extract_symbols',
        description: 'Extract symbols (classes, interfaces, functions, variables) from a TypeScript/JavaScript file using AST.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' },
          },
          required: ['path'],
        },
        execute: async ({ path }: { path: string }, _abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          const ts = await loadTypeScript();
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validatePath(targetPath, workspaceRoot);
          const sourceText = await readFile(validatedPath, 'utf8');
          const sourceFile = ts.createSourceFile(validatedPath, sourceText, ts.ScriptTarget.Latest, true);

          const symbols: string[] = [];

          function visit(node: ts.Node) {
            if (ts.isClassDeclaration(node) && node.name) {
              symbols.push(`Class: ${node.name.text}`);
            } else if (ts.isInterfaceDeclaration(node)) {
              symbols.push(`Interface: ${node.name.text}`);
            } else if (ts.isFunctionDeclaration(node) && node.name) {
              symbols.push(`Function: ${node.name.text}`);
            } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
              symbols.push(`Method: ${node.name.text}`);
            } else if (ts.isVariableStatement(node)) {
              node.declarationList.declarations.forEach((decl) => {
                if (ts.isIdentifier(decl.name)) {
                  symbols.push(`Variable: ${decl.name.text}`);
                }
              });
            }
            ts.forEachChild(node, visit);
          }

          visit(sourceFile);
          return symbols.length ? symbols.join('\n') : 'No symbols found.';
        },
      },

      class_diagram: {
        name: 'class_diagram',
        description: 'Generate a Mermaid class diagram from a TypeScript file.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' },
          },
          required: ['path'],
        },
        execute: async ({ path }: { path: string }, _abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          const ts = await loadTypeScript();
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validatePath(targetPath, workspaceRoot);
          const sourceText = await readFile(validatedPath, 'utf8');
          const sourceFile = ts.createSourceFile(validatedPath, sourceText, ts.ScriptTarget.Latest, true);

          let mermaid = 'classDiagram\n';

          function visit(node: ts.Node) {
            if (ts.isClassDeclaration(node) && node.name) {
              mermaid += `  class ${node.name.text} {\n`;
              node.members.forEach((member) => {
                if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
                  mermaid += `    +${member.name.text}\n`;
                } else if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
                  mermaid += `    +${member.name.text}()\n`;
                }
              });
              mermaid += `  }\n`;

              if (node.heritageClauses) {
                node.heritageClauses.forEach((clause) => {
                  clause.types.forEach((type) => {
                    if (ts.isIdentifier(type.expression)) {
                      const relation = clause.token === ts.SyntaxKind.ExtendsKeyword ? '<|--' : '..|>';
                      mermaid += `  ${type.expression.text} ${relation} ${node.name?.text}\n`;
                    }
                  });
                });
              }
            }
            ts.forEachChild(node, visit);
          }

          visit(sourceFile);
          return mermaid;
        },
      },

      file_edit_range: {
        name: 'file_edit_range',
        description:
          'Standard editing tool to replace a specific line range in a code file. Lines are 1-indexed and inclusive. Preferred over file_replace_text and file_write for surgical edits.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the file.' },
            startLine: { type: 'number', description: 'Starting line number (1-indexed).' },
            endLine: { type: 'number', description: 'Ending line number (1-indexed, inclusive).' },
            content: { type: 'string', description: 'New content to replace the range.' },
          },
          required: ['path', 'startLine', 'endLine', 'content'],
        },
        execute: async (
          { path, startLine, endLine, content }: { path: string; startLine: number; endLine: number; content: string },
          _abortSignal?: AbortSignal,
          scope?: ToolExecutionScope,
        ) => {
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validateWritablePath(targetPath, workspaceRoot);
          const sourceText = await readFile(validatedPath, 'utf8');
          const lines = sourceText.split('\n');

          if (startLine < 1 || endLine < startLine || startLine > lines.length) {
            throw new Error('Invalid line range');
          }

          const before = lines.slice(0, startLine - 1);
          const after = lines.slice(endLine);

          const newText = [...before, content, ...after].join('\n');
          await writeFile(validatedPath, newText, 'utf8');
          return `Successfully replaced lines ${startLine} to ${endLine} in ${path}.`;
        },
      },

      grep_search: {
        name: 'grep_search',
        description: 'Primary tool for code search (supports regex). Use this before falling back to file_search or run_shell.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query.' },
            dirPath: { type: 'string', description: 'Absolute or workspace-relative path to the directory to search in. Default is workspace root.' },
          },
          required: ['query'],
        },
        execute: async ({ query, dirPath }: { query: string; dirPath?: string }, _abortSignal?: AbortSignal, scope?: ToolExecutionScope) => {
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(dirPath || '.', scope);
          const results = await this.fileSearch.searchFiles(targetPath, query, workspaceRoot);
          return results.length ? results.map((r) => `${r.filePath || r.path}:${r.line || 0}: ${r.content || ''}`).join('\n') : 'No results found.';
        },
      },

      project_structure: {
        name: 'project_structure',
        description: 'Get the structure of a directory as a tree. Can optionally parse TypeScript imports and exports.',
        group: 'code',
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the directory.' },
            depth: { type: 'number', description: 'Maximum depth for recursive traversal. Default is 3.' },
            includes: { type: 'array', items: { type: 'string' }, description: 'Substrings to include (matches file/dir name).' },
            excludes: { type: 'array', items: { type: 'string' }, description: 'Substrings to exclude (matches file/dir name).' },
            parseImportsExports: { type: 'boolean', description: 'If true, parses TS/JS files to list imports and exports.' },
          },
          required: ['path'],
        },
        execute: async (
          {
            path,
            depth = 3,
            includes,
            excludes,
            parseImportsExports,
          }: {
            path: string;
            depth?: number;
            includes?: string[];
            excludes?: string[];
            parseImportsExports?: boolean;
          },
          _abortSignal?: AbortSignal,
          scope?: ToolExecutionScope,
        ) => {
          const ts = parseImportsExports ? await loadTypeScript() : undefined;
          const { targetPath, workspaceRoot } = await this.resolveWorkspaceInput(path, scope);
          const validatedPath = await this.fileValidator.validatePath(targetPath, workspaceRoot);

          const pathStat = await stat(validatedPath);
          if (!pathStat.isDirectory()) {
            throw new Error('Path must be a directory');
          }

          async function buildTree(currentPath: string, currentDepth: number): Promise<string> {
            if (currentDepth > depth) return '';

            let entries = await readdir(currentPath, { withFileTypes: true });

            if (includes && includes.length > 0) {
              entries = entries.filter((e) => includes.some((inc) => e.name.includes(inc)) || e.isDirectory());
            }

            if (excludes && excludes.length > 0) {
              entries = entries.filter((e) => !excludes.some((exc) => e.name.includes(exc)));
            }

            entries.sort((a, b) => {
              if (a.isDirectory() && !b.isDirectory()) return -1;
              if (!a.isDirectory() && b.isDirectory()) return 1;
              return a.name.localeCompare(b.name);
            });

            let result = '';
            for (let i = 0; i < entries.length; i++) {
              const entry = entries[i];
              const isLast = i === entries.length - 1;
              const prefix = isLast ? '└── ' : '├── ';
              const childPrefix = isLast ? '    ' : '│   ';

              result += `${prefix}${entry.name}\n`;

              const fullPath = join(currentPath, entry.name);

              if (entry.isDirectory()) {
                const childTree = await buildTree(fullPath, currentDepth + 1);
                if (childTree) {
                  result += childTree
                    .split('\n')
                    .filter((l) => l)
                    .map((l) => `${childPrefix}${l}\n`)
                    .join('');
                }
              } else if (parseImportsExports && ts && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
                try {
                  const parser = ts;
                  const sourceText = await readFile(fullPath, 'utf8');
                  const sourceFile = parser.createSourceFile(fullPath, sourceText, parser.ScriptTarget.Latest, true);
                  const imports: string[] = [];
                  const exports: string[] = [];

                  function visit(node: ts.Node) {
                    if (parser.isImportDeclaration(node)) {
                      const moduleSpecifier = node.moduleSpecifier;
                      if (parser.isStringLiteral(moduleSpecifier)) {
                        imports.push(moduleSpecifier.text);
                      }
                    } else if (parser.isExportDeclaration(node)) {
                      if (node.moduleSpecifier && parser.isStringLiteral(node.moduleSpecifier)) {
                        exports.push(node.moduleSpecifier.text);
                      }
                    } else if (parser.isExportAssignment(node)) {
                      exports.push('default');
                    } else if (parser.isFunctionDeclaration(node) && node.modifiers?.some((m) => m.kind === parser.SyntaxKind.ExportKeyword)) {
                      if (node.name) exports.push(node.name.text);
                    } else if (parser.isClassDeclaration(node) && node.modifiers?.some((m) => m.kind === parser.SyntaxKind.ExportKeyword)) {
                      if (node.name) exports.push(node.name.text);
                    } else if (parser.isVariableStatement(node) && node.modifiers?.some((m) => m.kind === parser.SyntaxKind.ExportKeyword)) {
                      node.declarationList.declarations.forEach((decl) => {
                        if (parser.isIdentifier(decl.name)) exports.push(decl.name.text);
                      });
                    }
                    parser.forEachChild(node, visit);
                  }
                  visit(sourceFile);

                  if (imports.length > 0) {
                    result += `${childPrefix}  Imports: ${imports.slice(0, 3).join(', ')}${imports.length > 3 ? '...' : ''}\n`;
                  }
                  if (exports.length > 0) {
                    result += `${childPrefix}  Exports: ${exports.slice(0, 3).join(', ')}${exports.length > 3 ? '...' : ''}\n`;
                  }
                } catch (_e) {
                  // Ignore parsing errors
                }
              }
            }
            return result;
          }

          const treeStr = await buildTree(validatedPath, 1);
          return `${path}\n${treeStr}`;
        },
      },
    };
  }
}
