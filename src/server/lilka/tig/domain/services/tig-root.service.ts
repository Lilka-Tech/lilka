import { createHash } from 'node:crypto';
import { relative } from 'node:path';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { isUserFacingGitBranch } from '@/server/shared/helpers/git-branch.helper';
import { GitWorkspaceKind, inspectGitWorkspace } from '@/server/shared/helpers/git-workspace.helper';
import { TigRootEntity } from '../entities/tig-root.entity';
import { TigRootMemberEntity } from '../entities/tig-root-member.entity';
import { TigRootPreferenceEntity } from '../entities/tig-root-preference.entity';
import { TigSessionEntity } from '../entities/tig-session.entity';
import { TigCheckpointSource, TigRootStatus } from '../enums/tig.enum';
import { TigCheckpointService } from './tig-checkpoint.service';
import { TigIntegrationService } from './tig-integration.service';
import { TigManifestDriverService } from './tig-manifest-driver.service';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';

@Injectable()
export class TigRootService {
  constructor(
    @InjectRepository(TigRootEntity) private readonly roots: Repository<TigRootEntity>,
    @InjectRepository(TigRootMemberEntity) private readonly members: Repository<TigRootMemberEntity>,
    @InjectRepository(ChangeScopeEntity) private readonly scopes: Repository<ChangeScopeEntity>,
    @InjectRepository(TigRootPreferenceEntity) private readonly preferences: Repository<TigRootPreferenceEntity>,
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly checkpoints: TigCheckpointService,
    private readonly layout: TigWorkspaceLayoutService,
    private readonly integration: TigIntegrationService,
    private readonly manifests: TigManifestDriverService,
  ) {}

  async list(projectId: string, includeArchived = false) {
    const found = await this.roots.find({
      where: includeArchived ? { projectId } : { projectId, status: TigRootStatus.ACTIVE },
      order: { name: 'ASC' },
    });
    return found.length || includeArchived ? found : [await this.ensurePrincipal(projectId)];
  }

  async supportsGit(projectId: string): Promise<boolean> {
    const project = await this.projects.findOneBy({ id: projectId });
    if (!project?.localFolderPath) return false;
    const inspection = await inspectGitWorkspace(project.localFolderPath, { fresh: true });
    return inspection.repositories.length > 0 && inspection.kind !== GitWorkspaceKind.Home && inspection.kind !== GitWorkspaceKind.Unconfigured;
  }

  async create(projectId: string, name: string, sourceRootId?: string | null): Promise<TigRootEntity> {
    const normalized = name.trim();
    if (!normalized) throw new ConflictException('O nome da TIG Root não pode ser vazio.');
    const duplicate = await this.roots.findOneBy({ projectId, name: normalized });
    if (duplicate) throw new ConflictException(`A TIG Root “${normalized}” já existe neste projeto.`);
    const root = await this.roots.save(this.roots.create({ projectId, name: normalized, status: TigRootStatus.ACTIVE }));
    if (normalized !== 'Principal') await this.cloneMembers(root, sourceRootId);
    return root;
  }

  async ensurePrincipal(projectId: string): Promise<TigRootEntity> {
    return (await this.roots.findOneBy({ projectId, name: 'Principal' })) ?? this.create(projectId, 'Principal');
  }

  async rename(id: string, name: string): Promise<TigRootEntity> {
    const root = await this.requireRoot(id);
    const normalized = name.trim();
    if (!normalized) throw new ConflictException('O nome da TIG Root não pode ser vazio.');
    const duplicate = await this.roots.findOneBy({ projectId: root.projectId, name: normalized });
    if (duplicate && duplicate.id !== id) throw new ConflictException(`A TIG Root “${normalized}” já existe neste projeto.`);
    root.name = normalized;
    return this.roots.save(root);
  }

  async archive(id: string): Promise<TigRootEntity> {
    const root = await this.requireRoot(id);
    if (root.name === 'Principal') throw new ConflictException('A TIG Root Principal não pode ser arquivada.');
    root.status = TigRootStatus.ARCHIVED;
    return this.roots.save(root);
  }

