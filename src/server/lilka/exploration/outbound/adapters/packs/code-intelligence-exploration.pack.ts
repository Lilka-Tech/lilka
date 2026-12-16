import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Injectable, Optional } from '@nestjs/common';
import type ts from 'typescript';
import { FileSearchContract } from '@/server/lilka/filesystem/domain/contracts/file-search.contract';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { ExplorationCitation } from '@/server/shared/types/decision-exploration';
import type {
  ExplorationOptionItem,
  ExplorationPack,
  ExplorationRuntimeContext,
  ExplorationToolDefinition,
} from '../../../domain/contracts/exploration-pack.contract';
import { canonicalizeExplorationArgs, normalizeRelativePathArg } from '../../../domain/services/canonical-args';
import { isSecretLikePath } from '../../../domain/services/entity-pool.service';

const execFileAsync = promisify(execFile);
const loadTypeScript = lazyModule(async () => (await import('typescript')).default);

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'target', 'coverage', '.next', '.turbo', 'test-results']);

interface IndexedSymbol {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly relPath: string;
  readonly startLine: number;
  readonly endLine: number;
}

type BugPatternId =
  | 'empty_catch_or_swallowed_error'
  | 'unawaited_async'
  | 'unsafe_shell_or_sql'
  | 'unchecked_null_or_type_cast'
  | 'path_or_auth_boundary'
  | 'resource_or_listener_leak'
  | 'shared_mutable_race';

function makeSymbol(relPath: string, name: string, kind: string, startLine: number, endLine: number): IndexedSymbol {
  return { id: `${relPath}#${name}`, name, kind, relPath, startLine, endLine };
}

function collectExportedVarSymbols(
  tsMod: typeof ts,
  node: ts.VariableStatement,
  sf: ts.SourceFile,
  relPath: string,
  lineOf: (pos: number) => number,
  out: IndexedSymbol[],
): void {
  const isExported = node.modifiers?.some((m) => m.kind === tsMod.SyntaxKind.ExportKeyword);
  if (!isExported) return;
  for (const decl of node.declarationList.declarations) {
    if (tsMod.isIdentifier(decl.name)) {
      out.push(makeSymbol(relPath, decl.name.text, 'export', lineOf(node.getStart(sf)), lineOf(node.getEnd())));
    }
  }
}

function recordNonClassTsSymbol(
  tsMod: typeof ts,
  node: ts.Node,
  sf: ts.SourceFile,
  relPath: string,
  lineOf: (pos: number) => number,
  bounds: { readonly start: number; readonly end: number },
  out: IndexedSymbol[],
  parentClass?: string,
): void {
  if (tsMod.isInterfaceDeclaration(node)) {
    out.push(makeSymbol(relPath, node.name.text, 'interface', bounds.start, bounds.end));
    return;
  }
  if (tsMod.isFunctionDeclaration(node) && node.name) {
    out.push(makeSymbol(relPath, node.name.text, 'function', bounds.start, bounds.end));
    return;
  }
  if (tsMod.isMethodDeclaration(node) && tsMod.isIdentifier(node.name)) {
    out.push(makeSymbol(relPath, parentClass ? `${parentClass}.${node.name.text}` : node.name.text, 'method', bounds.start, bounds.end));
    return;
  }
  if (tsMod.isVariableStatement(node)) collectExportedVarSymbols(tsMod, node, sf, relPath, lineOf, out);
}

function recordTsNodeSymbol(
  tsMod: typeof ts,
  node: ts.Node,
  sf: ts.SourceFile,
  relPath: string,
  lineOf: (pos: number) => number,
  out: IndexedSymbol[],
  parentClass?: string,
): string | undefined {
  const bounds = { start: lineOf(node.getStart(sf)), end: lineOf(node.getEnd()) };
  if (tsMod.isClassDeclaration(node) && node.name) {
    out.push(makeSymbol(relPath, node.name.text, 'class', bounds.start, bounds.end));
    return node.name.text;
  }
  recordNonClassTsSymbol(tsMod, node, sf, relPath, lineOf, bounds, out, parentClass);
  return parentClass;
}

