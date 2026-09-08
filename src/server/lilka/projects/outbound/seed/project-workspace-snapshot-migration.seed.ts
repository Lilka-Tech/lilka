import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class ProjectWorkspaceSnapshotMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    const queries = [
      `CREATE TABLE IF NOT EXISTS project_workspace_bundle_entity (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, ref varchar NOT NULL, trust varchar NOT NULL DEFAULT 'untrusted', reviewStatus varchar NOT NULL DEFAULT 'pending', status varchar NOT NULL, schemaVersion integer NOT NULL DEFAULT 1, UNIQUE(projectId, ref))`,
      `CREATE TABLE IF NOT EXISTS project_workspace_lineage_entity (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, ref varchar NOT NULL, trust varchar NOT NULL DEFAULT 'untrusted', reviewStatus varchar NOT NULL DEFAULT 'pending', bundleRef varchar NOT NULL, repositoryRelativePath varchar NOT NULL, destinationBranch varchar NOT NULL, baseSha varchar NOT NULL, continuationHeadSha varchar NOT NULL, status varchar NOT NULL, pendingFeedback boolean NOT NULL DEFAULT 0, UNIQUE(projectId, ref))`,
      `CREATE TABLE IF NOT EXISTS project_workspace_revision_set_entity (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, ref varchar NOT NULL, trust varchar NOT NULL DEFAULT 'untrusted', reviewStatus varchar NOT NULL DEFAULT 'pending', bundleRef varchar NOT NULL, status varchar NOT NULL, UNIQUE(projectId, ref))`,
      `CREATE TABLE IF NOT EXISTS project_workspace_revision_entity (id varchar PRIMARY KEY NOT NULL, revisionSetId varchar NOT NULL, repositoryRelativePath varchar NOT NULL, baseSha varchar NOT NULL, headSha varchar NOT NULL, UNIQUE(revisionSetId, repositoryRelativePath))`,
      `CREATE TABLE IF NOT EXISTS project_workspace_promotion_entity (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, ref varchar NOT NULL, trust varchar NOT NULL DEFAULT 'untrusted', reviewStatus varchar NOT NULL DEFAULT 'pending', lineageRef varchar NOT NULL, revisionSetRef varchar NOT NULL, destinationBranch varchar NOT NULL, promotedSha varchar, status varchar NOT NULL, UNIQUE(projectId, ref))`,
    ];
    await runSerializedTransaction(this.dataSource, async (manager) => {
      for (const query of queries) await manager.query(query);
    });
  }
}
