import type { Dir } from 'node:fs';
import { access, opendir, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const WORKTREE_SELECTION_MIGRATION_ID = '202608300001-simple-worktree-selection';
export const LEGACY_WORKSPACE_CLEANUP_ID = '202608300002-remove-legacy-tig';
export const WORKSPACE_EXECUTION_SNAPSHOT_MIGRATION_ID = '202608310001-workspace-execution-snapshot';

type CleanupState = 'clean' | 'dirty' | 'conflicted' | 'in-use' | 'unavailable';
export type LegacyCleanupCandidate = { path: string; repositoryPath: string | null; state: CleanupState };
export type LegacyCleanupStatus = {
  complete: boolean;
  candidates: LegacyCleanupCandidate[];
  blockers: Array<LegacyCleanupCandidate & { state: Exclude<CleanupState, 'clean'> }>;
};

/** Expand first, then contract the legacy model only after a filesystem + Git preflight. */
@Injectable()
export class WorktreeMigrationSeed implements OnModuleInit {
  private status: LegacyCleanupStatus = { complete: false, candidates: [], blockers: [] };

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(WorktreeMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [WORKTREE_SELECTION_MIGRATION_ID])) as unknown[];
    if (!applied.length) {
      await this.addColumn('project_entity', 'workspaceSelection', 'text');
      await this.addColumn('conversation_entity', 'workspaceSelection', 'text');
      await this.addColumn('task_entity', 'workspaceSelection', 'text');
      await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        WORKTREE_SELECTION_MIGRATION_ID,
        JSON.stringify({ kind: 'expand-contract', owner: 'simple-worktrees' }),
      ]);
    }
    const snapshotApplied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [
      WORKSPACE_EXECUTION_SNAPSHOT_MIGRATION_ID,
    ])) as unknown[];
    if (!snapshotApplied.length) {
      await runSerializedTransaction(this.dataSource, async (manager) => {
        const columns = new Set(((await manager.query('PRAGMA table_info("task_entity")')) as Array<{ name: string }>).map(({ name }) => name));
        if (!columns.has('workspaceExecutionSnapshot')) await manager.query('ALTER TABLE "task_entity" ADD COLUMN "workspaceExecutionSnapshot" text');
        await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
          WORKSPACE_EXECUTION_SNAPSHOT_MIGRATION_ID,
          JSON.stringify({ kind: 'expand-contract', owner: 'workspace-execution-snapshot' }),
        ]);
      });
    }
    await this.cleanupLegacyWorkspaceModel();
  }

  getCleanupStatus(): LegacyCleanupStatus {
    return this.status;
  }

  async refreshCleanupStatus(): Promise<LegacyCleanupStatus> {
    if (await this.isComplete()) {
      this.status = { complete: true, candidates: [], blockers: [] };
      return this.status;
    }
    const inspected = await Promise.all((await this.inventoryLegacyWorkspaces()).map((path) => this.inspectCandidate(path)));
    const blockers = inspected.filter((candidate): candidate is LegacyCleanupStatus['blockers'][number] => candidate.state !== 'clean');
    this.status = { complete: false, candidates: inspected, blockers };
    return this.status;
  }

  private async addColumn(table: string, name: string, definition: string): Promise<void> {
    const exists = (await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])) as unknown[];
    if (!exists.length) return;
    const columns = new Set(((await this.dataSource.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>).map((column) => column.name));
    if (!columns.has(name)) await this.dataSource.query(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${definition}`);
  }

  private async cleanupLegacyWorkspaceModel(): Promise<void> {
    const status = await this.refreshCleanupStatus();
    if (status.complete) return;
    if (status.blockers.length) {
      this.logger.warn(`Legacy workspace cleanup blocked: ${status.blockers.map(({ path, state }) => `${path} (${state})`).join(', ')}`);
      return;
    }
    for (const candidate of status.candidates) {
      if (!candidate.repositoryPath || candidate.path === candidate.repositoryPath) continue;
      const removed = await ExecHelper.execFile('git', ['worktree', 'remove', candidate.path], { cwd: candidate.repositoryPath, timeout: 30_000 }).catch(
        () => null,
      );
      if (removed && removed.exitCode !== 0 && !/not a working tree|is not a working tree/i.test(`${removed.stderr} ${removed.stdout}`)) {
        this.status = { ...status, blockers: [{ ...candidate, state: 'in-use' }] };
        this.logger.warn(`Legacy workspace cleanup could not remove ${candidate.path}: ${removed.stderr || removed.stdout}`);
        return;
      }
      await rm(candidate.path, { recursive: true, force: true });
    }
    const repositories = [...new Set(status.candidates.map(({ repositoryPath }) => repositoryPath).filter((value): value is string => Boolean(value)))];
    for (const repository of repositories) {
      const refs = await ExecHelper.execFile('git', ['for-each-ref', '--format=%(refname)', 'refs/tig/'], { cwd: repository, timeout: 10_000 });
      for (const ref of refs.stdout.split('\n').filter(Boolean)) {
        const deleted = await ExecHelper.execFile('git', ['update-ref', '-d', ref], { cwd: repository, timeout: 10_000 });
        if (deleted.exitCode !== 0) throw new Error(`Não foi possível remover ${ref}: ${deleted.stderr || deleted.stdout}`);
      }
    }
    await rm(legacyTigRoot(), { recursive: true, force: true });
    await this.contractLegacySchema();
    await this.dataSource.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      LEGACY_WORKSPACE_CLEANUP_ID,
      JSON.stringify({ kind: 'contract', owner: 'simple-worktrees' }),
    ]);
    this.status = { complete: true, candidates: [], blockers: [] };
  }

  private async inventoryLegacyWorkspaces(): Promise<string[]> {
    const tables = await this.tableNames();
    const paths = new Set<string>();
    if (tables.has('tig_session_entity')) {
      for (const row of (await this.dataSource.query('SELECT workspacePath FROM tig_session_entity')) as Array<{ workspacePath?: string }>) {
        if (row.workspacePath) paths.add(resolve(row.workspacePath));
      }
    }
    if (tables.has('tig_root_member_entity')) {
      for (const row of (await this.dataSource.query('SELECT materializedPath FROM tig_root_member_entity')) as Array<{ materializedPath?: string }>) {
        if (row.materializedPath) paths.add(resolve(row.materializedPath));
      }
    }
    for (const path of await findGitWorktrees(legacyTigRoot())) paths.add(path);
    return [...paths].sort();
  }

  private async inspectCandidate(path: string): Promise<LegacyCleanupCandidate> {
    // Stale database rows are safe to contract: there is no directory left to
    // preserve. Existing paths that cannot be inspected remain blockers.
    if (!(await pathExists(path))) return { path, repositoryPath: null, state: 'clean' };
    const worktrees = await ExecHelper.execFile('git', ['worktree', 'list', '--porcelain'], { cwd: path, timeout: 10_000 }).catch(() => null);
    if (!worktrees || worktrees.exitCode !== 0) return { path, repositoryPath: null, state: 'unavailable' };
    const repositoryPath = worktrees.stdout.match(/^worktree (.+)$/m)?.[1] ?? null;
    const canonicalPath = await ExecHelper.execFile('git', ['rev-parse', '--show-toplevel'], { cwd: path, timeout: 10_000 });
    const candidatePath = canonicalPath.exitCode === 0 ? canonicalPath.stdout.trim() : path;
    const block = worktrees.stdout
      .split(/\n\n+/)
      .find((entry) => entry.startsWith(`worktree ${candidatePath}\n`) || entry.trim() === `worktree ${candidatePath}`);
    if (block && /^locked(?:\s|$)/m.test(block)) return { path, repositoryPath, state: 'in-use' };
    const status = await ExecHelper.execFile('git', ['status', '--porcelain=v2', '--untracked-files=all'], { cwd: path, timeout: 10_000 }).catch(() => null);
    if (!status || status.exitCode !== 0) return { path, repositoryPath, state: 'unavailable' };
    // The tig runtime seeded scaffold files (`.tig-*`, `1rbun`, `1rtouch`) into
    // every managed worktree. Those artifacts make the worktree read as "dirty"
    // and would block the cleanup forever, even though they carry no user work.
    // Ignore them — but ONLY for worktrees living under the legacy tig root, so a
    // real project that happens to sit in the inventory is never silently wiped.
    const relevant = isUnderLegacyTigRoot(path) ? stripTigArtifactLines(status.stdout) : status.stdout;
    if (/^u /m.test(relevant)) return { path, repositoryPath, state: 'conflicted' };
    return { path, repositoryPath, state: relevant.trim() ? 'dirty' : 'clean' };
  }

  private async contractLegacySchema(): Promise<void> {
    const tables = await this.tableNames();
    const legacyTables = [...tables].filter(
      (name) => name.startsWith('tig_') || name.startsWith('change_scope') || name === 'change_snapshot_entity' || name === 'workspace_lease_entity',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      for (const table of legacyTables) await manager.query(`DROP TABLE IF EXISTS "${table.replaceAll('"', '""')}"`);
      for (const table of ['project_entity', 'conversation_entity', 'task_entity', 'task_comment_entity']) {
        if (!tables.has(table)) continue;
        const columns = (await manager.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>;
        for (const { name } of columns.filter(({ name }) => /tig|changeScope|autoIntegrate|worktreeCompletionAction/i.test(name))) {
          await manager.query(`ALTER TABLE "${table}" DROP COLUMN "${name.replaceAll('"', '""')}"`);
        }
      }
    });
  }

  private async tableNames(): Promise<Set<string>> {
    return new Set(((await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table'")) as Array<{ name: string }>).map(({ name }) => name));
  }

  private async isComplete(): Promise<boolean> {
    return ((await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [LEGACY_WORKSPACE_CLEANUP_ID])) as unknown[]).length > 0;
  }
}

async function pathExists(path: string): Promise<boolean> {
  return access(path)
    .then(() => true)
    .catch(() => false);
}

async function findGitWorktrees(root: string): Promise<string[]> {
  if (!(await pathExists(root))) return [];
  const found: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    let entries: Dir;
    try {
      entries = await opendir(directory);
    } catch {
      return;
    }
    for await (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.name === '.git' && (entry.isFile() || entry.isDirectory())) {
        found.push(dirname(path));
      } else if (entry.isDirectory()) {
        await visit(path);
      }
    }
  };
  await visit(root);
  return found;
}

