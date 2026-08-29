import { access, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ServiceUnavailableException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';

const REQUIRED_MIGRATIONS = [
  '202608290001-tig-v1',
  '202608290002-tig-v2-repair',
  '202608290003-tig-root-preference',
  '202608290004-tig-git-operation-state',
  '202608290005-tig-terminal-owner',
  '202608290006-tig-member-identity-repair',
  '202608290007-tig-git-authorization-source',
  '202608290008-tig-only-cutover',
  '202608290009-tig-legacy-table-cleanup',
];

export type TigReadinessReport = {
  ready: boolean;
  checkedAt: Date;
  failures: Array<{ code: string; message: string; count?: number }>;
  metrics: { projectsWithoutPrincipal: number; activeScopesWithoutSession: number; missingPrivateRefs: number; membersWithoutCheckpoint: number };
};

@Injectable()
export class TigReadinessService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource, private readonly layout: TigWorkspaceLayoutService) {}

  async inspect(): Promise<TigReadinessReport> {
    const failures: TigReadinessReport['failures'] = [];
    const tables = new Set(((await this.dataSource.query("SELECT name FROM sqlite_master WHERE type='table'")) as Array<{ name: string }>).map((row) => row.name));
    for (const table of ['tig_root_entity', 'tig_root_member_entity', 'tig_session_entity', 'tig_checkpoint_entity', 'tig_git_operation_entity']) {
      if (!tables.has(table)) failures.push({ code: 'TIG_SCHEMA_MISSING', message: `Tabela obrigatória ausente: ${table}` });
    }
    let applied = new Set<string>();
    if (tables.has('lilka_schema_migration')) {
      applied = new Set(((await this.dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>).map((row) => row.id));
    }
    for (const id of REQUIRED_MIGRATIONS) if (!applied.has(id)) failures.push({ code: 'TIG_MIGRATION_MISSING', message: `Migração TIG obrigatória ausente: ${id}` });

    let projectsWithoutPrincipal = 0;
    let activeScopesWithoutSession = 0;
    let missingPrivateRefs = 0;
    let membersWithoutCheckpoint = 0;
    if (tables.has('tig_root_entity') && tables.has('project_entity')) {
      projectsWithoutPrincipal = Number((await this.dataSource.query(`SELECT count(*) total FROM project_entity p WHERE NOT EXISTS (
        SELECT 1 FROM tig_root_entity r WHERE r.projectId=p.id AND r.name='Principal' AND r.status='active')`))[0]?.total ?? 0);
      if (projectsWithoutPrincipal) failures.push({ code: 'TIG_PRINCIPAL_ROOT_MISSING', message: 'Existem projetos sem Root Principal ativa.', count: projectsWithoutPrincipal });
    }
    if (tables.has('change_scope_entity') && tables.has('tig_session_entity')) {
      activeScopesWithoutSession = Number((await this.dataSource.query(`SELECT count(*) total FROM change_scope_entity s
        WHERE s.status IN ('preparing','active','quiescent','review_pending','integration_pending','integrating','conflicted')
        AND s.tigRootId IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM tig_session_entity ts WHERE ts.scopeId=s.id)`))[0]?.total ?? 0);
      if (activeScopesWithoutSession) failures.push({ code: 'TIG_SESSION_MISSING', message: 'Existem scopes ativos sem sessão TIG.', count: activeScopesWithoutSession });
    }
    if (tables.has('tig_checkpoint_entity')) {
      membersWithoutCheckpoint = Number((await this.dataSource.query("SELECT count(*) total FROM tig_root_member_entity WHERE status='active' AND currentCheckpointId IS NULL"))[0]?.total ?? 0);
      if (membersWithoutCheckpoint) failures.push({ code: 'TIG_MEMBER_CHECKPOINT_MISSING', message: 'Existem membros TIG ativos sem checkpoint.', count: membersWithoutCheckpoint });
      const checkpoints = (await this.dataSource.query("SELECT repositoryPath, privateRef FROM tig_checkpoint_entity c JOIN tig_root_member_entity m ON m.id=c.rootMemberId WHERE c.driver='git' AND c.privateRef IS NOT NULL AND c.privateRef != ''")) as Array<{ repositoryPath: string; privateRef: string }>;
      for (const checkpoint of checkpoints) {
        const result = await ExecHelper.execFile('git', ['show-ref', '--verify', '--quiet', checkpoint.privateRef], { cwd: checkpoint.repositoryPath, timeout: 5_000 });
        if (result.exitCode !== 0) missingPrivateRefs += 1;
      }
      if (missingPrivateRefs) failures.push({ code: 'TIG_PRIVATE_REF_MISSING', message: 'Existem checkpoints Git sem ref privada recuperável.', count: missingPrivateRefs });
    }
    try {
      const storage = this.layout.storageRoot();
      await mkdir(storage, { recursive: true });
      const probe = join(storage, `.readiness-${process.pid}-${Date.now()}`);
      await writeFile(probe, 'tig');
      await access(probe);
      await rm(probe, { force: true });
    } catch (error) {
      failures.push({ code: 'TIG_STORAGE_UNAVAILABLE', message: error instanceof Error ? error.message : String(error) });
    }
    return { ready: failures.length === 0, checkedAt: new Date(), failures, metrics: { projectsWithoutPrincipal, activeScopesWithoutSession, missingPrivateRefs, membersWithoutCheckpoint } };
  }

  async assertReady(): Promise<void> {
    const report = await this.inspect();
    if (!report.ready) throw new ServiceUnavailableException({ code: 'TIG_NOT_READY', message: 'TIG não está íntegro; novo trabalho foi bloqueado.', report });
  }
}
