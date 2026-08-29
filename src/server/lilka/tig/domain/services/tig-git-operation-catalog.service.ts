import { Injectable } from '@nestjs/common';
import type { TigGitMutation } from '../enums/tig.enum';

export type TigGitToolOperation = { operation: TigGitMutation; argv: string[]; operations?: Array<{ operation: TigGitMutation; argv: string[] }>; shellCommand?: string };

@Injectable()
export class TigGitOperationCatalogService {
  resolveArgv(argv: string[]): TigGitToolOperation | null {
    const operation = this.operationFor(this.subcommand(argv));
    return operation ? { operation, argv } : null;
  }
  resolve(toolName: string, input: Record<string, unknown>): TigGitToolOperation | null {
    if (toolName === 'run_shell' && typeof input.command === 'string') return this.resolveShell(input.command);
    const value = (name: string) => input[name] == null ? [] : [String(input[name])];
    const files = Array.isArray(input.files) ? input.files.map(String) : [];
    const definitions: Record<string, () => TigGitToolOperation> = {
      git_add: () => ({ operation: 'stage', argv: ['add', '--', ...files] }),
      git_commit: () => ({ operation: 'commit', argv: ['commit', '-m', ...value('message')] }),
      git_reset: () => ({ operation: 'reset', argv: ['reset', `--${String(input.mode ?? 'mixed')}`, String(input.commit ?? 'HEAD')] }),
      git_reset_hard: () => ({ operation: 'reset', argv: ['reset', '--hard'] }),
      git_branch_create: () => ({ operation: 'branch', argv: ['branch', ...value('name')] }),
      git_branch_checkout: () => ({ operation: 'checkout', argv: ['checkout', ...value('name')] }),
      git_branch_delete: () => ({ operation: 'branch', argv: ['branch', '-d', ...value('name')] }),
      git_branch_merge: () => ({ operation: 'merge', argv: ['merge', ...value('name')] }),
      git_push: () => ({ operation: 'push', argv: ['push', ...value('remote'), ...value('branch')] }),
      git_pull: () => ({ operation: 'pull', argv: ['pull', ...value('remote'), ...value('branch')] }),
      git_fetch: () => ({ operation: 'fetch', argv: ['fetch', ...value('remote')] }),
      git_clone: () => ({ operation: 'clone', argv: ['clone', ...value('repo'), ...value('path')] }),
      git_stash: () => ({ operation: 'stash', argv: input.message ? ['stash', 'push', '-m', String(input.message)] : ['stash', 'push'] }),
      git_stash_pop: () => ({ operation: 'stash', argv: ['stash', 'pop'] }),
      git_stash_apply: () => ({ operation: 'stash', argv: ['stash', 'apply'] }),
      git_stash_drop: () => ({ operation: 'stash', argv: ['stash', 'drop'] }),
      git_tag_create: () => ({ operation: 'tag', argv: input.message ? ['tag', '-a', String(input.name), '-m', String(input.message)] : ['tag', ...value('name')] }),
      git_tag_delete: () => ({ operation: 'tag', argv: ['tag', '-d', ...value('name')] }),
    };
    return definitions[toolName]?.() ?? null;
  }

  private resolveShell(command: string): TigGitToolOperation | null {
    const operations: Array<{ operation: TigGitMutation; argv: string[] }> = [];
    const pattern = /(?:^|[;&|()\n]\s*)(?:env\s+(?:[A-Za-z_][A-Za-z0-9_]*=[^\s]+\s+)*)?(?:[^\s;&|()]*\/)?git\s+([^;&|()\n]+)/g;
    for (const match of command.matchAll(pattern)) {
      const argv = match[1].trim().split(/\s+/).filter(Boolean);
      const subcommand = this.subcommand(argv);
      const operation = this.operationFor(subcommand);
      if (operation) operations.push({ operation, argv });
    }
    const first = operations[0];
    return first ? { ...first, operations, shellCommand: command } : null;
  }

  private operationFor(subcommand: string): TigGitMutation | undefined {
    const mutations: Record<string, TigGitMutation> = {
      add: 'stage', am: 'apply', apply: 'apply', branch: 'branch', checkout: 'checkout', switch: 'checkout',
      commit: 'commit', merge: 'merge', rebase: 'rebase', fetch: 'fetch', pull: 'pull', push: 'push',
      stash: 'stash', tag: 'tag', reset: 'reset', clean: 'clean', clone: 'clone',
      'cherry-pick': 'cherry_pick', restore: 'restore', revert: 'revert', rm: 'remove', mv: 'move', worktree: 'worktree',
      remote: 'remote', config: 'config',
    };
    return mutations[subcommand];
  }

  private subcommand(argv: string[]): string {
    for (let index = 0; index < argv.length; index += 1) {
      const value = argv[index];
      if (value === '-C' || value === '-c' || value === '--git-dir' || value === '--work-tree' || value === '--namespace') { index += 1; continue; }
      if (value.startsWith('--git-dir=') || value.startsWith('--work-tree=') || value.startsWith('--namespace=')) continue;
      if (!value.startsWith('-')) return value.toLowerCase();
    }
    return '';
  }
}
