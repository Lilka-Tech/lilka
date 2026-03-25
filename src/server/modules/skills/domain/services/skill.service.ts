import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { DeleteResult } from 'typeorm';
import { CreateSkillInput, UpdateSkillInput } from '../../inbound/dtos/skill.dtos';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillCliService } from './skill-cli.service';

@Injectable()
export class SkillService {
  private readonly skillsDir = path.join(os.homedir(), '.agents', 'skills');

  constructor(
    private readonly repo: SkillRepositoryService,
    private readonly cli: SkillCliService,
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
    await this.writeSkillFile(data.name, data.description, data.promptTemplate);
    return this.repo.create(data);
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
