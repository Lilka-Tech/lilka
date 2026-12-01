import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { SkillFilesystemContract } from '../contracts/skill-filesystem.contract';
import { SkillRepository, type SkillWithFiles } from '../repositories/skill.repository';
import { SkillFileRepository } from '../repositories/skill-file.repository';
import { SkillFilePathPolicy } from './skill-file-path.policy';
import { assertSkillMemorySources, type SkillMaterializationReview } from './skill-memory-source-guard';
import { ensureSkillPackageRevisions, skillPackageRevision } from './skill-package-revision';
import { skillStorageKey } from './skill-storage-root';

@Injectable()
export class SkillFileSyncService {
  constructor(
    @InjectPinoLogger(SkillFileSyncService.name)
    private readonly logger: PinoLogger,
    private readonly repo: SkillRepository,
    private readonly fileRepo: SkillFileRepository,
    private readonly filesystemService: SkillFilesystemContract,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  assertSafeRelativePath(relativePath: string): void {
    this.logger.info(`Validating relative path: ${relativePath}`);
    SkillFilePathPolicy.assertSkillFilePath(relativePath);
  }

  async createDefaultFiles(skill: { id: string; name: string; description?: string | null }): Promise<void> {
    this.logger.info(`Creating default files for skill: ${skill.id}`);
    await Promise.all([
      this.fileRepo.create({
        path: 'SKILL.md',
        content: `# ${skill.name}\n\n${skill.description ?? ''}`,
        skill: { id: skill.id },
      }),
      this.fileRepo.create({
        path: 'manifest.json',
        content: JSON.stringify(
          {
            name: skill.name,
            description: skill.description ?? '',
            scripts: [],
          },
          null,
          2,
        ),
        skill: { id: skill.id },
      }),
    ]);
  }

  async removeSkillDirectory(skillName: string): Promise<void> {
    this.logger.info(`Removing skill directory: ${skillName}`);
    await this.filesystemService.removeSkillDirectory(skillName);
  }

  /**
   * Syncs both sides after a SkillFile mutation: updates the legacy
   * `promptTemplate` column (still used by the migration path) and writes
   * the canonical files to disk. Callers should use this instead of calling
   * either side individually to keep DB + filesystem consistent.
   */
  async syncPromptTemplateAndFilesystem(skillId: string): Promise<void> {
    this.logger.info(`Syncing prompt template and filesystem for skill: ${skillId}`);
    await this.syncPromptTemplate(skillId);
    await this.syncToFilesystem(skillId);
  }

  /**
   * @deprecated Syncs the legacy `promptTemplate` column from the SKILL.md file content.
   * Kept only so the migration path in SkillsRegistry can still read `promptTemplate`.
   * Will be removed once the `promptTemplate` column is dropped.
   */
  async syncPromptTemplate(skillId: string): Promise<void> {
    const files = SkillFilePathPolicy.filterSkillFiles(await this.fileRepo.findBySkillId(skillId));
    const skillMd = files.find((file) => file.path === 'SKILL.md');
    if (skillMd) {
      this.logger.info(`Syncing prompt template from SKILL.md for skill: ${skillId}`);
    }
  }

  async syncIncrementalToFilesystem(
    metadata: { id: string; name: string; originProjectId?: string | null; originCapabilityId?: string | null; installationOrigin?: string; revision: string },
    review?: SkillMaterializationReview,
  ): Promise<boolean> {
    if (!this.db) throw new Error('SKILL_INCREMENTAL_DATABASE_REQUIRED');
    if (review?.db === this.db && review.checked.has(metadata.id)) {
      if (review.blocked.has(metadata.id)) throw new Error('Skill procedure requires review after supporting source deletion or revision');
    } else await assertSkillMemorySources(this.db, metadata.id);
    if (await this.filesystemService.hasCurrentRevision(skillStorageKey(metadata), metadata.revision)) return false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const revision = await skillPackageRevision(this.db, metadata.id);
      const skill = await this.repo.findById(metadata.id);
      if (!skill) return false;
      if (revision !== (await skillPackageRevision(this.db, metadata.id))) continue;
      await assertSkillMemorySources(this.db, skill.id);
      await this.filesystemService.changeSkillDirectory(
        {
          previousName: skillStorageKey(skill),
          nextName: skillStorageKey(skill),
          files: SkillFilePathPolicy.filterSkillFiles(skill.files).map((file) => ({ path: file.path, content: file.content })),
          reuseIdentical: true,
          sourceRevision: revision,
        },
        async () => {
          if (revision !== (await skillPackageRevision(this.db!, metadata.id))) throw new Error('SKILL_PACKAGE_REVISION_CHANGED');
        },
      );
      return true;
    }
    throw new Error('SKILL_PACKAGE_REVISION_UNSTABLE');
  }

