import { realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { relative } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigGitOperationEntity } from '../entities/tig-git-operation.entity';
import { TigSessionEntity } from '../entities/tig-session.entity';
import { TigCheckpointSource, TigGitOperationStatus, type TigGitMutation } from '../enums/tig.enum';
import { type GitMutationGrant, GitMutationGrantService } from './git-mutation-grant.service';
import { TigCheckpointService } from './tig-checkpoint.service';
import { TigIntegrationService } from './tig-integration.service';
import { runInTigGitExecutionContext } from './tig-git-execution-context';

type TigGitState = Record<string, unknown> & { headSha: string | null; branch: string | null; detached: boolean; status: string };

@Injectable()
export class TigGitGatewayService {
  constructor(
    @InjectRepository(TigGitOperationEntity) private readonly operations: Repository<TigGitOperationEntity>,
    @InjectRepository(ChangeScopeEntity) private readonly scopes: Repository<ChangeScopeEntity>,
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    private readonly grants: GitMutationGrantService,
    private readonly checkpoints: TigCheckpointService,
    private readonly integration: TigIntegrationService,
  ) {}

  async execute<T>(input: {
    grant: GitMutationGrant; operation: TigGitMutation; args: string[]; cwd: string; repositoryId: string;
    shellCommand?: string; execute: () => Promise<T>;
  }): Promise<T> {
    this.grants.assert(input.grant, input.operation, input.args);
    if (input.args.some((arg) => arg.includes('refs/tig/'))) throw new BadRequestException({ code: 'TIG_PRIVATE_REF_PROTECTED', message: 'refs/tig/* são internas e não podem ser operadas pelo agente.' });
    if (input.operation === 'push' && this.pushDestination(input.args) == null) throw new BadRequestException({
      code: 'TIG_PUSH_DESTINATION_REQUIRED', message: 'Push exige remote e branch/refspec explícitos; em detached HEAD use HEAD:<destino>.',
    });
    const scope = await this.requireScope(input.grant.scopeId);
    const session = await this.assertCwd(scope, input.repositoryId, input.cwd);
    const beforeState = await this.readGitState(input.cwd);
    const beforeHeadSha = beforeState.headSha;
    const push = input.operation === 'push' ? this.pushDestination(input.args) : null;
    const record = await this.operations.save(this.operations.create({
      scopeId: scope.id, turnId: input.grant.turnId, authorizationSource: input.grant.source,
      repositoryId: input.repositoryId, operation: input.operation,
      args: input.args, cwd: input.cwd, beforeHeadSha, branch: beforeState.branch, beforeState,
      remote: push?.remote ?? null, refspec: push?.refspec ?? null, status: TigGitOperationStatus.RUNNING,
    }));
    try {
      if (this.isDestructive(input.operation, input.args)) {
        const pre = await this.checkpoints.capture({ cwd: input.cwd, rootId: session.rootId, rootMemberId: session.rootMemberId,
          scopeId: scope.id, sessionId: session.id, repositoryId: input.repositoryId,
          parentCheckpointId: session.currentCheckpointId ?? session.baseCheckpointId, source: TigCheckpointSource.PRE_GIT, executionId: input.grant.turnId });
        record.preCheckpointId = pre.id;
        await this.sessions.update(session.id, { currentCheckpointId: pre.id });
      }
      const result = await runInTigGitExecutionContext({ shellCommand: input.shellCommand }, input.execute);
      const refreshedSession = await this.sessions.findOneByOrFail({ id: session.id });
      const post = await this.checkpoints.capture({ cwd: input.cwd, rootId: session.rootId, rootMemberId: session.rootMemberId,
        scopeId: scope.id, sessionId: session.id, repositoryId: input.repositoryId,
        parentCheckpointId: refreshedSession.currentCheckpointId ?? refreshedSession.baseCheckpointId,
        source: TigCheckpointSource.POST_GIT, executionId: input.grant.turnId });
      await this.sessions.update(session.id, { currentCheckpointId: post.id });
      if (input.operation !== 'fetch') await this.integration.integrate(session.id, post.id);
      record.postCheckpointId = post.id;
      record.afterHeadSha = post.gitHeadSha;
      record.afterState = await this.readGitState(input.cwd);
      record.status = TigGitOperationStatus.SUCCEEDED;
      await this.operations.save(record);
      return result;
    } catch (error) {
      try {
        const refreshedSession = await this.sessions.findOneByOrFail({ id: session.id });
        const post = await this.checkpoints.capture({ cwd: input.cwd, rootId: session.rootId, rootMemberId: session.rootMemberId,
          scopeId: scope.id, sessionId: session.id, repositoryId: input.repositoryId,
          parentCheckpointId: refreshedSession.currentCheckpointId ?? refreshedSession.baseCheckpointId,
          source: TigCheckpointSource.POST_GIT, executionId: input.grant.turnId });
        await this.sessions.update(session.id, { currentCheckpointId: post.id });
        record.postCheckpointId = post.id;
        record.afterHeadSha = post.gitHeadSha;
        record.afterState = await this.readGitState(input.cwd);
      } catch { /* retain the original Git error even if failure-state capture is unavailable */ }
      record.status = TigGitOperationStatus.FAILED;
      record.error = this.sanitize(error);
      await this.operations.save(record);
      throw error;
    }
  }

