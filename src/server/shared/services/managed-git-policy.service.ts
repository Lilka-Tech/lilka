import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { isTigShellCommandAuthorized } from '@/server/lilka/tig/domain/services/tig-git-execution-context';

const MUTATING_GIT_SUBCOMMANDS = new Set([
  'add',
  'am',
  'apply',
  'branch',
  'checkout',
  'cherry-pick',
  'clean',
  'commit',
  'fetch',
  'merge',
  'mv',
  'pull',
  'push',
  'rebase',
  'reset',
  'restore',
  'revert',
  'rm',
  'stash',
  'switch',
  'tag',
  'update-ref',
  'worktree',
]);

export class ManagedGitMutationError extends BadRequestException {
  constructor(subcommand: string) {
    super({
      code: 'TIG_GIT_GRANT_REQUIRED',
      message: `A operação Git “${subcommand}” precisa passar pelo gateway TIG com autorização explícita do turno atual.`,
    });
  }
}

@Injectable()
export class ManagedGitPolicyService {
  assertToolAllowed(toolName: string): void {
    if (!toolName.startsWith('git_')) return;
    const readOnly = new Set(['git_status', 'git_diff', 'git_log', 'git_show', 'git_blame', 'git_rev_parse', 'git_branch_list', 'git_stash_list']);
    if (!readOnly.has(toolName)) throw new ManagedGitMutationError(toolName.slice(4).replaceAll('_', '-'));
  }

  assertShellCommandAllowed(command: string): void {
    if (isTigShellCommandAuthorized(command)) return;
    // Covers direct Git invocations, absolute binaries and commands following
    // shell separators. Filesystem sandboxing is the second line of defense for
    // indirect child_process/script invocations.
    const pattern = /(?:^|[;&|()\n]\s*)(?:env\s+(?:[A-Za-z_][A-Za-z0-9_]*=[^\s]+\s+)*)?(?:[^\s;&|()]*\/)?git\s+([A-Za-z][\w-]*)/g;
    for (const match of command.matchAll(pattern)) this.assertSubcommandAllowed(match[1]);
  }

  assertExecutableAllowed(command: string, args: string[]): void {
    const executable = command.replaceAll('\\', '/').split('/').at(-1)?.toLowerCase();
    if (executable === 'git') this.assertSubcommandAllowed(this.firstSubcommand(args));
  }

  sandboxShellCommand(command: string, workspaceCwd: string): string {
    const sandbox = this.sandboxProcess(workspaceCwd);
    return `${sandbox.shell} ${sandbox.args.map((arg) => this.shellQuote(arg)).join(' ')} /bin/zsh -lc ${this.shellQuote(`GIT_OPTIONAL_LOCKS=0 ${command}`)}`;
  }

  sandboxProcess(workspaceCwd: string, deniedReadPaths: string[] = []): { shell: string; args: string[]; env: Record<string, string> } {
    if (process.platform !== 'darwin') {
      throw new BadRequestException({
        code: 'MANAGED_WORKSPACE_SANDBOX_UNAVAILABLE',
        message: `Mutable shell execution is blocked because Git metadata enforcement is unavailable on ${process.platform}.`,
      });
    }
    const root = realpathSync(resolve(workspaceCwd));
    const deniedGitPaths = this.gitMetadataPaths(root).map((path) => `(deny file-write* (subpath "${this.sandboxLiteral(path)}"))`);
    const rootArtifacts = basename(dirname(root)) === 'terminals' ? dirname(dirname(root)) : null;
    const deniedRootReads = rootArtifacts
      ? [`(deny file-read* (require-all (subpath "${this.sandboxLiteral(rootArtifacts)}") (require-not (subpath "${this.sandboxLiteral(root)}"))))`]
      : [];
    const deniedReads = deniedReadPaths.map((path) => `(deny file-read* (subpath "${this.sandboxLiteral(resolve(path))}"))`);
    const profile = ['(version 1)', '(allow default)', `(deny file-write* (require-not (subpath "${this.sandboxLiteral(root)}")))`, ...deniedGitPaths, ...deniedRootReads, ...deniedReads].join(
      ' ',
    );
    return { shell: '/usr/bin/sandbox-exec', args: ['-p', profile], env: { GIT_OPTIONAL_LOCKS: '0' } };
  }

  private firstSubcommand(args: string[]): string {
    return args.find((arg) => !arg.startsWith('-'))?.toLowerCase() ?? '';
  }

  private assertSubcommandAllowed(subcommand: string): void {
    const normalized = subcommand.toLowerCase();
    if (MUTATING_GIT_SUBCOMMANDS.has(normalized)) throw new ManagedGitMutationError(normalized);
  }

  private gitMetadataPaths(workspaceRoot: string): string[] {
    const dotGit = resolve(workspaceRoot, '.git');
    try {
      if (statSync(dotGit).isDirectory()) return [realpathSync(dotGit)];
      const pointer = readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)\s*$/i)?.[1];
      if (!pointer) return [dotGit];
      const gitDir = realpathSync(resolve(workspaceRoot, pointer));
      try {
        const commonPointer = readFileSync(resolve(gitDir, 'commondir'), 'utf8').trim();
        return [dotGit, gitDir, realpathSync(resolve(gitDir, commonPointer))];
      } catch {
        return [dotGit, gitDir];
      }
    } catch {
      return [dotGit];
    }
  }

  private sandboxLiteral(value: string): string {
    return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  }

  private shellQuote(value: string): string {
    return `'${value.replaceAll("'", `'"'"'`)}'`;
  }
}
