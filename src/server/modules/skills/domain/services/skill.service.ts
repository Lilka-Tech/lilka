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
import { execAsync } from '@/server/modules/tools/outbound/ports/tools/utils/bash.util';

interface ManifestScript {
  name: string;
  description: string;
  entrypoint: string;
  arguments: { name: string; type: string; required: boolean; description: string }[];
}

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
    const result = await this.repo.update(data);
    if (result) {
      await this.syncToFilesystem(result.id);
    }
    return result;
  }

  delete(id: string): Promise<DeleteResult> {
    return this.repo.delete(id);
  }

  async deleteWithFile(id: string): Promise<void> {
    const skill = await this.repo.findById(id);
    if (!skill) return;
    await this.filesystemService.removeSkillDirectory(skill.name);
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
    if (data.path.includes('..')) {
      throw new Error('File path cannot contain ".."');
    }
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
    if (data.path && data.path.includes('..')) {
      throw new Error('File path cannot contain ".."');
    }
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

  async getSkillScripts(skillId: string): Promise<ManifestScript[]> {
    const files = await this.fileRepo.findBySkillId(skillId);
    const manifest = files.find((f) => f.path === 'manifest.json');
    if (!manifest) return [];

    try {
      const parsed = JSON.parse(manifest.content);
      return parsed.scripts || [];
    } catch {
      return [];
    }
  }

  async executeScript(
    skillId: string,
    scriptName: string,
    args: Record<string, string>,
  ): Promise<{ stdout: string; stderr: string }> {
    const skill = await this.repo.findById(skillId);
    if (!skill) throw new Error('Skill not found');

    const scripts = await this.getSkillScripts(skillId);
    const script = scripts.find((s) => s.name === scriptName);
    if (!script) throw new Error(`Script "${scriptName}" not found`);

    // Ensure files are on disk
    await this.syncToFilesystem(skillId);

    const skillDir = path.join(this.skillsDir, skill.name);
    const scriptPath = path.resolve(skillDir, script.entrypoint);
    if (!scriptPath.startsWith(skillDir + path.sep)) {
      throw new Error(`Invalid script entrypoint: ${script.entrypoint}`);
    }

    // Make executable
    await fs.promises.chmod(scriptPath, 0o755);

    // Execute using execFile (safe, no shell injection)
    const argValues = script.arguments
      .filter((a) => args[a.name] !== undefined)
      .map((a) => args[a.name]);

    const { stdout, stderr } = await execAsync(scriptPath, argValues, {
      timeout: 30000,
      cwd: process.cwd(),
    });

    return { stdout, stderr };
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

}
