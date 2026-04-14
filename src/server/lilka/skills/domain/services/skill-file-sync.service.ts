import { Injectable } from '@nestjs/common';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';
import { SkillFilesystemService } from './skill-filesystem.service';

interface SkillRecord {
  id: string;
  name: string;
  description?: string;
  promptTemplate?: string;
}

@Injectable()
export class SkillFileSyncService {
  constructor(
    private readonly repo: SkillRepositoryService,
    private readonly fileRepo: SkillFileRepositoryService,
    private readonly filesystemService: SkillFilesystemService,
  ) {}

  assertSafeRelativePath(relativePath: string): void {
    if (relativePath.includes('..')) {
      throw new Error('File path cannot contain ".."');
    }
  }

  async createDefaultFiles(skill: SkillRecord): Promise<void> {
    await this.fileRepo.create({
      path: 'SKILL.md',
      content: skill.promptTemplate ?? '',
      skill: { id: skill.id },
    });

    await this.fileRepo.create({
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
    });
  }

  async removeSkillDirectory(skillName: string): Promise<void> {
    await this.filesystemService.removeSkillDirectory(skillName);
  }

  /**
   * Syncs both sides after a SkillFile mutation: updates the legacy
   * `promptTemplate` column (still used by the migration path) and writes
   * the canonical files to disk. Callers should use this instead of calling
   * either side individually to keep DB + filesystem consistent.
   */
  async syncPromptTemplateAndFilesystem(skillId: string): Promise<void> {
    await this.syncPromptTemplate(skillId);
    await this.syncToFilesystem(skillId);
  }

  /**
   * @deprecated Syncs the legacy `promptTemplate` column from the SKILL.md file content.
   * Kept only so the migration path in SkillsRegistry can still read `promptTemplate`.
   * Will be removed once the `promptTemplate` column is dropped.
   */
  async syncPromptTemplate(skillId: string): Promise<void> {
    const files = await this.fileRepo.findBySkillId(skillId);
    const skillMd = files.find((file) => file.path === 'SKILL.md');
    if (skillMd) {
      await this.repo.update({ id: skillId, promptTemplate: skillMd.content });
    }
  }

  async syncToFilesystem(skillId: string): Promise<void> {
    const skill = await this.repo.findById(skillId);
    if (!skill) return;

    const files = await this.fileRepo.findBySkillId(skillId);
    await this.filesystemService.syncSkillToFilesystem(
      skill.name,
      files.map((file) => ({ path: file.path, content: file.content })),
    );
  }

  async syncFiles(skillId: string, files: Array<{ path: string; content: string }>): Promise<void> {
    const existingFiles = await this.fileRepo.findBySkillId(skillId);
    const existingByPath = new Map(existingFiles.map((file) => [file.path, file]));

    for (const file of files) {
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
