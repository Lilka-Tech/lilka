import { readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(fileURLToPath(new URL('../../../../', import.meta.url)));
const before = resolve(root, 'docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/U02-U03-preimages-74fd');
const exists = async (p: string) => {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
};
async function source(path: string, baseline: boolean) {
  const saved = resolve(before, relative(root, path));
  return readFile(baseline && (await exists(saved)) ? saved : path, 'utf8');
}
async function modulePath(from: string, specifier: string) {
  const p = specifier.startsWith('@/')
    ? resolve(root, 'src', specifier.slice(2))
    : specifier.startsWith('@client/')
      ? resolve(root, 'src/client', specifier.slice(8))
      : specifier.startsWith('@server/')
        ? resolve(root, 'src/server', specifier.slice(8))
        : specifier.startsWith('.')
          ? resolve(dirname(from), specifier)
          : null;
  if (!p) return null;
  for (const candidate of [p, p.replace(/\.js$/, '.ts'), p.replace(/\.js$/, '.tsx'), p + '.ts', p + '.tsx', resolve(p, 'index.ts'), resolve(p, 'index.tsx')])
    if (await exists(candidate)) return candidate;
  return null;
}
async function graph(baseline: boolean) {
  const visited = new Set<string>();
  const monaco: string[] = [];
  async function visit(path: string) {
    if (visited.has(path)) return;
    visited.add(path);
    const text = await source(path, baseline);
    const ast = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    for (const statement of ast.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      if (statement.isTypeOnly) continue;
      if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
      const specifier = statement.moduleSpecifier.text;
      if (specifier.startsWith('monaco-editor')) monaco.push(relative(root, path));
      const target = await modulePath(path, specifier);
      if (target) await visit(target);
    }
  }
  await visit(resolve(root, 'src/client/lilka/features/projects/views/ProjectWorkPage.tsx'));
  return { sourceModules: visited.size, monacoImporters: [...new Set(monaco)] };
}
const report = {
  classification: 'structural_mechanism_observed_not_Electron_performance',
  note: 'Conservative TypeScript static import/re-export graph; ignores dynamic import calls and runtime import elision. Not packaged asset/paint proof.',
  before: await graph(true),
  candidate: await graph(false),
};
if (!report.before.monacoImporters.length || report.candidate.monacoImporters.length)
  throw new Error('MONACO_STATIC_BOUNDARY_NOT_PROVEN:' + JSON.stringify(report));
const output = process.argv[2];
if (output) await writeFile(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
