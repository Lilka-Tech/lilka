import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PortableHistoryBundleService } from '@/server/lilka/harness/history/portable-history-bundle.service';
import { portableRootIsReady } from '@/server/lilka/harness/portable/portable-v0.helpers';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { assertSkillMemorySources } from '@/server/lilka/skills/domain/services/skill-memory-source-guard';
import { packHarnessDirectory, packPortableRuntimeDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';
import { HarnessLocationResolver } from './harness-location-resolver.service';

@Injectable()
export class HarnessCloudBundleService {
  constructor(
    private readonly locations: HarnessLocationResolver,
    private readonly history: PortableHistoryBundleService,
    private readonly memories: NativeMemoryMigrationService,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  async packProjectHarness(projectId: string): Promise<Buffer> {
    if (this.db) {
      const [bindings] = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='skill_learning_sources'");
      if (bindings) {
        const skills = await this.db.getRepository(SkillEntity).findBy({ originProjectId: projectId });
        for (const skill of skills) await assertSkillMemorySources(this.db, skill.id);
      }
      const [table] = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_skill_source_review'");
      if (table) {
        const [blocked] = await this.db.query('SELECT skill_id FROM memory_skill_source_review WHERE project_id=? LIMIT 1', [projectId]);
        if (blocked) throw new ConflictException('Harness skill requires review after supporting source deletion before sharing');
      }
    }
    const location = await this.locations.resolve(projectId);
    if (location.project.harnessSharingEnabled) {
      const result = await this.memories.migrate({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.PROJECT, id: projectId },
        project: location.project,
      });
      if (result.conflicts || result.projection.conflicts.length || result.projection.pending || result.projection.errors.length)
        throw new ConflictException('Harness memory must be synchronized and conflicts resolved before sharing');
    }
    const portable = await this.locations.resolvePortable(projectId).catch(() => null);
    if (portable && portableRootIsReady(portable.migrationState)) return packPortableRuntimeDirectory(portable.root);
    const { harnessRoot } = await this.locations.resolve(projectId);
    return packHarnessDirectory(harnessRoot);
  }

  /** Integrity metadata for journal objects uploaded outside the bounded runtime archive. */
  async projectHistoryInventory(projectId: string) {
    const portable = await this.locations.resolvePortable(projectId);
    if (!portableRootIsReady(portable.migrationState)) return [];
    return this.history.inventory(portable.root);
  }

  async streamProjectHistoryFile(projectId: string, relativePath: string) {
    const portable = await this.locations.resolvePortable(projectId);
    if (!portableRootIsReady(portable.migrationState)) throw new Error('Project has not initialized portable history in `.agents`');
    const entry = (await this.history.inventory(portable.root)).find((candidate) => candidate.path === relativePath);
    if (!entry) throw new Error(`Portable history file is not present in the integrity inventory: ${relativePath}`);
    return { entry, stream: this.history.stream(portable.root, relativePath) };
  }
}