async function extractTsSymbols(absPath: string, relPath: string): Promise<IndexedSymbol[]> {
  const sourceText = await readFile(absPath, 'utf8');
  const ext = extname(relPath).toLowerCase();
  const out: IndexedSymbol[] = [];

  if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
    const tsMod = await loadTypeScript();
    const sf = tsMod.createSourceFile(absPath, sourceText, tsMod.ScriptTarget.Latest, true);
    const lineOf = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
    const visit = (node: ts.Node, parentClass?: string) => {
      const nextClass = recordTsNodeSymbol(tsMod, node, sf, relPath, lineOf, out, parentClass);
      tsMod.forEachChild(node, (child) => visit(child, nextClass));
    };
    visit(sf);
    return out;
  }

  const lines = sourceText.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^\s*(?:pub\s+)?(?:async\s+)?(?:def|fn|func|class|struct|interface|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (match?.[1]) out.push(makeSymbol(relPath, match[1], 'symbol', i + 1, Math.min(lines.length, i + 40)));
  }
  return out;
}

type BugMatcherCtx = { readonly tsMod: typeof ts; readonly sf: ts.SourceFile; readonly text: string };
const BUG_NODE_MATCHERS: Record<BugPatternId, (node: ts.Node, ctx: BugMatcherCtx) => string | null> = {
  empty_catch_or_swallowed_error: (node, { tsMod }) =>
    tsMod.isCatchClause(node) && node.block.statements.length === 0 ? 'Empty catch block silently swallows errors' : null,
  unawaited_async: (node, { tsMod, sf }) => {
    if (!tsMod.isExpressionStatement(node) || !tsMod.isCallExpression(node.expression)) return null;
    const exprText = node.expression.getText(sf);
    return /\.then\s*\(/.test(exprText) && !/\.catch\s*\(/.test(exprText) ? 'Promise .then() chain without .catch() handler' : null;
  },
  unsafe_shell_or_sql: (node, { tsMod, sf }) => {
    if (!tsMod.isCallExpression(node) || !node.arguments[0] || !tsMod.isTemplateExpression(node.arguments[0])) return null;
    const callee = node.expression.getText(sf);
    return /(?:^|\.)(?:exec|execSync|eval|query)$/.test(callee) ? `Interpolated template string passed to ${callee}()` : null;
  },
  unchecked_null_or_type_cast: (node, { tsMod }) => {
    if (tsMod.isAsExpression(node) && node.type.kind === tsMod.SyntaxKind.AnyKeyword) return 'Unsafe "as any" type assertion bypasses type checking';
    return tsMod.isNonNullExpression(node) ? 'Non-null assertion (!) without runtime guard' : null;
  },
  path_or_auth_boundary: (node, { tsMod, sf }) => {
    if (!tsMod.isCallExpression(node)) return null;
    const callee = node.expression.getText(sf);
    const argText = node.arguments[0]?.getText(sf) ?? '';
    return /^(?:readFile|writeFile|unlink|rm|open|createReadStream|createWriteStream)$/.test(callee) && /(?:req|input|params|query|user)/i.test(argText)
      ? `Filesystem call ${callee}() directly references user/input path`
      : null;
  },
  resource_or_listener_leak: (node, { tsMod, sf, text }) => {
    if (!tsMod.isCallExpression(node)) return null;
    const callee = node.expression.getText(sf);
    if (!(/^setInterval$/.test(callee) || /\.addEventListener$/.test(callee))) return null;
    return !text.includes('clearInterval') && !text.includes('removeEventListener') ? `${callee} registered with no corresponding cleanup in file` : null;
  },
  shared_mutable_race: (node, { tsMod, sf, text }) => {
    if (!tsMod.isVariableStatement(node) || node.parent !== sf) return null;
    return /new\s+(?:Map|Set)\s*\(/.test(node.getText(sf)) && /async\s+/.test(text) ? 'Module-level mutable Map/Set accessed alongside async code' : null;
  },
};

function isInspectableTsSourceFile(name: string, fullPath: string, canonicalRoot: string): boolean {
  if (!/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(name) || /\.(?:test|spec)\./.test(name)) return false;
  return !isSecretLikePath(relative(canonicalRoot, fullPath).replaceAll('\\', '/'));
}

async function collectTsSourceFiles(dir: string, canonicalRoot: string, out: string[], depth = 0): Promise<void> {
  if (depth > 8 || out.length >= 250) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (out.length >= 250) break;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) await collectTsSourceFiles(full, canonicalRoot, out, depth + 1);
    } else if (entry.isFile() && isInspectableTsSourceFile(entry.name, full, canonicalRoot)) {
      out.push(full);
    }
  }
}