export function legacyTigRoot(): string {
  return resolve(process.env.LILKA_LEGACY_TIG_ROOT || join(resolveLilkaDataDirectory(), 'tig'));
}

/** True when `path` lives inside the legacy tig data root (so its scaffold is disposable). */
export function isUnderLegacyTigRoot(path: string): boolean {
  const root = legacyTigRoot();
  const target = resolve(path);
  return target === root || target.startsWith(`${root}${sep}`);
}

/**
 * Filenames the tig runtime scaffolded into managed worktrees. They are pure
 * bookkeeping (env captures, smoke markers, git-output dumps) and never contain
 * user work, so their presence must not keep a legacy worktree "dirty".
 */
function isTigArtifactPath(relativePath: string): boolean {
  const name = relativePath.split('/').pop() ?? relativePath;
  return name.startsWith('.tig-') || name === '1rbun' || name === '1rtouch';
}

/**
 * Drops porcelain=v2 entries that refer only to tig scaffold artifacts, so the
 * remaining text is empty when a worktree holds nothing but that scaffold.
 * Non-artifact changes (real files, conflicts) are preserved verbatim.
 */
export function stripTigArtifactLines(porcelainV2: string): string {
  const kept = porcelainV2.split('\n').filter((line) => {
    if (!line) return false;
    const marker = line[0];
    // `1 ` ordinary, `2 ` renamed/copied, `? ` untracked, `! ` ignored, `u ` unmerged.
    if (marker === '1' || marker === '?' || marker === '!') {
      // Path is the final whitespace-delimited field on these lines.
      const filePath = line.slice(line.lastIndexOf(' ') + 1);
      return !isTigArtifactPath(filePath);
    }
    if (marker === '2') {
      // Renamed/copied: "2 <XY> ... <path>\t<origPath>"; the new path precedes the tab.
      const head = line.split('\t')[0] ?? line;
      const filePath = head.slice(head.lastIndexOf(' ') + 1);
      return !isTigArtifactPath(filePath);
    }
    // Unmerged (`u`) or anything unexpected: keep it — never hide a real conflict.
    return true;
  });
  return kept.join('\n');
}