  private async requireScope(id: string) {
    const scope = await this.scopes.findOneBy({ id });
    if (!scope) throw new BadRequestException({ code: 'TIG_SCOPE_NOT_FOUND', message: 'O scope TIG deste turno não existe.' });
    return scope;
  }

  private async assertCwd(scope: ChangeScopeEntity, repositoryId: string, cwd: string): Promise<TigSessionEntity> {
    const session = await this.sessions.findOneBy({ scopeId: scope.id, repositoryId });
    if (!session) throw new BadRequestException({ code: 'TIG_SESSION_MISSING', message: 'O repositório não possui uma sessão física TIG neste scope.' });
    const [actual, root] = await Promise.all([realpath(cwd), realpath(session.workspacePath)]);
    const child = relative(root, actual);
    if (child.startsWith('..') || child === '' && actual !== root) throw new BadRequestException({ code: 'TIG_CWD_OUTSIDE_SESSION', message: 'Git só pode operar dentro da sessão TIG do scope atual.' });
    return session;
  }

  private async readHead(cwd: string): Promise<string | null> {
    const result = await ExecHelper.execFile('git', ['rev-parse', '--verify', 'HEAD'], { cwd, timeout: 10_000 });
    return result.exitCode === 0 ? result.stdout.trim() : null;
  }

  private async readGitState(cwd: string): Promise<TigGitState> {
    const [headSha, branchResult, statusResult, cachedDiff, refs, remotes, stash, submodules, upstream] = await Promise.all([
      this.readHead(cwd),
      ExecHelper.execFile('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['status', '--porcelain=v2', '--branch'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['diff', '--cached', '--binary'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/remotes', 'refs/tags'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['remote', '-v'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['stash', 'list', '--format=%H %gd'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['submodule', 'status', '--recursive'], { cwd, timeout: 20_000 }),
      ExecHelper.execFile('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], { cwd, timeout: 10_000 }),
    ]);
    const branch = branchResult.exitCode === 0 ? branchResult.stdout.trim() : null;
    return {
      headSha, branch, detached: !branch, status: statusResult.stdout.slice(0, 100_000),
      indexDiffHash: createHash('sha256').update(cachedDiff.stdout).digest('hex'),
      refs: refs.stdout.slice(0, 100_000),
      remotes: this.sanitize(remotes.stdout).slice(0, 50_000),
      stash: stash.stdout.slice(0, 50_000),
      submodules: submodules.stdout.slice(0, 50_000),
      upstream: upstream.exitCode === 0 ? upstream.stdout.trim() : null,
    };
  }

  private pushDestination(args: string[]): { remote: string; refspec: string } | null {
    const argv = args[0] === 'push' ? args.slice(1) : args;
    const positional = argv.filter((arg) => !arg.startsWith('-'));
    return positional.length >= 2 ? { remote: positional[0], refspec: positional[1] } : null;
  }

  private isDestructive(operation: TigGitMutation, args: string[]) {
    return operation === 'reset' || operation === 'clean' || operation === 'rebase' || operation === 'restore' || operation === 'remove'
      || operation === 'worktree' || (operation === 'push' && args.some((arg) => arg.startsWith('--force')));
  }

  private sanitize(error: unknown): string {
    return (error instanceof Error ? error.message : String(error)).replaceAll(/(?:https?:\/\/)[^\s@]+@/g, 'https://***@').slice(0, 2000);
  }
}
