import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { normalizeResourceName, resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';

type TableRow = { id: string; name: string };

@Injectable()
export class ResourceNameUniquenessMigrationSeed implements OnModuleInit {
  constructor(@Inject(DataSource) private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    const tables = (await this.dataSource.query(`SELECT name FROM sqlite_master WHERE type='table'`)) as Array<{ name: string }>;
    const tableNames = new Set(tables.map((table) => table.name));
    const projectTable = pickTable(tableNames, ['project_entity', 'project']);
    const commandTable = pickTable(tableNames, ['command_entity', 'command']);
    const agentTable = pickTable(tableNames, ['agent_entity', 'agent']);
    const agencyTable = pickTable(tableNames, ['agency_entity', 'agency']);
    if (!projectTable) return;

    const projects = await this.readRows(projectTable, 'id', 'name');
    await this.dedupeGlobalNames(projectTable, projects);
    const refreshedProjects = await this.readRows(projectTable, 'id', 'name');
    const projectsById = new Map(refreshedProjects.map((project) => [project.id, project.name]));

    if (commandTable) {
      await this.dedupeScopedNames(commandTable, 'projectId', projectsById);
      await this.ensureIndex(`IDX_${commandTable}_project_name`, commandTable, 'projectId, lower(trim(name))', 'projectId IS NOT NULL');
    }
    if (agentTable) {
      await this.dedupeScopedNames(agentTable, 'scopeProjectId', projectsById);
      await this.ensureIndex(`IDX_${agentTable}_scope_project_name`, agentTable, 'scopeProjectId, lower(trim(name))', 'scopeProjectId IS NOT NULL');
      await this.ensureIndex(`IDX_${agentTable}_global_name`, agentTable, 'lower(trim(name))', 'scopeProjectId IS NULL');
    }
    if (agencyTable) {
      await this.dedupeScopedNames(agencyTable, 'projectId', projectsById);
      await this.ensureIndex(`IDX_${agencyTable}_project_name`, agencyTable, 'projectId, lower(trim(name))', 'projectId IS NOT NULL');
      await this.ensureIndex(`IDX_${agencyTable}_global_name`, agencyTable, 'lower(trim(name))', 'projectId IS NULL');
    }
    await this.ensureIndex(`IDX_${projectTable}_name`, projectTable, 'lower(trim(name))');
  }

  private async readRows(table: string, idColumn: string, nameColumn: string): Promise<TableRow[]> {
    return (await this.dataSource.query(`SELECT "${idColumn}" as id, "${nameColumn}" as name FROM "${table}"`)) as TableRow[];
  }

  private async dedupeGlobalNames(table: string, rows: TableRow[]): Promise<void> {
    const groups = new Map<string, TableRow[]>();
    for (const row of rows) {
      const key = normalizeResourceName(row.name);
      const bucket = groups.get(key) ?? [];
      bucket.push(row);
      groups.set(key, bucket);
    }
    for (const [, group] of groups) {
      if (group.length <= 1) continue;
      const existing = group.slice(0, 1);
      for (const duplicate of group.slice(1)) {
        const nextName = resolveUniqueResourceName(duplicate.name, existing);
        await this.dataSource.query(`UPDATE "${table}" SET name = ? WHERE id = ?`, [nextName, duplicate.id]);
        existing.push({ id: duplicate.id, name: nextName });
      }
    }
  }

  private async dedupeScopedNames(table: string, scopeColumn: string, projectsById: Map<string, string>): Promise<void> {
    const columns = (await this.dataSource.query(`PRAGMA table_info('${table}')`)) as Array<{ name: string }>;
    if (!columns.some((column) => column.name === scopeColumn)) return;
    const rows = (await this.dataSource.query(`SELECT id, name, "${scopeColumn}" as scopeId FROM "${table}"`)) as Array<{
      id: string;
      name: string;
      scopeId: string | null;
    }>;
    const groups = new Map<string, TableRow[]>();
    for (const row of rows) {
      const scopeKey = row.scopeId ?? '__global__';
      const key = `${scopeKey}::${normalizeResourceName(row.name)}`;
      const bucket = groups.get(key) ?? [];
      bucket.push({ id: row.id, name: row.name });
      groups.set(key, bucket);
    }
    for (const [key, group] of groups) {
      if (group.length <= 1) continue;
      const scopeId = key.split('::')[0];
      const projectName = scopeId === '__global__' ? undefined : projectsById.get(scopeId);
      const existing = group.slice(0, 1);
      for (const duplicate of group.slice(1)) {
        const nextName = resolveUniqueResourceName(duplicate.name, existing, { projectName });
        await this.dataSource.query(`UPDATE "${table}" SET name = ? WHERE id = ?`, [nextName, duplicate.id]);
        existing.push({ id: duplicate.id, name: nextName });
      }
    }
  }

  private async ensureIndex(name: string, table: string, expression: string, where?: string): Promise<void> {
    const existing = (await this.dataSource.query(`SELECT name FROM sqlite_master WHERE type='index' AND name=?`, [name])) as Array<{ name: string }>;
    if (existing.length > 0) return;
    const whereClause = where ? ` WHERE ${where}` : '';
    await this.dataSource.query(`CREATE UNIQUE INDEX IF NOT EXISTS "${name}" ON "${table}" (${expression})${whereClause}`);
  }
}

function pickTable(tableNames: Set<string>, candidates: string[]): string | null {
  return candidates.find((candidate) => tableNames.has(candidate)) ?? null;
}