  async syncToFilesystem(skillId: string, options?: { reuseIdentical?: boolean }): Promise<void> {
    this.logger.info(`Syncing skill to filesystem: ${skillId}`);
    if (!this.db) {
      const [skill, rawFiles] = await Promise.all([this.repo.findById(skillId), this.fileRepo.findBySkillId(skillId)]);
      if (skill) await this.syncSnapshotToFilesystem({ ...skill, files: rawFiles }, options);
      return;
    }
    await serializeDataSourceWrite(this.db, async () => {
      await ensureSkillPackageRevisions(this.db!);
      for (let attempt = 0; attempt < 3; attempt++) {
        const revision = await skillPackageRevision(this.db!, skillId);
        const [skill, rawFiles] = await Promise.all([this.repo.findById(skillId), this.fileRepo.findBySkillId(skillId)]);
        if (!skill) return;
        if (!revision || revision !== (await skillPackageRevision(this.db!, skillId))) continue;
        await assertSkillMemorySources(this.db!, skillId);
        const files = SkillFilePathPolicy.filterSkillFiles(rawFiles).map((file) => ({ path: file.path, content: file.content }));
        await this.filesystemService.changeSkillDirectory(
          { previousName: skillStorageKey(skill), nextName: skillStorageKey(skill), files, reuseIdentical: options?.reuseIdentical, sourceRevision: revision },
          async () => {
            if (revision !== (await skillPackageRevision(this.db!, skillId))) throw new Error('SKILL_PACKAGE_REVISION_CHANGED');
            await assertSkillMemorySources(this.db!, skillId);
          },
        );
        return;
      }
      throw new Error('SKILL_PACKAGE_REVISION_UNSTABLE');
    });
  }

  /** Bootstrap already loaded the authoritative package; avoid querying it twice. */
  async syncSnapshotToFilesystem(skill: SkillWithFiles, options?: { reuseIdentical?: boolean }): Promise<void> {
    if (this.db) await assertSkillMemorySources(this.db, skill.id);

    const files = SkillFilePathPolicy.filterSkillFiles(skill.files);
    await this.filesystemService.syncSkillToFilesystem(
      skillStorageKey(skill),
      files.map((file) => ({ path: file.path, content: file.content })),
      options,
    );
  }

  async syncFiles(skillId: string, files: Array<{ path: string; content: string }>): Promise<void> {
    this.logger.info(`Syncing files for skill: ${skillId}, count=${files.length}`);
    const allowedFiles = SkillFilePathPolicy.filterSkillFiles(files);
    for (const file of allowedFiles) {
      this.assertSafeRelativePath(file.path);
    }
    const existingFiles = await this.fileRepo.findBySkillId(skillId);
    const existingByPath = new Map(existingFiles.map((file) => [file.path, file]));

    for (const file of allowedFiles) {
      const existing = existingByPath.get(file.path);
      if (existing) {
        await this.fileRepo.update(existing.id, { content: file.content, path: file.path });
        continue;
      }

      await this.fileRepo.create({
        path: file.path,
        content: file.content,
        skill: { id: skillId },
      });
    }
  }
}