  async status(id: string) {
    const root = await this.requireRoot(id);
    const [members, activeScopes] = await Promise.all([
      this.members.find({ where: { rootId: id }, order: { repositoryRelativePath: 'ASC' } }),
      this.scopes.count({
        where: {
          tigRootId: id,
          status: In([
            ChangeScopeStatus.ACTIVE,
            ChangeScopeStatus.QUIESCENT,
            ChangeScopeStatus.REVIEW_PENDING,
            ChangeScopeStatus.INTEGRATION_PENDING,
            ChangeScopeStatus.INTEGRATING,
            ChangeScopeStatus.CONFLICTED,
          ]),
        },
      }),
    ]);
    return { root, members, activeScopes };
  }

  async ensureProjectMembers(projectId: string, rootId?: string): Promise<{ root: TigRootEntity; members: TigRootMemberEntity[] }> {
    const root = rootId ? await this.requireRoot(rootId) : await this.getActiveRoot(projectId);
    if (root.projectId !== projectId) throw new ConflictException('A TIG Root não pertence ao projeto informado.');
    let members = await this.members.find({ where: { rootId: root.id }, order: { repositoryRelativePath: 'ASC' } });
    if (members.length) return { root, members };
    const project = await this.projects.findOneBy({ id: projectId });
    if (!project?.localFolderPath) throw new NotFoundException(`Projeto ${projectId} não possui pasta local configurada.`);
    const inspection = await inspectGitWorkspace(project.localFolderPath, { fresh: true });
    if (!inspection.repositories.length || inspection.kind === GitWorkspaceKind.Unconfigured || inspection.kind === GitWorkspaceKind.Home) {
      await this.createManifestMember(projectId, root, project.localFolderPath, []);
      members = await this.members.find({ where: { rootId: root.id }, order: { repositoryRelativePath: 'ASC' } });
      return { root, members };
    }
    for (const repositoryPath of inspection.repositories) {
      const repositoryRelativePath =
        inspection.kind === GitWorkspaceKind.SingleRepository ? '.' : relative(inspection.root, repositoryPath).replaceAll('\\', '/') || '.';
      const repositoryId = createHash('sha256').update(repositoryPath).digest('hex').slice(0, 32);
      let member = await this.members.save(
        this.members.create({
          rootId: root.id,
          repositoryId,
          driver: 'git',
          repositoryPath,
          repositoryRelativePath,
          materializedPath: repositoryPath,
          baseBranch: await this.readBranch(repositoryPath),
        }),
      );
      const checkpoint = await this.checkpoints.capture({
        cwd: repositoryPath,
        rootId: root.id,
        rootMemberId: member.id,
        repositoryId,
        source: TigCheckpointSource.ROOT,
      });
      member.currentCheckpointId = checkpoint.id;
      member = await this.members.save(member);
      await this.layout.ensureRootMaterialized(projectId, member);
    }
    if (inspection.kind === GitWorkspaceKind.RepositoryContainer) {
      await this.createManifestMember(
        projectId,
        root,
        inspection.root,
        inspection.repositories.map((repositoryPath) => relative(inspection.root, repositoryPath).replaceAll('\\', '/')),
      );
    }
    members = await this.members.find({ where: { rootId: root.id }, order: { repositoryRelativePath: 'ASC' } });
    members.sort(
      (a, b) => Number(a.driver === 'manifest') - Number(b.driver === 'manifest') || a.repositoryRelativePath.localeCompare(b.repositoryRelativePath),
    );
    return { root, members };
  }

