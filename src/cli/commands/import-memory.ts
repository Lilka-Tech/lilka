import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { importExternalMemories } from '@/server/lilka/memories/domain/services/dotagents-external-memory-import.service';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { CLI_EXIT_CODES, type CliIo } from '../types';

export async function executeImportMemoryCommand(argv: string[], io: CliIo): Promise<number> {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        root: { type: 'string' },
        cwd: { type: 'string' },
        scope: { type: 'string', default: 'project' },
        output: { type: 'string', short: 'o', default: 'text' },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: true,
      strict: true,
    });

    if (values.help) {
      io.stdoutWrite('Usage: lilka import-memory [--root <dir>] [--scope project|user] [--output text|json]\n');
      return CLI_EXIT_CODES.completed;
    }

    const workspaceRoot = resolve(values.root?.trim() || values.cwd?.trim() || process.cwd());
    const scope = values.scope === 'user' ? 'user' : 'project';
    const targetAgentsRoot = scope === 'user' ? resolveDotAgentsUserRoot() : join(workspaceRoot, '.agents');
    const report = await importExternalMemories({ workspaceRoot, targetAgentsRoot });

    if (values.output === 'json') {
      io.stdoutWrite(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      io.stdoutWrite(
        `Imported ${report.importedFiles.length} source(s) into ${report.targetAgentsRoot} (agents.md=${report.updatedAgentsMd}, BRIEF.md=${report.updatedBriefMd}, work=${report.workFiles.length}).\n`,
      );
    }
    return CLI_EXIT_CODES.completed;
  } catch (error) {
    io.stderrWrite(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
    return CLI_EXIT_CODES.configError;
  }
}
