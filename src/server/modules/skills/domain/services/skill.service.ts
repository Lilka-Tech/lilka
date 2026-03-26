import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { DeleteResult } from 'typeorm';
import {
  CreateSkillFileInput,
  CreateSkillInput,
  UpdateSkillFileInput,
  UpdateSkillInput,
} from '../../inbound/dtos/skill.dtos';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillCliService } from './skill-cli.service';
import { SkillFilesystemService } from './skill-filesystem.service';

@Injectable()
export class SkillService {
  private readonly skillsDir = path.join(os.homedir(), '.agents', 'skills');

  constructor(
    private readonly repo: SkillRepositoryService,
    private readonly cli: SkillCliService,
    private readonly fileRepo: SkillFileRepositoryService,
    private readonly filesystemService: SkillFilesystemService,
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

  async create(data: CreateSkillInput) {
    const skill = await this.repo.create(data);

    await this.fileRepo.create({
      path: 'SKILL.md',
      content: data.promptTemplate,
      skill: { id: skill.id },
    });

    await this.fileRepo.create({
      path: 'manifest.json',
      content: JSON.stringify(
        {
          name: data.name,
          description: data.description,
          scripts: [],
        },
        null,
        2,
      ),
      skill: { id: skill.id },
    });

    await this.syncToFilesystem(skill.id);

    return this.repo.findById(skill.id);
  }

  async update(data: UpdateSkillInput) {
    if (data.name || data.promptTemplate || data.description) {
      const existing = await this.repo.findById(data.id);
      if (existing) {
        const name = data.name ?? existing.name;
        const description = data.description ?? existing.description;
        const content = data.promptTemplate ?? existing.promptTemplate;
        await this.writeSkillFile(name, description, content);

        if (data.name && data.name !== existing.name) {
          await this.removeSkillFile(existing.name);
        }
      }
    }
    return this.repo.update(data);
  }

  delete(id: string): Promise<DeleteResult> {
    return this.repo.delete(id);
  }

  async deleteWithFile(id: string): Promise<void> {
    const skill = await this.repo.findById(id);
    if (!skill) return;

    await this.removeSkillFile(skill.name);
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

  async createFile(data: CreateSkillFileInput) {
    const file = await this.fileRepo.create({
      path: data.path,
      content: data.content,
      skill: { id: data.skillId },
    });
    await this.syncPromptTemplate(data.skillId);
    await this.syncToFilesystem(data.skillId);
    return file;
  }

  async updateFile(data: UpdateSkillFileInput) {
    const existing = await this.fileRepo.findById(data.id);
    if (!existing) throw new Error('File not found');

    const updated = await this.fileRepo.update(data.id, {
      ...(data.path && { path: data.path }),
      ...(data.content !== undefined && { content: data.content }),
    });

    if (existing.skill) {
      await this.syncPromptTemplate(existing.skill.id);
      await this.syncToFilesystem(existing.skill.id);
    }
    return updated;
  }

  async deleteFile(fileId: string) {
    const file = await this.fileRepo.findById(fileId);
    if (!file) return;
    const skillId = file.skill?.id;
    await this.fileRepo.delete(fileId);
    if (skillId) {
      await this.syncPromptTemplate(skillId);
      await this.syncToFilesystem(skillId);
    }
  }

  private async syncToFilesystem(skillId: string) {
    const skill = await this.repo.findById(skillId);
    if (!skill) return;
    const files = await this.fileRepo.findBySkillId(skillId);
    await this.filesystemService.syncSkillToFilesystem(
      skill.name,
      files.map((f) => ({ path: f.path, content: f.content })),
    );
  }

  private async syncPromptTemplate(skillId: string) {
    const files = await this.fileRepo.findBySkillId(skillId);
    const skillMd = files.find((f) => f.path === 'SKILL.md');
    if (skillMd) {
      await this.repo.update({ id: skillId, promptTemplate: skillMd.content });
    }
  }

  private async writeSkillFile(name: string, description: string, content: string): Promise<void> {
    await fs.promises.mkdir(this.skillsDir, { recursive: true });
    const fileName = `${name}.md`;
    const filePath = path.join(this.skillsDir, fileName);

    const fileContent = `---
name: ${name}
description: ${description}
---

${content}`;

    await fs.promises.writeFile(filePath, fileContent, 'utf-8');
  }

  private async removeSkillFile(name: string): Promise<void> {
    const filePath = path.join(this.skillsDir, `${name}.md`);
    try {
      await fs.promises.unlink(filePath);
    } catch {
      // File may not exist
    }
  }
}