  private async createManifestMember(projectId: string, root: TigRootEntity, sourcePath: string, excludedPaths: string[]): Promise<void> {
    const manifest = await this.manifests.capture(sourcePath, excludedPaths);
    const member = await this.members.save(
      this.members.create({
        rootId: root.id,
        repositoryId: '__workspace_files__',
        driver: 'manifest',
        repositoryPath: sourcePath,
        repositoryRelativePath: '.',
        materializedPath: this.layout.rootCommonFilesPath(projectId, root.id),
      }),
    );
    const checkpoint = await this.checkpoints.createManifest({
      rootId: root.id,
      rootMemberId: member.id,
      repositoryId: member.repositoryId,
      manifestTreeHash: manifest.treeHash,
      source: TigCheckpointSource.ROOT,
    });
    member.currentCheckpointId = checkpoint.id;
    await this.members.save(member);
    await this.manifests.materialize(manifest, member.materializedPath);
  }

  async getScope(id: string): Promise<ChangeScopeEntity> {
    const scope = await this.scopes.findOneBy({ id });
    if (!scope) throw new NotFoundException(`Change Scope ${id} não encontrado.`);
    return scope;
  }

  async getActiveRoot(projectId: string, userId = 'local'): Promise<TigRootEntity> {
    const preference = await this.preferences.findOneBy({ projectId, userId });
    if (preference) {
      const selected = await this.roots.findOneBy({ id: preference.rootId, projectId });
      if (selected?.status === TigRootStatus.ACTIVE) return selected;
    }
    return this.ensurePrincipal(projectId);
  }

  async setActiveRoot(projectId: string, rootId: string, userId = 'local'): Promise<TigRootEntity> {
    const root = await this.requireRoot(rootId);
    if (root.projectId !== projectId || root.status !== TigRootStatus.ACTIVE)
      throw new ConflictException('A TIG Root selecionada não está ativa neste projeto.');
    const current = await this.preferences.findOneBy({ projectId, userId });
    await this.preferences.save(this.preferences.create({ ...(current ?? {}), projectId, userId, rootId }));
    return root;
  }

  async setGitBase(rootId: string, repositoryId: string, branch: string): Promise<void> {
    const root = await this.requireRoot(rootId);
    if (root.status !== TigRootStatus.ACTIVE) throw new ConflictException('A linha TIG selecionada não está ativa.');
    const normalized = branch.trim();
    if (!isUserFacingGitBranch(normalized)) throw new ConflictException('A branch selecionada é inválida ou interna ao Lilka.');
    const member = await this.members.findOneBy({ rootId, repositoryId });
    if (!member || member.driver !== 'git') throw new NotFoundException('O repositório não pertence a esta linha TIG.');
    const branchRef = `refs/heads/${normalized}`;
    const [commit, tree] = await Promise.all([
      ExecHelper.execFile('git', ['rev-parse', '--verify', `${branchRef}^{commit}`], { cwd: member.repositoryPath, timeout: 10_000 }),
      ExecHelper.execFile('git', ['rev-parse', '--verify', `${branchRef}^{tree}`], { cwd: member.repositoryPath, timeout: 10_000 }),
    ]);
    if (commit.exitCode !== 0 || tree.exitCode !== 0) throw new NotFoundException(`A branch local “${normalized}” não existe neste repositório.`);
    if (member.baseBranch === normalized) return;
    const checkpoint = await this.checkpoints.createFromTree({
      cwd: member.repositoryPath,
      rootId: root.id,
      rootMemberId: member.id,
      repositoryId: member.repositoryId,
      treeSha: tree.stdout.trim(),
      gitHeadSha: commit.stdout.trim(),
      parentCheckpointId: member.currentCheckpointId ?? undefined,
      source: TigCheckpointSource.ROOT,
    });
    await this.members.update(member.id, { baseBranch: normalized, currentCheckpointId: checkpoint.id });
  }

  async retryIntegration(id: string): Promise<TigRootEntity> {
    const root = await this.requireRoot(id);
    const sessions = await this.sessions.find({ where: { rootId: id }, order: { updatedAt: 'ASC' } });
    for (const session of sessions) {
      if (!session.currentCheckpointId || session.currentCheckpointId === session.baseCheckpointId) continue;
      const result = await this.integration.integrate(session.id, session.currentCheckpointId);
      if (result.conflicted) return this.requireRoot(id);
    }
    root.status = TigRootStatus.ACTIVE;
    root.integrationError = null;
    await this.members.update({ rootId: id }, { integrationError: null });
    return this.roots.save(root);
  }