async function scanTsBugClass(
  workspaceRoot: string,
  scopeRel: string,
  bugClass: BugPatternId,
  fileValidator: FileValidationService,
): Promise<Array<{ relPath: string; line: number; detail: string; snippet: string }>> {
  const tsMod = await loadTypeScript();
  const canonicalRoot = await fileValidator.validatePath(workspaceRoot, workspaceRoot);
  const absScope = scopeRel === '.' ? canonicalRoot : resolve(canonicalRoot, scopeRel);
  const validated = await fileValidator.validatePath(absScope, canonicalRoot);
  const files: string[] = [];
  await collectTsSourceFiles(validated, canonicalRoot, files);

  const matcher = BUG_NODE_MATCHERS[bugClass];
  const hits: Array<{ relPath: string; line: number; detail: string; snippet: string }> = [];

  for (const absFile of files) {
    if (hits.length >= 40) break;
    const relPath = relative(canonicalRoot, absFile).replaceAll('\\', '/');
    const text = await readFile(absFile, 'utf8').catch(() => '');
    if (!text) continue;
    const lines = text.split('\n');
    const sf = tsMod.createSourceFile(absFile, text, tsMod.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (hits.length >= 40) return;
      const detail = matcher(node, { tsMod, sf, text });
      if (detail) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        hits.push({ relPath, line, detail, snippet: lines.slice(Math.max(0, line - 2), Math.min(lines.length, line + 2)).join('\n') });
      }
      tsMod.forEachChild(node, visit);
    };
    visit(sf);
  }
  return hits;
}

function parseRgLines(stdout: string, canonicalRoot: string) {
  const citations: ExplorationCitation[] = [];
  const hitPaths = new Set<string>();
  const hitLines: string[] = [];
  for (const line of stdout.split('\n').slice(0, 40)) {
    const match = line.trim() ? line.match(/^(.+?):(\d+):(.*)$/) : null;
    if (!match) continue;
    const relFile = relative(canonicalRoot, match[1].startsWith('/') ? match[1] : resolve(canonicalRoot, match[1])).replaceAll('\\', '/');
    if (isSecretLikePath(relFile)) continue;
    const lineNum = Number(match[2]);
    hitPaths.add(relFile);
    citations.push({ kind: 'file', ref: relFile, startLine: lineNum, endLine: lineNum });
    hitLines.push(`${relFile}:${lineNum}: ${match[3].trim().slice(0, 180)}`);
  }
  return { citations, hitPaths, hitLines };
}

async function runFallbackFileSearch(fileSearch: FileSearchContract | undefined, absScope: string, target: string, root: string) {
  const citations: ExplorationCitation[] = [];
  const hitPaths = new Set<string>();
  const hitLines: string[] = [];
  if (!fileSearch) return { citations, hitPaths, hitLines };
  const found = await fileSearch.searchFiles(absScope, target, root).catch(() => []);
  for (const entry of found.slice(0, 30)) {
    const relFile = relative(root, entry.path).replaceAll('\\', '/');
    if (isSecretLikePath(relFile)) continue;
    hitPaths.add(relFile);
    citations.push({ kind: 'file', ref: relFile });
    hitLines.push(relFile);
  }
  return { citations, hitPaths, hitLines };
}

