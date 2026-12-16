import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { RemoteGitBranchOwner, RemoteGitBranchOwnerKind, RemoteGitBranchSession } from '../remote-git-branch.types';

interface RemoteGitBranchSessionRow {
  owner_kind: string;
  owner_id: string;
  project_id: string | null;
  remote_url: string;
  sanitized_remote_url: string;
  remote_name: string;
  branch: string;
  base_branch: string | null;
  checkout_path: string;
  repo_label: string | null;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class RemoteGitBranchSessionStore {
  private initialized: Promise<void> | null = null;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private async ensureSchema(): Promise<void> {
    if (!this.initialized) {
      this.initialized = this.dataSource
        .query(`
          CREATE TABLE IF NOT EXISTS remote_git_branch_sessions (
            owner_kind TEXT NOT NULL,
            owner_id TEXT NOT NULL,
            project_id TEXT,
            remote_url TEXT NOT NULL,
            sanitized_remote_url TEXT NOT NULL,
            remote_name TEXT NOT NULL DEFAULT 'origin',
            branch TEXT NOT NULL,
            base_branch TEXT,
            checkout_path TEXT NOT NULL,
            repo_label TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (owner_kind, owner_id)
          )
        `)
        .then(() => undefined)
        .catch((error) => {
          this.initialized = null;
          throw error;
        });
    }
    await this.initialized;
  }

  async get(owner: RemoteGitBranchOwner): Promise<RemoteGitBranchSession | null> {
    await this.ensureSchema();
    const rows = (await this.dataSource.query(
      'SELECT owner_kind, owner_id, project_id, remote_url, sanitized_remote_url, remote_name, branch, base_branch, checkout_path, repo_label, created_at, updated_at FROM remote_git_branch_sessions WHERE owner_kind = ? AND owner_id = ?',
      [owner.kind, owner.id],
    )) as RemoteGitBranchSessionRow[];
    const row = rows[0];
    return row ? this.mapRow(row) : null;
  }

  async upsert(session: RemoteGitBranchSession): Promise<RemoteGitBranchSession> {
    await this.ensureSchema();
    await this.dataSource.query(
      `
        INSERT INTO remote_git_branch_sessions (
          owner_kind,
          owner_id,
          project_id,
          remote_url,
          sanitized_remote_url,
          remote_name,
          branch,
          base_branch,
          checkout_path,
          repo_label,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(owner_kind, owner_id) DO UPDATE SET
          project_id = excluded.project_id,
          remote_url = excluded.remote_url,
          sanitized_remote_url = excluded.sanitized_remote_url,
          remote_name = excluded.remote_name,
          branch = excluded.branch,
          base_branch = excluded.base_branch,
          checkout_path = excluded.checkout_path,
          repo_label = excluded.repo_label,
          updated_at = excluded.updated_at
      `,
      [
        session.ownerKind,
        session.ownerId,
        session.projectId,
        session.remoteUrl,
        session.sanitizedRemoteUrl,
        session.remoteName,
        session.branch,
        session.baseBranch,
        session.checkoutPath,
        session.repoLabel,
        session.createdAt,
        session.updatedAt,
      ],
    );
    return session;
  }

  async delete(owner: RemoteGitBranchOwner): Promise<RemoteGitBranchSession | null> {
    const existing = await this.get(owner);
    if (!existing) return null;
    await this.dataSource.query('DELETE FROM remote_git_branch_sessions WHERE owner_kind = ? AND owner_id = ?', [owner.kind, owner.id]);
    return existing;
  }

  async listByProject(projectId: string): Promise<RemoteGitBranchSession[]> {
    await this.ensureSchema();
    const rows = (await this.dataSource.query(
      'SELECT owner_kind, owner_id, project_id, remote_url, sanitized_remote_url, remote_name, branch, base_branch, checkout_path, repo_label, created_at, updated_at FROM remote_git_branch_sessions WHERE project_id = ? ORDER BY updated_at DESC',
      [projectId],
    )) as RemoteGitBranchSessionRow[];
    return rows.map((row) => this.mapRow(row));
  }

  private mapRow(row: RemoteGitBranchSessionRow): RemoteGitBranchSession {
    return {
      ownerKind: row.owner_kind as RemoteGitBranchOwnerKind,
      ownerId: row.owner_id,
      projectId: row.project_id,
      remoteUrl: row.remote_url,
      sanitizedRemoteUrl: row.sanitized_remote_url,
      remoteName: row.remote_name,
      branch: row.branch,
      baseBranch: row.base_branch,
      checkoutPath: row.checkout_path,
      repoLabel: row.repo_label,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