  private async requireRoot(id: string): Promise<TigRootEntity> {
    const root = await this.roots.findOneBy({ id });
    if (!root) throw new NotFoundException(`TIG Root ${id} não encontrada.`);
    return root;
  }

  private async cloneMembers(root: TigRootEntity, sourceRootId?: string | null): Promise<void> {
    const source = sourceRootId ? await this.requireRoot(sourceRootId) : await this.roots.findOneBy({ projectId: root.projectId, name: 'Principal' });
    if (!source) throw new NotFoundException('A TIG Root Principal ainda não foi provisionada.');
    const sourceMembers = await this.members.find({ where: { rootId: source.id } });
    for (const sourceMember of sourceMembers) {
      let sourceCheckpoint = sourceMember.currentCheckpointId ? await this.checkpoints.findById(sourceMember.currentCheckpointId) : null;
      if (!sourceCheckpoint) {
        sourceCheckpoint =
          sourceMember.driver === 'manifest'
            ? await this.checkpoints.createManifest({
                rootId: source.id,
                rootMemberId: sourceMember.id,
                repositoryId: sourceMember.repositoryId,
                manifestTreeHash: (await this.manifests.capture(sourceMember.repositoryPath)).treeHash,
                source: TigCheckpointSource.ROOT,
              })
            : await this.checkpoints.capture({
                cwd: sourceMember.repositoryPath,
                rootId: source.id,
                rootMemberId: sourceMember.id,
                repositoryId: sourceMember.repositoryId,
                source: TigCheckpointSource.ROOT,
              });
        sourceMember.currentCheckpointId = sourceCheckpoint.id;
        await this.members.save(sourceMember);
      }
      let member = await this.members.save(
        this.members.create({
          rootId: root.id,
          repositoryId: sourceMember.repositoryId,
          driver: sourceMember.driver,
          repositoryPath: sourceMember.repositoryPath,
          repositoryRelativePath: sourceMember.repositoryRelativePath,
          materializedPath: sourceMember.repositoryPath,
          baseBranch: sourceMember.driver === 'git' ? (sourceMember.baseBranch ?? (await this.readBranch(sourceMember.repositoryPath))) : null,
        }),
      );
      const manifestTreeHash = sourceCheckpoint.manifestTreeHash;
      if (sourceMember.driver === 'manifest' && !manifestTreeHash)
        throw new ConflictException(`O checkpoint da linha ${source.name} não possui um manifesto válido.`);
      const rootCheckpoint =
        sourceMember.driver === 'manifest'
          ? await this.checkpoints.createManifest({
              rootId: root.id,
              rootMemberId: member.id,
              repositoryId: sourceMember.repositoryId,
              manifestTreeHash: manifestTreeHash as string,
              parentCheckpointId: sourceCheckpoint.id,
              source: TigCheckpointSource.ROOT,
            })
          : await this.checkpoints.createFromTree({
              cwd: sourceMember.repositoryPath,
              rootId: root.id,
              rootMemberId: member.id,
              repositoryId: sourceMember.repositoryId,
              treeSha: sourceCheckpoint.treeSha,
              gitHeadSha: sourceCheckpoint.gitHeadSha,
              parentCheckpointId: sourceCheckpoint.id,
              source: TigCheckpointSource.ROOT,
            });
      member.currentCheckpointId = rootCheckpoint.id;
      await this.members.save(member);
      member = await this.layout.ensureRootMaterialized(root.projectId, member);
      await this.members.save(member);
    }
  }

  private async readBranch(cwd: string): Promise<string | null> {
    const result = await ExecHelper.execFile('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd, timeout: 10_000 });
    return result.exitCode === 0 ? result.stdout.trim() || null : null;
  }
}