@Injectable()
export class CodeIntelligenceExplorationPack implements ExplorationPack {
  readonly id = 'code';
  readonly domain = 'code' as const;
  readonly description = 'AST symbol extraction, symbol body reads, reference search, and structural bug-pattern probes.';

  constructor(
    private readonly fileValidator: FileValidationService,
    @Optional() private readonly fileSearch?: FileSearchContract,
  ) {}

  isAvailable(ctx: ExplorationRuntimeContext): boolean {
    return Boolean(ctx.workspaceRoot?.trim());
  }

  private async runFindReferences(root: string, target: string, scopeRel: string) {
    const canonicalRoot = await this.fileValidator.validatePath(root, root);
    const absScope = await this.fileValidator.validatePath(scopeRel === '.' ? canonicalRoot : resolve(canonicalRoot, scopeRel), canonicalRoot);
    try {
      const { stdout } = await execFileAsync(
        'rg',
        ['--fixed-strings', '--line-number', '--no-heading', '--max-count', '5', '--glob', '!node_modules/**', '--glob', '!.git/**', '--', target, absScope],
        { cwd: canonicalRoot, maxBuffer: 4 * 1024 * 1024, timeout: 15_000 },
      );
      return parseRgLines(stdout, canonicalRoot);
    } catch (error) {
      const code = (error as { code?: string | number })?.code;
      return code === 'ENOENT' ? runFallbackFileSearch(this.fileSearch, absScope, target, root) : { citations: [], hitPaths: new Set<string>(), hitLines: [] };
    }
  }

