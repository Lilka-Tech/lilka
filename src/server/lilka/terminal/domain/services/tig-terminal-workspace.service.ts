import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';
import { ChangeScopeRepository } from '@/server/lilka/change-scopes/domain/repositories/change-scope.repository';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { TigCheckpointService } from '@/server/lilka/tig/domain/services/tig-checkpoint.service';
import { TigReadinessService } from '@/server/lilka/tig/domain/services/tig-readiness.service';
import { TigRootService } from '@/server/lilka/tig/domain/services/tig-root.service';
import { TigSessionProvisioningService } from '@/server/lilka/tig/domain/services/tig-session-provisioning.service';
import { TigWorkspaceLayoutService } from '@/server/lilka/tig/domain/services/tig-workspace-layout.service';

export type PreparedTigTerminal = {
  terminalSessionId: string; projectId: string; tigRootId: string; scopeId: string;
  workspacePath: string; initialCwd: string; deniedReadPaths: string[];
};
@Injectable()
export class TigTerminalWorkspaceService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly roots: TigRootService,
    private readonly sessions: TigSessionProvisioningService,
    private readonly checkpoints: TigCheckpointService,
    private readonly layout: TigWorkspaceLayoutService,
    private readonly readiness: TigReadinessService,
    private readonly changeScopes: ChangeScopeService,
    private readonly scopeRepository: ChangeScopeRepository,
  ) {}

  async prepare(input: { projectId: string; tigRootId?: string; initialRelativePath?: string }): Promise<PreparedTigTerminal> {
    const project = await this.projects.findOneByOrFail({ id: input.projectId });
    if (!project.localFolderPath) throw new Error('O projeto do Terminal não possui pasta local configurada.');
    await this.readiness.assertReady();
    const root = input.tigRootId ? (await this.roots.status(input.tigRootId)).root : await this.roots.getActiveRoot(project.id);
    if (root.projectId !== project.id) throw new Error('A TIG Root não pertence ao projeto do Terminal.');
    const { members } = await this.roots.ensureProjectMembers(project.id, root.id);
    const terminalSessionId = randomUUID();
    const bundle = this.layout.terminalBundlePath(project.id, root.id, terminalSessionId);
    const primary = members.find((member) => member.driver === 'git') ?? members[0];
    const checkpoint = primary.currentCheckpointId ? await this.checkpoints.findById(primary.currentCheckpointId) : null;
    if (!checkpoint) throw new Error(`O membro TIG ${primary.repositoryId} não possui checkpoint.`);
    const scope = await this.changeScopes.createUserTerminalScope({
      terminalSessionId, projectId: project.id, tigRootId: root.id, repositoryPath: primary.repositoryPath,
      workspacePath: bundle, baseSha: checkpoint.checkpointCommitSha, gitHeadSha: checkpoint.gitHeadSha,
    });

    const orderedMembers = [...members].sort((a, b) => Number(b.driver === 'manifest') - Number(a.driver === 'manifest'));
    for (const member of orderedMembers) {
      const target = member.repositoryRelativePath === '.' ? bundle : join(bundle, member.repositoryRelativePath);
      await mkdir(dirname(target), { recursive: true });
      await this.sessions.provision({ projectId: project.id, rootId: root.id, scopeId: scope.id, repositoryId: member.repositoryId, workspacePath: target, primary: member.id === primary.id });
    }
    const requested = input.initialRelativePath?.replace(/^\/+/, '');
    const initialCwd = requested ? resolve(bundle, requested) : bundle;
    const withinBundle = relative(bundle, initialCwd);
    if (withinBundle.startsWith('..') || withinBundle.startsWith('/')) throw new Error('O caminho inicial do Terminal deve permanecer dentro do bundle TIG.');
    if (!(await lstat(initialCwd)).isDirectory()) throw new Error('O caminho inicial do Terminal não é um diretório materializado no bundle TIG.');
    const deniedReadPaths = (await readdir(project.localFolderPath))
      .filter((name) => name !== '.git')
      .map((name) => join(project.localFolderPath!, name));
    return { terminalSessionId, projectId: project.id, tigRootId: root.id, scopeId: scope.id, workspacePath: bundle, initialCwd, deniedReadPaths };
  }

  async checkpointAndIntegrate(scopeId: string, close = false): Promise<void> {
    try {
      const results = await this.sessions.captureScopeAndIntegrate(scopeId, `terminal:${scopeId}`);
      const conflicted = results.some(({ result }) => result.conflicted);
      await this.scopeRepository.update(scopeId, {
        status: conflicted ? ChangeScopeStatus.CONFLICTED : close ? ChangeScopeStatus.INTEGRATED : ChangeScopeStatus.ACTIVE,
        integratedAt: close && !conflicted ? new Date() : null,
        statusReason: conflicted ? 'Conflito ao integrar sessão de Terminal.' : null,
      });
    } catch (error) {
      await this.scopeRepository.update(scopeId, { status: ChangeScopeStatus.FAILED, statusReason: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

}
