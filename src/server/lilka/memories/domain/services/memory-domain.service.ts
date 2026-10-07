import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { nativeMemoryScope } from './native-memory-store.service';

export interface MemoryDomain {
  id: string;
  projectId: string;
  name: string;
  skillIds: string[];
  revision: number;
}
@Injectable()
export class MemoryDomainService {
  private initialized?: Promise<void>;
  constructor(@InjectDataSource() private readonly db: DataSource) {}
  initialize() {
    this.initialized ??= runSerializedTransaction(this.db, async (manager) => {
      await manager.query(
        'CREATE TABLE IF NOT EXISTS memory_domains (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL)',
      );
    });
    return this.initialized;
  }
  async list(input: ResolveMemoryStoreInput): Promise<MemoryDomain[]> {
    await this.initialize();
    nativeMemoryScope(input);
    if (input.scope.type !== MemoryStoreScopeType.PROJECT) return [];
    return (await this.db.query('SELECT payload FROM memory_domains WHERE project_id=? ORDER BY id', [input.scope.id])).map((row: { payload: string }) =>
      JSON.parse(row.payload),
    );
  }
  async assertLinks(input: ResolveMemoryStoreInput, domainId?: string, skillIds: string[] = []) {
    nativeMemoryScope(input);
    if ((domainId || skillIds.length) && input.scope.type !== MemoryStoreScopeType.PROJECT) throw new Error('Domain and skill links require a project');
    if (new Set(skillIds).size !== skillIds.length) throw new Error('Duplicate skill link');
    if (domainId) {
      const domain = (await this.list(input)).find((domain) => domain.id === domainId);
      if (!domain || skillIds.some((id) => !domain.skillIds.includes(id))) throw new Error('Domain links belong to another project or domain');
    }
    for (const id of skillIds) {
      const skill = await this.db.getRepository(SkillEntity).findOneBy({ id });
      if (!skill || skill.originProjectId !== input.scope.id) throw new Error('Skill must be independently owned by this project');
    }
  }
  async save(input: ResolveMemoryStoreInput, value: { id?: string; name: string; skillIds: string[]; expectedRevision: number }) {
    await this.initialize();
    const parsed = z
      .object({
        id: z.uuid().optional(),
        name: z.string().trim().min(1).max(300),
        skillIds: z.array(z.uuid()).max(20),
        expectedRevision: z.number().int().nonnegative(),
      })
      .strict()
      .parse(value);
    if (input.scope.type !== MemoryStoreScopeType.PROJECT) throw new Error('Domain requires project scope');
    await this.assertLinks(input, undefined, parsed.skillIds);
    return runSerializedTransaction(this.db, async (manager) => {
      const id = parsed.id ?? randomUUID();
      const [row] = await manager.query('SELECT * FROM memory_domains WHERE id=?', [id]);
      if (row && row.project_id !== input.scope.id) throw new Error('Domain belongs to another project');
      if (Number(row?.revision ?? 0) !== parsed.expectedRevision) throw new Error('Domain revision changed');
      const domain: MemoryDomain = { id, projectId: input.scope.id, name: parsed.name, skillIds: parsed.skillIds, revision: parsed.expectedRevision + 1 };
      await manager.query('INSERT INTO memory_domains VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload', [
        id,
        input.scope.id,
        domain.revision,
        JSON.stringify(domain),
      ]);
      return domain;
    });
  }
}