  getTools(): readonly ExplorationToolDefinition[] {
    const symbolIndex = new Map<string, IndexedSymbol>();

    return [
      {
        id: 'code_extract_symbols',
        pack: this.id,
        domain: this.domain,
        role: 'catalog',
        readOnly: true,
        description: 'Extract classes, interfaces, functions, methods, and exports with exact line ranges from discovered source files.',
        parameters: [
          {
            name: 'path',
            prompt: 'Select the source file(s) whose AST symbols you want to index.',
            required: true,
            source: { kind: 'entity_pool', entityKinds: ['path'] },
            beam: { maxFanOut: 4, minProbability: 0.14 },
          },
        ],
        canonicalizeArgs: (args) => canonicalizeExplorationArgs(args, { orderedKeys: ['path'], normalizeValues: { path: normalizeRelativePathArg } }),
        execute: async (args, ctx) => {
          const root = ctx.workspaceRoot ?? '';
          const relPath = String(args.path ?? '');
          if (isSecretLikePath(relPath)) throw new Error(`Access to secret file "${relPath}" is blocked`);
          const absPath = await this.fileValidator.validatePath(resolve(root, relPath), root);
          const symbols = await extractTsSymbols(absPath, relPath);
          const catalogEntries: ExplorationOptionItem[] = symbols.map((sym) => {
            symbolIndex.set(sym.id, sym);
            symbolIndex.set(sym.name, sym);
            return { key: sym.id, value: sym.id, label: `${sym.kind} ${sym.name} (${sym.relPath}:${sym.startLine}-${sym.endLine})` };
          });
          return {
            summary: `Extracted ${symbols.length} symbol(s) from ${relPath}`,
            excerpt: symbols.map((s) => `${s.kind.padEnd(9)} ${s.name} (L${s.startLine}-${s.endLine})`).join('\n') || '(no symbols found)',
            citations: symbols
              .slice(0, 12)
              .map((s) => ({ kind: 'symbol', ref: s.relPath, startLine: s.startLine, endLine: s.endLine, label: `${s.kind} ${s.name}` })),
            harvestedEntities: { symbol: symbols.map((s) => s.name) },
            catalogUpdates: catalogEntries.length > 0 ? { code_symbols: catalogEntries } : undefined,
          };
        },
      },
      {
        id: 'code_read_symbol',
        pack: this.id,
        domain: this.domain,
        role: 'inspect',
        readOnly: true,
        description: 'Read the exact source code body of one or more indexed AST symbols (with optional file imports).',
        parameters: [
          {
            name: 'symbolRef',
            prompt: 'Select the indexed symbol(s) whose implementation body should be inspected.',
            required: true,
            source: { kind: 'catalog', catalogKey: 'code_symbols' },
            beam: { maxFanOut: 3, minProbability: 0.15 },
          },
          {
            name: 'includeImports',
            prompt: 'Include the top import block of the file alongside the symbol body?',
            required: false,
            source: {
              kind: 'boolean_noul',
              trueLabel: 'Yes, include top import statements for dependency context',
              falseLabel: 'No, read only the symbol line range',
              defaultValue: true,
            },
          },
        ],
        execute: async (args, ctx) => {
          const root = ctx.workspaceRoot ?? '';
          const ref = String(args.symbolRef ?? '');
          const indexed = symbolIndex.get(ref);
          if (!indexed) return { summary: `Symbol "${ref}" is not in the active index`, excerpt: '(symbol not indexed)' };
          const absPath = await this.fileValidator.validatePath(resolve(root, indexed.relPath), root);
          const lines = (await readFile(absPath, 'utf8')).split('\n');
          const start = Math.max(1, indexed.startLine - 2);
          const end = Math.min(lines.length, Math.min(indexed.endLine + 2, start + 140));
          const body = lines
            .slice(start - 1, end)
            .map((line, i) => `${start + i}: ${line}`)
            .join('\n');
          const importBlock =
            args.includeImports === true
              ? lines
                  .slice(0, Math.min(40, start - 1))
                  .filter((line) => /^\s*(?:import|from|use|require)/.test(line))
                  .join('\n')
              : '';
          const excerpt = importBlock ? `// Imports:\n${importBlock}\n\n// ${indexed.kind} ${indexed.name}:\n${body}` : body;
          return {
            summary: `Read ${indexed.kind} ${indexed.name} in ${indexed.relPath}:${indexed.startLine}-${indexed.endLine}`,
            excerpt: excerpt.slice(0, 12_000),
            citations: [
              { kind: 'symbol', ref: indexed.relPath, startLine: indexed.startLine, endLine: indexed.endLine, label: `${indexed.kind} ${indexed.name}` },
            ],
          };
        },
      },
      {
        id: 'code_find_references',
        pack: this.id,
        domain: this.domain,
        role: 'probe',
        readOnly: true,
        description: 'Grep the codebase for exact references to a class, function, symbol, endpoint, or error name.',
        parameters: [
          {
            name: 'target',
            prompt: 'Select the grounded symbol, error, endpoint, or term to search across the codebase.',
            required: true,
            source: { kind: 'entity_pool', entityKinds: ['symbol', 'error', 'endpoint', 'term'] },
            beam: { maxFanOut: 3, minProbability: 0.16 },
          },
          {
            name: 'scopeDir',
            prompt: 'Optionally restrict the reference search to a specific directory.',
            required: false,
            source: { kind: 'entity_pool', entityKinds: ['dir'], includeCatalogKeys: ['fs_root_dirs'] },
            allowSkipOption: { description: 'Search the entire workspace.' },
          },
        ],
        canonicalizeArgs: (args) =>
          canonicalizeExplorationArgs(args, { orderedKeys: ['target', 'scopeDir'], normalizeValues: { scopeDir: normalizeRelativePathArg } }),
        execute: async (args, ctx) => {
          const target = String(args.target ?? '').trim();
          const scopeRel = typeof args.scopeDir === 'string' && args.scopeDir.trim() ? args.scopeDir.trim() : '.';
          const { citations, hitPaths, hitLines } = await this.runFindReferences(ctx.workspaceRoot ?? '', target, scopeRel);
          return {
            summary: `Reference search for "${target}" under ${scopeRel}/ found ${hitLines.length} match(es) across ${hitPaths.size} file(s)`,
            excerpt: hitLines.join('\n') || '(no matches found)',
            citations: citations.slice(0, 20),
            harvestedEntities: hitPaths.size > 0 ? { path: [...hitPaths] } : undefined,
          };
        },
      },
      {
        id: 'code_ast_bug_patterns',
        pack: this.id,
        domain: this.domain,
        role: 'probe',
        readOnly: true,
        description: 'Scan TypeScript/JavaScript source files for a specific structural bug or security anti-pattern via AST.',
        parameters: [
          {
            name: 'bugClass',
            prompt: 'Select which structural bug/security pattern class to scan for.',
            required: true,
            source: {
              kind: 'static_enum',
              options: [
                { key: 'empty_catch_or_swallowed_error', value: 'empty_catch_or_swallowed_error', label: 'Empty catch blocks / silently swallowed errors' },
                { key: 'unawaited_async', value: 'unawaited_async', label: 'Promise .then() chains missing .catch() handlers' },
                { key: 'unsafe_shell_or_sql', value: 'unsafe_shell_or_sql', label: 'Interpolated template strings in exec/eval/query calls' },
                {
                  key: 'unchecked_null_or_type_cast',
                  value: 'unchecked_null_or_type_cast',
                  label: 'Unsafe "as any" casts or unguarded non-null (!) assertions',
                },
                { key: 'path_or_auth_boundary', value: 'path_or_auth_boundary', label: 'Filesystem calls directly consuming input/request paths' },
                { key: 'resource_or_listener_leak', value: 'resource_or_listener_leak', label: 'Timers or event listeners without matching cleanup' },
                { key: 'shared_mutable_race', value: 'shared_mutable_race', label: 'Module-level mutable Map/Set shared across async flows' },
              ],
            },
          },
          {
            name: 'scopeDir',
            prompt: 'Optionally scope the AST scan to a specific directory.',
            required: false,
            source: { kind: 'entity_pool', entityKinds: ['dir'], includeCatalogKeys: ['fs_root_dirs'] },
            allowSkipOption: { description: 'Scan from workspace root.' },
          },
        ],
        canonicalizeArgs: (args) =>
          canonicalizeExplorationArgs(args, { orderedKeys: ['bugClass', 'scopeDir'], normalizeValues: { scopeDir: normalizeRelativePathArg } }),
        execute: async (args, ctx) => {
          const bugClass = String(args.bugClass ?? 'empty_catch_or_swallowed_error') as BugPatternId;
          const scopeRel = typeof args.scopeDir === 'string' && args.scopeDir.trim() ? args.scopeDir.trim() : '.';
          const hits = await scanTsBugClass(ctx.workspaceRoot ?? '', scopeRel, bugClass, this.fileValidator);
          const excerpt = hits.map((h) => `${h.relPath}:${h.line} — ${h.detail}\n${h.snippet}`).join('\n---\n') || '(no AST bug-pattern matches)';
          return {
            summary: `AST bug scan "${bugClass}" under ${scopeRel}/ found ${hits.length} candidate(s)`,
            excerpt: excerpt.slice(0, 12_000),
            citations: hits.slice(0, 15).map((h) => ({ kind: 'file', ref: h.relPath, startLine: h.line, endLine: h.line, label: h.detail })),
            harvestedEntities: hits.length > 0 ? { path: [...new Set(hits.map((h) => h.relPath))] } : undefined,
          };
        },
      },
    ];
  }
}
