import { Injectable, Optional } from '@nestjs/common';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WorkspaceBundleStatus, WorkspaceLineageStatus } from '../enums/workspace-lineage.enum';
import { WorkspaceBundleRepository } from '../repositories/workspace-bundle.repository';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { CompositeWorkspaceFilesService } from './composite-workspace-files.service';
import { CompositeWorkspaceProvisionerService } from './composite-workspace-provisioner.service';
import { WorkspaceGitService } from './workspace-git.service';
import { WorkspaceLineageService } from './workspace-lineage.service';

@Injectable()
export class TaskCompositeWorkspaceService {
  constructor(
    private readonly bundles: WorkspaceBundleRepository,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly provisioner: CompositeWorkspaceProvisionerService,
    private readonly git: WorkspaceGitService,
    private readonly workspaceLineages: WorkspaceLineageService,
    @Optional() private readonly workspaceFiles?: CompositeWorkspaceFilesService,
  ) {}

  async prepare(task: TaskEntity, projectRoot: string, repositories: string[]) {
    let bundle = task.workspaceBundleId ? await this.bundles.findById(task.workspaceBundleId) : await this.bundles.findByRootTaskId(task.id);
    if (!bundle) {
      bundle = await this.bundles.create({
        projectId: task.projectId,
        rootTaskId: task.id,
        sourceRootPath: projectRoot,
        status: WorkspaceBundleStatus.PREPARING,
      });
    }
    try {
      const provisioned = await this.provisioner.provision({
        bundleId: bundle.id,
        projectRoot,
        repositories: repositories.map((repositoryPath) => ({ repositoryPath })),
      });
      const workspaceFiles = await this.workspaceFiles?.prepare({
        projectRoot,
        workspaceRoot: provisioned.root,
        repositoryRelativePaths: provisioned.manifest.repositories.map((member) => member.repositoryRelativePath),
      });
      const lineages = await this.lineages.findByBundleId(bundle.id);
      const membersByPath = new Map(provisioned.manifest.repositories.map((member) => [member.repositoryRelativePath, member]));
      const unexpected = lineages.find((lineage) => !lineage.repositoryRelativePath || !membersByPath.has(lineage.repositoryRelativePath));
      if (unexpected) {
        throw new Error(`Composite workspace lineage is not present in its manifest: ${unexpected.repositoryRelativePath ?? unexpected.repositoryPath}`);
      }
      const lineagesByPath = new Map(lineages.map((lineage) => [lineage.repositoryRelativePath, lineage]));
      for (const member of provisioned.manifest.repositories) {
        let lineage = lineagesByPath.get(member.repositoryRelativePath);
        if (!lineage) {
          const destinationBranch = await this.git.currentBranch(member.repositoryPath);
          if (!destinationBranch) throw new Error(`Repository ${member.repositoryRelativePath} must point to a checked-out Git branch.`);
          lineage = await this.lineages.create({
            projectId: task.projectId,
            workspaceBundleId: bundle.id,
            repositoryId: member.repositoryRelativePath,
            repositoryRelativePath: member.repositoryRelativePath,
            repositoryPath: member.repositoryPath,
            rootTaskId: task.id,
            destinationBranch,
            baseSha: member.baseSha,
            continuationHeadSha: member.baseSha,
            activeWorktreePath: member.worktreePath,
            activeBranch: member.branch,
            status: WorkspaceLineageStatus.ACTIVE,
          });
          lineages.push(lineage);
          lineagesByPath.set(member.repositoryRelativePath, lineage);
        }
        if (lineage.repositoryPath !== member.repositoryPath) {
          throw new Error(`Composite workspace lineage repository changed for ${member.repositoryRelativePath}.`);
        }
        const session = await this.workspaceLineages.openWorkspaceSession(
          lineage,
          member.worktreePath,
          member.branch,
          lineage.continuationHeadSha || lineage.baseSha,
        );
        if (session) lineage.activeSessionId = session.id;
        lineage.activeWorktreePath = member.worktreePath;
        lineage.activeBranch = member.branch;
        await this.lineages.update(lineage.id, {
          activeWorktreePath: member.worktreePath,
          activeBranch: member.branch,
          activeSessionId: lineage.activeSessionId,
          status: WorkspaceLineageStatus.ACTIVE,
        });
      }
      const memberOrder = new Map(provisioned.manifest.repositories.map((member, index) => [member.repositoryRelativePath, index]));
      lineages.sort(
        (left, right) =>
          (memberOrder.get(left.repositoryRelativePath ?? '') ?? Number.MAX_SAFE_INTEGER) -
          (memberOrder.get(right.repositoryRelativePath ?? '') ?? Number.MAX_SAFE_INTEGER),
      );
      bundle =
        (await this.bundles.update(bundle.id, {
          activeCompositeRootPath: provisioned.root,
          status: WorkspaceBundleStatus.ACTIVE,
          preparationError: null,
          lastMeaningfulActivityAt: new Date(),
        })) ?? bundle;
      const primary = lineages[0];
      if (!primary) throw new Error(`Composite workspace ${bundle.id} has no lineages.`);
      return { bundle, lineages, primary, root: provisioned.root, workspaceFiles };
    } catch (error) {
      await this.bundles.update(bundle.id, {
        status: WorkspaceBundleStatus.DEGRADED,
        preparationError: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }
}
