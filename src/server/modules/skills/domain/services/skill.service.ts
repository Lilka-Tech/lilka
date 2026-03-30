import { Injectable } from '@nestjs/common';
import { DeleteResult } from 'typeorm';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillCliService } from './skill-cli.service';
import { SkillFileSyncService } from './skill-file-sync.service';
import { SkillScriptService } from './skill-script.service';

export interface SkillCreateData {
  name: string;
  description: string;
  /** @deprecated Used only by SkillsRegistry migration. Will be removed with the column. */
  promptTemplate?: string;
  groupId?: string;
}

export interface SkillUpdateData extends Omit<Partial<SkillCreateData>, 'groupId'> {
  id: string;
  groupId?: string | null;
}

export interface SkillFileCreateData {
  skillId: string;
  path: string;
  content: string;
}

export interface SkillFileUpdateData {
  id: string;
  path?: string;
  content?: string;
}

@Injectable()
export class SkillService {
  constructor(
    private readonly repo: SkillRepositoryService,
    private readonly cli: SkillCliService,
    private readonly fileRepo: SkillFileRepositoryService,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly scriptService: SkillScriptService,
  ) {}

  findAll() {
    return this.repo.findAll();
  }

  findById(id: string) {
    return this.repo.findById(id);
  }

  findByName(name: string) {
    return this.repo.findByName(name);
  }

  async create(data: SkillCreateData) {
    const repoData = {
      name: data.name,
      description: data.description,
      promptTemplate: data.promptTemplate ?? `# ${data.name}\n\n${data.description}\n`,
      groupId: data.groupId,
    };
    const skill = await this.repo.create(repoData);
    await this.fileSyncService.createDefaultFiles(skill);

    return this.repo.findById(skill.id);
  }

  async update(data: SkillUpdateData) {
    return this.repo.update(data);
  }

  delete(id: string): Promise<DeleteResult> {
    return this.repo.delete(id);
  }

  async deleteWithFile(id: string): Promise<void> {
    const skill = await this.repo.findById(id);
    if (!skill) return;
    await this.fileSyncService.removeSkillDirectory(skill.name);
    await this.repo.delete(id);
  }

  async findOnline(query: string) {
    return this.cli.find(query);
  }

  async install(repo: string, skillName?: string) {
    await this.cli.install(repo, skillName);
  }

  findFilesBySkillId(skillId: string) {
    return this.fileRepo.findBySkillId(skillId);
  }

  async createFile(data: SkillFileCreateData) {
    this.fileSyncService.assertSafeRelativePath(data.path);
    const file = await this.fileRepo.create({
      path: data.path,
      content: data.content,
      skill: { id: data.skillId },
    });
    await this.fileSyncService.syncPromptTemplateAndFilesystem(data.skillId);
    return file;
  }

  async updateFile(data: SkillFileUpdateData) {
    if (data.path) {
      this.fileSyncService.assertSafeRelativePath(data.path);
    }
    const existing = await this.fileRepo.findById(data.id);
    if (!existing) throw new Error('File not found');

    const updated = await this.fileRepo.update(data.id, {
      ...(data.path && { path: data.path }),
      ...(data.content !== undefined && { content: data.content }),
    });

    if (existing.skill) {
      await this.fileSyncService.syncPromptTemplateAndFilesystem(existing.skill.id);
    }
    return updated;
  }

  async deleteFile(fileId: string) {
    const file = await this.fileRepo.findById(fileId);
    if (!file) return;
    const skillId = file.skill?.id;
    await this.fileRepo.delete(fileId);
    if (skillId) {
      await this.fileSyncService.syncPromptTemplateAndFilesystem(skillId);
    }
  }

  async getSkillScripts(skillId: string) {
    return this.scriptService.getSkillScripts(skillId);
  }

  async executeScript(
    skillId: string,
    scriptName: string,
    args: Record<string, string>,
  ): Promise<{ stdout: string; stderr: string }> {
    return this.scriptService.executeScript(skillId, scriptName, args);
  }
}
