import { BadRequestException, Injectable } from '@nestjs/common';
import type { TigGitMutation } from '../enums/tig.enum';

export interface GitMutationGrant {
  source: 'USER_MESSAGE' | 'USER_TERMINAL' | 'USER_UI';
  turnId: string;
  scopeId: string;
  operations: ReadonlySet<TigGitMutation>;
  destructive: ReadonlySet<'force_push' | 'reset_hard' | 'clean' | 'delete_ref' | 'destructive_rebase'>;
  expiresAt: number;
}

const OP_PATTERNS: Array<[TigGitMutation, RegExp]> = [
  ['stage', /\b(stage|staging|git add|adicione? (?:ao )?stage)\b/i],
  ['commit', /\b(commit|commitar|commite|crie um commit)\b/i],
  ['branch', /\b(branch|ramo|crie? (?:uma )?branch)\b/i],
  ['checkout', /\b(checkout|switch|troque? (?:de )?branch)\b/i],
  ['merge', /\bmerge|mescl(?:ar|e)\b/i],
  ['rebase', /\brebase\b/i],
  ['fetch', /\bfetch\b/i],
  ['pull', /\bpull|atualiz(?:ar|e) (?:do )?remoto\b/i],
  ['push', /\bpush|envie? (?:para|pro) (?:o )?remoto|publique? (?:a )?branch\b/i],
  ['stash', /\bstash\b/i],
  ['tag', /\btag|etiqueta git\b/i],
  ['reset', /\breset\b/i],
  ['clean', /\b(?:git )?clean\b/i],
  ['clone', /\bclone|clonar|clone o reposit[oó]rio\b/i],
  ['apply', /\b(?:git )?(?:apply|am)\b/i],
  ['cherry_pick', /\bcherry-pick\b/i],
  ['revert', /\b(?:git )?revert\b/i],
  ['restore', /\b(?:git )?restore\b/i],
  ['move', /\b(?:git )?mv\b/i],
  ['remove', /\b(?:git )?rm\b/i],
  ['worktree', /\b(?:git )?worktree\b/i],
  ['remote', /\b(?:git )?remote\b/i],
  ['config', /\b(?:git )?config\b/i],
];

@Injectable()
export class GitMutationGrantService {
  private readonly active = new Map<string, GitMutationGrant>();

  issue(input: { turnId: string; scopeId: string; userInstruction: string }): GitMutationGrant {
    const grant = this.derive(input);
    this.active.set(this.key(input.turnId, input.scopeId), grant);
    return grant;
  }

  issueTerminal(input: { terminalSessionId: string; scopeId: string }): GitMutationGrant {
    const grant: GitMutationGrant = {
      source: 'USER_TERMINAL',
      turnId: `terminal:${input.terminalSessionId}`,
      scopeId: input.scopeId,
      operations: new Set<TigGitMutation>([
        'stage',
        'commit',
        'branch',
        'checkout',
        'merge',
        'rebase',
        'fetch',
        'pull',
        'push',
        'stash',
        'tag',
        'reset',
        'clean',
        'clone',
        'apply',
        'cherry_pick',
        'revert',
        'restore',
        'move',
        'remove',
        'worktree',
        'remote',
        'config',
      ]),
      destructive: new Set(['force_push', 'reset_hard', 'clean', 'delete_ref', 'destructive_rebase']),
      expiresAt: Number.MAX_SAFE_INTEGER,
    };
    this.active.set(this.key(grant.turnId, grant.scopeId), grant);
    return grant;
  }

  issueUi(input: { operationId: string; scopeId: string; operation: TigGitMutation }): GitMutationGrant {
    const grant: GitMutationGrant = {
      source: 'USER_UI',
      turnId: `ui:${input.operationId}`,
      scopeId: input.scopeId,
      operations: new Set([input.operation]),
      destructive: new Set(),
      expiresAt: Date.now() + 60_000,
    };
    this.active.set(this.key(grant.turnId, grant.scopeId), grant);
    return grant;
  }

  require(turnId: string, scopeId: string, operation: TigGitMutation, args: string[] = []): GitMutationGrant {
    const grant = this.active.get(this.key(turnId, scopeId));
    this.assert(grant, operation, args);
    return grant!;
  }

  revoke(turnId: string, scopeId: string): void {
    this.active.delete(this.key(turnId, scopeId));
  }

  derive(input: { turnId: string; scopeId: string; userInstruction: string }): GitMutationGrant {
    const text = input.userInstruction;
    const operations = new Set<TigGitMutation>();
    for (const [operation, pattern] of OP_PATTERNS) if (pattern.test(text)) operations.add(operation);
    if (/\b(?:open|create|abra|crie) (?:(?:a|um|uma) )?(?:pull request|pr)\b/i.test(text)) {
      operations.add('stage');
      operations.add('commit');
      operations.add('branch');
      operations.add('push');
    }
    if (operations.has('commit')) operations.add('stage');
    const destructive = new Set<GitMutationGrant['destructive'] extends ReadonlySet<infer T> ? T : never>();
    if (/\b(?:force push|push --force(?:-with-lease)?|force-push)\b/i.test(text)) destructive.add('force_push');
    if (/\b(?:reset --hard|hard reset)\b/i.test(text)) destructive.add('reset_hard');
    if (/\b(?:git clean|clean -[a-z]*f)\b/i.test(text)) destructive.add('clean');
    if (/\b(?:delete|remove|apague|exclua) (?:a )?(?:branch|tag)\b/i.test(text)) destructive.add('delete_ref');
    if (/\b(?:destructive rebase|rebase destrutivo|rebase --onto)\b/i.test(text)) destructive.add('destructive_rebase');
    return { source: 'USER_MESSAGE', ...input, operations, destructive, expiresAt: Date.now() + 30 * 60_000 };
  }

  assert(grant: GitMutationGrant | undefined, operation: TigGitMutation, args: string[] = []): void {
    if (!grant || grant.expiresAt <= Date.now() || !grant.operations.has(operation)) {
      throw new BadRequestException({
        code: 'TIG_GIT_GRANT_REQUIRED',
        message: `A operação Git “${operation}” precisa ser solicitada explicitamente pelo usuário neste turno.`,
      });
    }
    const joined = args.join(' ');
    if (/--force(?:-with-lease)?\b/.test(joined) && !grant.destructive.has('force_push')) this.denyDestructive('force push');
    if (operation === 'reset' && /--hard\b/.test(joined) && !grant.destructive.has('reset_hard')) this.denyDestructive('reset --hard');
    if (operation === 'clean' && /(?:^|\s)-[^\s]*f/.test(joined) && !grant.destructive.has('clean')) this.denyDestructive('git clean');
    if (/(?:^|\s)(?:-d|--delete)(?:\s|$)/.test(joined) && !grant.destructive.has('delete_ref')) this.denyDestructive('exclusão de branch/tag');
  }

  private denyDestructive(operation: string): never {
    throw new BadRequestException({
      code: 'TIG_DESTRUCTIVE_GIT_GRANT_REQUIRED',
      message: `${operation} exige uma solicitação explícita correspondente neste turno.`,
    });
  }

  private key(turnId: string, scopeId: string): string {
    return `${turnId}:${scopeId}`;
  }
}
