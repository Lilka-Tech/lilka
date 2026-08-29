import { createHash, randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { relative } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ChangeScopeRepositoryEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope-repository.entity';
import { WorkspaceLeaseEntity } from '@/server/lilka/change-scopes/domain/entities/workspace-lease.entity';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { isUserFacingGitBranch } from '@/server/shared/helpers/git-branch.helper';
import { TigGitOperationEntity } from '../entities/tig-git-operation.entity';
import { TigSessionEntity } from '../entities/tig-session.entity';
import { TigCheckpointSource, type TigGitMutation, TigGitOperationStatus } from '../enums/tig.enum';
import { type GitMutationGrant, GitMutationGrantService } from './git-mutation-grant.service';
import { TigCheckpointService } from './tig-checkpoint.service';
import { runInTigGitExecutionContext } from './tig-git-execution-context';
import { TigIntegrationService } from './tig-integration.service';

type TigGitState = Record<string, unknown> & { headSha: string | null; branch: string | null; detached: boolean; status: string };

@Injectable()
export class TigGitGatewayService {
  private readonly baseSwitchQueues = new Map<string, Promise<unknown>>();
  constructor(
    @InjectRepository(TigGitOperationEntity) private readonly operations: Repository<TigGitOperationEntity>,
    @InjectRepository(ChangeScopeEntity) private readonly scopes: Repository<ChangeScopeEntity>,
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    @InjectRepository(ChangeScopeRepositoryEntity) private readonly scopeRepositories: Repository<ChangeScopeRepositoryEntity>,
    @InjectRepository(WorkspaceLeaseEntity) private readonly leases: Repository<WorkspaceLeaseEntity>,
    private readonly grants: GitMutationGrantService,
    private readonly checkpoints: TigCheckpointService,
    private readonly integration: TigIntegrationService,
  ) {}

  async switchScopeBase(input: { scopeId: string; repositoryId: string; branch: string }): Promise<void> {
    const key = `${input.scopeId}:${input.repositoryId}`;
    const previous = this.baseSwitchQueues.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => this.switchScopeBaseSerialized(input));
    this.baseSwitchQueues.set(key, next);
    return next.finally(() => {
      if (this.baseSwitchQueues.get(key) === next) this.baseSwitchQueues.delete(key);
    });
  }

  async runUiAction(input: { scopeId: string; repositoryId: string; action: 'commit' | 'pull' | 'push'; message?: string }): Promise<void> {
    const scope = await this.requireScope(input.scopeId);
    const session = await this.sessions.findOneBy({ scopeId: scope.id, repositoryId: input.repositoryId });
    if (!session || session.driver !== 'git') this.block('TIG_GIT_SESSION_MISSING', 'O repositório não possui uma sessão Git ativa neste trabalho.');
    const activeLeases = await this.leases.count({ where: { scopeId: scope.id, releasedAt: IsNull() } });
    if (activeLeases > 0) this.block('TIG_GIT_SCOPE_BUSY', 'Aguarde o agente terminar antes de operar o Git.');
    const operationId = randomUUID();
    const grant = this.grants.issueUi({ operationId, scopeId: scope.id, operation: input.action });
    try {
      if (input.action === 'commit') {
        const message = input.message?.trim();
        if (!message) this.block('TIG_GIT_COMMIT_MESSAGE_REQUIRED', 'Informe uma mensagem para o commit.');
        const status = await ExecHelper.execFile('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: session.workspacePath, timeout: 10_000 });
        if (!status.stdout.trim()) this.block('TIG_GIT_NOTHING_TO_COMMIT', 'Não há alterações para criar um commit.');
        const args = ['commit', '-m', message];
        await this.execute({
          grant,
          operation: 'commit',
          args,
          cwd: session.workspacePath,
          repositoryId: session.repositoryId,
          execute: async () => {
            const staged = await ExecHelper.execFile('git', ['add', '--all'], { cwd: session.workspacePath, timeout: 30_000 });
            if (staged.exitCode !== 0) throw new Error(staged.stderr.trim());
            const committed = await ExecHelper.execFile('git', args, { cwd: session.workspacePath, timeout: 30_000 });
            if (committed.exitCode !== 0) throw new Error(committed.stderr.trim());
          },
        });
        return;
      }
      const branch = session.baseBranch;
      if (!branch || !isUserFacingGitBranch(branch)) this.block('TIG_GIT_BRANCH_INVALID', 'Escolha uma base Git válida antes desta operação.');
      if (input.action === 'push') {
        const args = ['push', 'origin', `HEAD:refs/heads/${branch}`];
        await this.execute({
          grant,
          operation: 'push',
          args,
          cwd: session.workspacePath,
          repositoryId: session.repositoryId,
          execute: async () => {
            const result = await ExecHelper.execFile('git', args, { cwd: session.workspacePath, timeout: 120_000 });
            if (result.exitCode !== 0) throw new Error(result.stderr.trim());
          },
        });
        return;
      }
      const status = await ExecHelper.execFile('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: session.workspacePath, timeout: 10_000 });
      if (status.stdout.trim()) this.block('TIG_GIT_CHECKOUT_DIRTY', 'Crie um commit ou revise as alterações antes de executar pull.');
      const args = ['pull', 'origin', branch];
      await this.execute({
        grant,
        operation: 'pull',
        args,
        cwd: session.workspacePath,
        repositoryId: session.repositoryId,
        execute: async () => {
          const fetched = await ExecHelper.execFile('git', ['fetch', 'origin', branch], { cwd: session.workspacePath, timeout: 120_000 });
          if (fetched.exitCode !== 0) throw new Error(fetched.stderr.trim());
          const merged = await ExecHelper.execFile('git', ['merge', '--no-edit', 'FETCH_HEAD'], { cwd: session.workspacePath, timeout: 120_000 });
          if (merged.exitCode !== 0) throw new Error(merged.stderr.trim());
        },
      });
    } finally {
      this.grants.revoke(grant.turnId, grant.scopeId);
    }
  }

  private async switchScopeBaseSerialized(input: { scopeId: string; repositoryId: string; branch: string }): Promise<void> {
    const branch = input.branch.trim();
    if (!isUserFacingGitBranch(branch)) this.block('TIG_GIT_BRANCH_INVALID', 'A branch Git selecionada não é válida ou pertence internamente ao Lilka.');
    const scope = await this.requireScope(input.scopeId);
    const mutableStatuses = new Set([
      ChangeScopeStatus.ACTIVE,
      ChangeScopeStatus.QUIESCENT,
      ChangeScopeStatus.REVIEW_PENDING,
      ChangeScopeStatus.INTEGRATION_PENDING,
    ]);
    if (!mutableStatuses.has(scope.status)) this.block('TIG_GIT_SCOPE_READ_ONLY', 'O trabalho atual não permite trocar a base Git neste estado.');
    const session = await this.sessions.findOneBy({ scopeId: scope.id, repositoryId: input.repositoryId });
    if (!session || session.driver !== 'git') this.block('TIG_GIT_SESSION_MISSING', 'O repositório não possui uma sessão Git ativa neste trabalho.');
    const activeLeases = await this.leases.count({ where: { scopeId: scope.id, releasedAt: IsNull() } });
    if (activeLeases > 0) this.block('TIG_GIT_SCOPE_BUSY', 'Aguarde o agente terminar antes de trocar a base Git.');
    const status = await ExecHelper.execFile('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: session.workspacePath, timeout: 10_000 });
    if (status.exitCode !== 0) this.block('TIG_GIT_STATUS_FAILED', status.stderr.trim() || 'Não foi possível verificar o estado Git do trabalho.');
    if (status.stdout.trim())
      this.block('TIG_GIT_CHECKOUT_DIRTY', 'Há alterações locais neste trabalho. Revise ou conclua essas alterações antes de trocar a base Git.');
    const branches = await this.localBranches(session.workspacePath);
    if (!branches.includes(branch)) this.block('TIG_GIT_BRANCH_NOT_FOUND', `A branch local “${branch}” não existe neste repositório.`);
    if (session.baseBranch === branch) return;

    const operationId = randomUUID();
    const grant = this.grants.issueUi({ operationId, scopeId: scope.id, operation: 'checkout' });
    const args = ['switch', '--detach', branch];
    const beforeState = await this.readGitState(session.workspacePath);
    const record = await this.operations.save(
      this.operations.create({
        scopeId: scope.id,
        turnId: grant.turnId,
        authorizationSource: grant.source,
        repositoryId: input.repositoryId,
        operation: 'checkout',
        args,
        cwd: session.workspacePath,
        beforeHeadSha: beforeState.headSha,
        branch: beforeState.branch,
        beforeState,
        status: TigGitOperationStatus.RUNNING,
      }),
    );
    try {
      this.grants.assert(grant, 'checkout', args);
      const pre = await this.checkpoints.capture({
        cwd: session.workspacePath,
        rootId: session.rootId,
        rootMemberId: session.rootMemberId,
        scopeId: scope.id,
        sessionId: session.id,
        repositoryId: session.repositoryId,
        parentCheckpointId: session.currentCheckpointId ?? session.baseCheckpointId,
        source: TigCheckpointSource.PRE_GIT,
        executionId: grant.turnId,
      });
      record.preCheckpointId = pre.id;
      await this.sessions.update(session.id, { currentCheckpointId: pre.id });
      const switched = await ExecHelper.execFile('git', args, { cwd: session.workspacePath, timeout: 30_000 });
      if (switched.exitCode !== 0) throw new Error(switched.stderr.trim() || `Não foi possível selecionar a branch ${branch}.`);
      const post = await this.checkpoints.capture({
        cwd: session.workspacePath,
        rootId: session.rootId,
        rootMemberId: session.rootMemberId,
        scopeId: scope.id,
        sessionId: session.id,
        repositoryId: session.repositoryId,
        parentCheckpointId: pre.id,
        source: TigCheckpointSource.POST_GIT,
        executionId: grant.turnId,
      });
      await this.sessions.update(session.id, { baseCheckpointId: post.id, currentCheckpointId: post.id, baseBranch: branch });
      await this.scopeRepositories.update(
        { scopeId: scope.id, repositoryId: session.repositoryId },
        { baseSha: post.checkpointCommitSha, headSha: post.gitHeadSha },
      );
      if (scope.tigSessionId === session.id) {
        await this.scopes.update(scope.id, {
          rootCheckpointId: post.id,
          currentCheckpointId: post.id,
          baseSha: post.checkpointCommitSha,
          headSha: post.gitHeadSha,
          gitHeadSha: post.gitHeadSha,
        });
      }
      record.postCheckpointId = post.id;
      record.afterHeadSha = post.gitHeadSha;
      record.afterState = await this.readGitState(session.workspacePath);
      record.status = TigGitOperationStatus.SUCCEEDED;
      await this.operations.save(record);
    } catch (error) {
      record.status = TigGitOperationStatus.FAILED;
      record.error = this.sanitize(error);
      record.afterState = await this.readGitState(session.workspacePath).catch(() => null);
      await this.operations.save(record);
      throw error;
    } finally {
      this.grants.revoke(grant.turnId, grant.scopeId);
    }
  }

  async execute<T>(input: {
    grant: GitMutationGrant;
    operation: TigGitMutation;
    args: string[];
    cwd: string;
    repositoryId: string;
    shellCommand?: string;
    execute: () => Promise<T>;
  }): Promise<T> {
    this.grants.assert(input.grant, input.operation, input.args);
    if (input.args.some((arg) => arg.includes('refs/tig/')))
      throw new BadRequestException({ code: 'TIG_PRIVATE_REF_PROTECTED', message: 'refs/tig/* são internas e não podem ser operadas pelo agente.' });
    if (input.operation === 'push' && this.pushDestination(input.args) == null)
      throw new BadRequestException({
        code: 'TIG_PUSH_DESTINATION_REQUIRED',
        message: 'Push exige remote e branch/refspec explícitos; em detached HEAD use HEAD:<destino>.',
      });
    const scope = await this.requireScope(input.grant.scopeId);
    const session = await this.assertCwd(scope, input.repositoryId, input.cwd);
    const beforeState = await this.readGitState(input.cwd);
    const beforeHeadSha = beforeState.headSha;
    const push = input.operation === 'push' ? this.pushDestination(input.args) : null;
    const record = await this.operations.save(
      this.operations.create({
        scopeId: scope.id,
        turnId: input.grant.turnId,
        authorizationSource: input.grant.source,
        repositoryId: input.repositoryId,
        operation: input.operation,
        args: input.args,
        cwd: input.cwd,
        beforeHeadSha,
        branch: beforeState.branch,
        beforeState,
        remote: push?.remote ?? null,
        refspec: push?.refspec ?? null,
        status: TigGitOperationStatus.RUNNING,
      }),
    );
    try {
      if (this.isDestructive(input.operation, input.args)) {
        const pre = await this.checkpoints.capture({
          cwd: input.cwd,
          rootId: session.rootId,
          rootMemberId: session.rootMemberId,
          scopeId: scope.id,
          sessionId: session.id,
          repositoryId: input.repositoryId,
          parentCheckpointId: session.currentCheckpointId ?? session.baseCheckpointId,
          source: TigCheckpointSource.PRE_GIT,
          executionId: input.grant.turnId,
        });
        record.preCheckpointId = pre.id;
        await this.sessions.update(session.id, { currentCheckpointId: pre.id });
      }
      const result = await runInTigGitExecutionContext({ shellCommand: input.shellCommand }, input.execute);
      const refreshedSession = await this.sessions.findOneByOrFail({ id: session.id });
      const post = await this.checkpoints.capture({
        cwd: input.cwd,
        rootId: session.rootId,
        rootMemberId: session.rootMemberId,
        scopeId: scope.id,
        sessionId: session.id,
        repositoryId: input.repositoryId,
        parentCheckpointId: refreshedSession.currentCheckpointId ?? refreshedSession.baseCheckpointId,
        source: TigCheckpointSource.POST_GIT,
        executionId: input.grant.turnId,
      });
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
        const post = await this.checkpoints.capture({
          cwd: input.cwd,
          rootId: session.rootId,
          rootMemberId: session.rootMemberId,
          scopeId: scope.id,
          sessionId: session.id,
          repositoryId: input.repositoryId,
          parentCheckpointId: refreshedSession.currentCheckpointId ?? refreshedSession.baseCheckpointId,
          source: TigCheckpointSource.POST_GIT,
          executionId: input.grant.turnId,
        });
        await this.sessions.update(session.id, { currentCheckpointId: post.id });
        record.postCheckpointId = post.id;
        record.afterHeadSha = post.gitHeadSha;
        record.afterState = await this.readGitState(input.cwd);
      } catch {
        /* retain the original Git error even if failure-state capture is unavailable */
      }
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
    if (child.startsWith('..') || (child === '' && actual !== root))
      throw new BadRequestException({ code: 'TIG_CWD_OUTSIDE_SESSION', message: 'Git só pode operar dentro da sessão TIG do scope atual.' });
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
      headSha,
      branch,
      detached: !branch,
      status: statusResult.stdout.slice(0, 100_000),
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
    return (
      operation === 'reset' ||
      operation === 'clean' ||
      operation === 'rebase' ||
      operation === 'restore' ||
      operation === 'remove' ||
      operation === 'worktree' ||
      (operation === 'push' && args.some((arg) => arg.startsWith('--force')))
    );
  }

  private sanitize(error: unknown): string {
    return (error instanceof Error ? error.message : String(error)).replaceAll(/(?:https?:\/\/)[^\s@]+@/g, 'https://***@').slice(0, 2000);
  }

  private async localBranches(cwd: string): Promise<string[]> {
    const result = await ExecHelper.execFile('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], { cwd, timeout: 10_000 });
    if (result.exitCode !== 0) this.block('TIG_GIT_BRANCH_LIST_FAILED', result.stderr.trim() || 'Não foi possível listar as branches locais.');
    return result.stdout
      .split('\n')
      .map((value) => value.trim())
      .filter(isUserFacingGitBranch);
  }

  private block(code: string, message: string): never {
    throw new BadRequestException({ code, message });
  }
}
