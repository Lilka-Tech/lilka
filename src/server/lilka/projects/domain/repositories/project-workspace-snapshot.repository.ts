import { lstat, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import {
  ProjectWorkspaceBundleEntity,
  ProjectWorkspaceLineageEntity,
  ProjectWorkspacePromotionEntity,
  ProjectWorkspaceRevisionEntity,
  ProjectWorkspaceRevisionSetEntity,
} from '../entities/project-workspace.entity';

type Workspaces = ProjectSnapshot['workspaces'];

@Injectable()
export class ProjectWorkspaceSnapshotRepository {
  constructor(
    @InjectRepository(ProjectWorkspaceBundleEntity) private readonly bundles: Repository<ProjectWorkspaceBundleEntity>,
    @InjectRepository(ProjectWorkspaceLineageEntity) private readonly lineages: Repository<ProjectWorkspaceLineageEntity>,
    @InjectRepository(ProjectWorkspaceRevisionSetEntity) private readonly revisionSets: Repository<ProjectWorkspaceRevisionSetEntity>,
    @InjectRepository(ProjectWorkspaceRevisionEntity) private readonly revisions: Repository<ProjectWorkspaceRevisionEntity>,
    @InjectRepository(ProjectWorkspacePromotionEntity) private readonly promotions: Repository<ProjectWorkspacePromotionEntity>,
  ) {}

  async snapshot(projectId: string): Promise<Workspaces> {
    const [bundles, lineages, revisionSets, promotions] = await Promise.all([
      this.bundles.findBy({ projectId }),
      this.lineages.findBy({ projectId }),
      this.revisionSets.findBy({ projectId }),
      this.promotions.findBy({ projectId }),
    ]);
    const revisionRows = revisionSets.length ? await this.revisions.findBy(revisionSets.map((item) => ({ revisionSetId: item.id }))) : [];
    return {
      bundles: bundles.map(({ ref, status, schemaVersion, trust, reviewStatus }) => ({ ref, status, schemaVersion, trust, reviewStatus })),
      lineages: lineages.map(
        ({ ref, bundleRef, repositoryRelativePath, destinationBranch, baseSha, continuationHeadSha, status, pendingFeedback, trust, reviewStatus }) => ({
          ref,
          bundleRef,
          repositoryRelativePath,
          destinationBranch,
          baseSha,
          continuationHeadSha,
          status,
          pendingFeedback,
          trust,
          reviewStatus,
        }),
      ),
      revisionSets: revisionSets.map(({ id, ref, bundleRef, status, trust, reviewStatus }) => ({
        ref,
        bundleRef,
        status,
        trust,
        reviewStatus,
        revisions: revisionRows
          .filter((revision) => revision.revisionSetId === id)
          .map(({ repositoryRelativePath, baseSha, headSha }) => ({ repositoryRelativePath, baseSha, headSha })),
      })),
      promotions: promotions.map(({ ref, lineageRef, revisionSetRef, destinationBranch, promotedSha, status, trust, reviewStatus }) => ({
        ref,
        lineageRef,
        revisionSetRef,
        destinationBranch,
        promotedSha,
        status,
        trust,
        reviewStatus,
      })),
    };
  }

  async reconcile(projectId: string, input: Workspaces, reviewed: boolean): Promise<Map<string, string>> {
    const mappings = new Map<string, string>();
    for (const item of input.bundles) {
      const existing = await this.bundles.findOneBy({ projectId, ref: item.ref });
      const saved = await this.bundles.save(
        this.bundles.create({
          ...existing,
          ...item,
          projectId,
          trust: reviewed ? item.trust : 'untrusted',
          reviewStatus: reviewed ? item.reviewStatus : 'pending',
        }),
      );
      mappings.set(item.ref, saved.id);
    }
    for (const item of input.lineages) {
      const existing = await this.lineages.findOneBy({ projectId, ref: item.ref });
      const saved = await this.lineages.save(
        this.lineages.create({
          ...existing,
          ...item,
          projectId,
          trust: reviewed ? item.trust : 'untrusted',
          reviewStatus: reviewed ? item.reviewStatus : 'pending',
        }),
      );
      mappings.set(item.ref, saved.id);
    }
    for (const item of input.revisionSets) {
      const existing = await this.revisionSets.findOneBy({ projectId, ref: item.ref });
      const saved = await this.revisionSets.save(
        this.revisionSets.create({
          ...existing,
          ...item,
          projectId,
          trust: reviewed ? item.trust : 'untrusted',
          reviewStatus: reviewed ? item.reviewStatus : 'pending',
        }),
      );
      await this.revisions.delete({ revisionSetId: saved.id });
      await this.revisions.save(item.revisions.map((revision) => this.revisions.create({ revisionSetId: saved.id, ...revision })));
      mappings.set(item.ref, saved.id);
    }
    for (const item of input.promotions) {
      const existing = await this.promotions.findOneBy({ projectId, ref: item.ref });
      const saved = await this.promotions.save(
        this.promotions.create({
          ...existing,
          ...item,
          projectId,
          trust: reviewed ? item.trust : 'untrusted',
          reviewStatus: reviewed ? item.reviewStatus : 'pending',
        }),
      );
      mappings.set(item.ref, saved.id);
    }
    return mappings;
  }

  async resolveRepositoryPath(projectRoot: string, repositoryRelativePath: string): Promise<string> {
    const root = await realpath(projectRoot);
    const candidate = resolve(root, repositoryRelativePath);
    if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) throw new BadRequestException('Workspace repository escapes the project boundary');
    if ((await lstat(candidate)).isSymbolicLink()) throw new BadRequestException('Workspace repository cannot be a symlink');
    const actual = await realpath(candidate);
    if (actual !== root && !actual.startsWith(`${root}${sep}`)) throw new BadRequestException('Workspace repository escapes the project boundary');
    return actual;
  }
}
