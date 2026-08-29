import { basename } from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { WorkspaceLeaseEntity } from '@/server/lilka/change-scopes/domain/entities/workspace-lease.entity';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { isUserFacingGitBranch } from '@/server/shared/helpers/git-branch.helper';
import { TigRootEntity } from '../entities/tig-root.entity';
import { TigRootMemberEntity } from '../entities/tig-root-member.entity';
import { TigSessionEntity } from '../entities/tig-session.entity';
import { TigRootService } from './tig-root.service';

export interface TigGitRepositoryContext {
  repositoryId: string;
  name: string;
  repositoryRelativePath: string;
  baseBranch: string | null;
  currentBranch: string | null;
  detached: boolean;
  dirtyCount: number;
  branches: string[];
  mutable: boolean;
  blockedReason: string | null;
}

@Injectable()
export class TigGitContextService {
  constructor(
    @InjectRepository(TigRootEntity) private readonly roots: Repository<TigRootEntity>,
    @InjectRepository(TigRootMemberEntity) private readonly members: Repository<TigRootMemberEntity>,
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    @InjectRepository(ChangeScopeEntity) private readonly scopes: Repository<ChangeScopeEntity>,
    @InjectRepository(WorkspaceLeaseEntity) private readonly leases: Repository<WorkspaceLeaseEntity>,
    private readonly rootService: TigRootService,
  ) {}

  async query(input: { rootId: string; scopeId?: string | null }) {
    const root = await this.roots.findOneBy({ id: input.rootId });
    if (!root) throw new NotFoundException(`TIG Root ${input.rootId} não encontrada.`);
    const scope = input.scopeId ? await this.scopes.findOneBy({ id: input.scopeId }) : null;
    if (input.scopeId && (!scope || scope.tigRootId !== root.id)) throw new NotFoundException('O trabalho ativo não pertence à linha TIG selecionada.');
    let [members, sessions, activeLeaseCount] = await Promise.all([
      this.members.find({ where: { rootId: root.id }, order: { repositoryRelativePath: 'ASC' } }),
      scope ? this.sessions.find({ where: { scopeId: scope.id }, order: { repositoryId: 'ASC' } }) : Promise.resolve([]),
      scope ? this.leases.count({ where: { scopeId: scope.id, releasedAt: IsNull() } }) : Promise.resolve(0),
    ]);
    if (members.length === 0) members = (await this.rootService.ensureProjectMembers(root.projectId, root.id)).members;
    const sessionByRepository = new Map(sessions.map((session) => [session.repositoryId, session]));
    const repositories = await Promise.all(
      members
        .filter((member) => member.driver === 'git')
        .map(async (member) => {
          const session = sessionByRepository.get(member.repositoryId) ?? null;
          return this.repositoryContext(member, session, scope, activeLeaseCount);
        }),
    );
    return { rootId: root.id, scopeId: scope?.id ?? null, repositories };
  }

  private async repositoryContext(
    member: TigRootMemberEntity,
    session: TigSessionEntity | null,
    scope: ChangeScopeEntity | null,
    activeLeaseCount: number,
  ): Promise<TigGitRepositoryContext> {
    const cwd = session?.workspacePath ?? member.materializedPath ?? member.repositoryPath;
    const [branchResult, statusResult, branchesResult, fallbackBase] = await Promise.all([
      ExecHelper.execFile('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd, timeout: 10_000 }),
      ExecHelper.execFile('git', ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads/'], {
        cwd: member.repositoryPath,
        timeout: 10_000,
      }),
      this.readBranch(member.repositoryPath),
    ]);
    const currentBranch = branchResult.exitCode === 0 ? branchResult.stdout.trim() || null : null;
    const dirtyCount = statusResult.exitCode === 0 ? statusResult.stdout.split('\n').filter(Boolean).length : 0;
    const branches =
      branchesResult.exitCode === 0
        ? branchesResult.stdout
            .split('\n')
            .map((value) => value.trim())
            .filter(isUserFacingGitBranch)
        : [];
    const blockedReason = this.blockedReason(scope, session, activeLeaseCount, dirtyCount, statusResult.exitCode === 0);
    return {
      repositoryId: member.repositoryId,
      name: member.repositoryRelativePath === '.' ? basename(member.repositoryPath) : member.repositoryRelativePath,
      repositoryRelativePath: member.repositoryRelativePath,
      baseBranch: session?.baseBranch ?? member.baseBranch ?? fallbackBase,
      currentBranch,
      detached: !currentBranch,
      dirtyCount,
      branches,
      mutable: blockedReason == null,
      blockedReason,
    };
  }

  private blockedReason(
    scope: ChangeScopeEntity | null,
    session: TigSessionEntity | null,
    activeLeaseCount: number,
    dirtyCount: number,
    statusAvailable: boolean,
  ) {
    if (!scope) return 'Abra uma conversa ou task para trocar a base Git.';
    if (!session) return 'Este repositório ainda não possui uma sessão neste trabalho.';
    if (session.status !== 'active') return 'A sessão Git deste trabalho não está ativa.';
    if (
      ![ChangeScopeStatus.ACTIVE, ChangeScopeStatus.QUIESCENT, ChangeScopeStatus.REVIEW_PENDING, ChangeScopeStatus.INTEGRATION_PENDING].includes(scope.status)
    ) {
      return 'O trabalho atual não permite trocar a base Git neste estado.';
    }
    if (activeLeaseCount > 0) return 'Aguarde o agente terminar antes de trocar a base Git.';
    if (!statusAvailable) return 'Não foi possível verificar o estado Git deste trabalho.';
    if (dirtyCount > 0) return 'Revise ou conclua as alterações locais antes de trocar a base Git.';
    return null;
  }

  private async readBranch(cwd: string): Promise<string | null> {
    const result = await ExecHelper.execFile('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd, timeout: 10_000 });
    return result.exitCode === 0 ? result.stdout.trim() || null : null;
  }
}
