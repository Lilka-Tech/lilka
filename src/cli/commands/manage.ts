import { CLI_EXIT_CODES, type CliCommandContext, type CliCommandHandler, type CliGlobalOptions, type CliIo } from '../types';
import { handleAcps } from './manage/acps';
import { handleAgents } from './manage/agents';
import { handleDoctor } from './manage/doctor';
import { formatManageHelp } from './manage/help';
import { handleLines } from './manage/lines';
import { handleMcps } from './manage/mcps';
import { handleModels } from './manage/models';
import { handleProjects } from './manage/projects';
import { handleProviders } from './manage/providers';
import { createFallbackIo, extractGlobalFlagsFromArgs, MANAGE_COMMANDS, type ManageCommandName, type ManageCommandOptions } from './manage/shared';
import { handleSkills } from './manage/skills';

export { formatManageHelp, MANAGE_COMMANDS, type ManageCommandName, type ManageCommandOptions };

type ManageCommandExecutor = (subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions) => Promise<number>;

const MANAGE_COMMAND_HANDLERS: Readonly<Record<ManageCommandName, ManageCommandExecutor>> = {
  projects: handleProjects,
  agents: handleAgents,
  lines: handleLines,
  models: handleModels,
  providers: handleProviders,
  skills: handleSkills,
  mcps: handleMcps,
  acps: handleAcps,
  doctor: handleDoctor,
};

/**
 * Dispatches Tier 2 management subcommands (`projects`, `agents`, `lines`,
 * `models`, `providers`, `skills`, `mcps`, `acps`, `doctor`).
 */
export async function runManageCommand(
  command: ManageCommandName,
  subArgs: string[],
  global: CliGlobalOptions,
  io?: CliIo,
  options: ManageCommandOptions = {},
): Promise<number> {
  const effectiveIo = io ?? createFallbackIo();
  const { remainingArgs, global: mergedGlobal } = extractGlobalFlagsFromArgs(subArgs, global);

  if (mergedGlobal.help) {
    effectiveIo.stdoutWrite(formatManageHelp(command));
    return CLI_EXIT_CODES.completed;
  }

  return MANAGE_COMMAND_HANDLERS[command](remainingArgs, mergedGlobal, effectiveIo, options);
}

const DEFAULT_GLOBAL_OPTIONS: CliGlobalOptions = {
  ephemeral: false,
  noHooks: false,
  unrestrictedFs: false,
  quiet: false,
  output: 'text',
  help: false,
  version: false,
};

function isMatchingCommandToken(token: string, command: ManageCommandName): boolean {
  return !token.startsWith('-') && token.toLowerCase() === command;
}

function stripCommandToken(argv: string[], command: ManageCommandName): string[] {
  let removed = false;
  const result: string[] = [];
  for (const token of argv) {
    if (!removed && isMatchingCommandToken(token, command)) {
      removed = true;
      continue;
    }
    result.push(token);
  }
  return result;
}

/**
 * Registers all Tier 2 management subcommands with `src/cli/main.ts`'s
 * `registerCliCommand(name, handler)` hook in a single call.
 */
export function registerTier2ManageCommands(registerFn: (name: string, handler: CliCommandHandler) => void): void {
  for (const command of MANAGE_COMMANDS) {
    registerFn(command, async (argv: string[], context: CliCommandContext): Promise<number> => {
      const subArgs = stripCommandToken(argv, command);
      return runManageCommand(command, subArgs, DEFAULT_GLOBAL_OPTIONS, context.io, {
        runtime: context.runtime,
        signal: context.signal,
      });
    });
  }
}
