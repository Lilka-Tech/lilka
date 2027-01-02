import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { importExternalMemories } from '@/server/lilka/memories/domain/services/dotagents-external-memory-import.service';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';

export async function runImportMemoryScript(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      root: { type: 'string' },
      scope: { type: 'string', default: 'project' },
      output: { type: 'string', short: 'o', default: 'text' },
    },
    strict: true,
    allowPositionals: false,
  });

  const workspaceRoot = resolve(values.root?.trim() || process.cwd());
  const scope = values.scope === 'user' ? 'user' : 'project';
  const targetAgentsRoot = scope === 'user' ? resolveDotAgentsUserRoot() : join(workspaceRoot, '.agents');

  const report = await importExternalMemories({ workspaceRoot, targetAgentsRoot });

  if (values.output === 'json') {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(
      `${[
        `Destino: ${report.targetAgentsRoot}`,
        `Arquivos lidos: ${report.importedFiles.length}`,
        `agents.md atualizado: ${report.updatedAgentsMd ? 'sim' : 'não'}`,
        `memories/brief.md atualizado: ${report.updatedBriefMd ? 'sim' : 'não'}`,
        `Memórias gravadas em memories/work/: ${report.workFiles.length}`,
        `Duplicatas ignoradas: ${report.skippedDuplicates}`,
      ].join('\n')}\n`,
    );
  }
  return 0;
}

if (import.meta.main) {
  runImportMemoryScript(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    });
}
