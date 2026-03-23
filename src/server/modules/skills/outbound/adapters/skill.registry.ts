import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { SkillService } from '../../domain/services/skill.service';

@Injectable()
export class SkillsRegistry implements OnApplicationBootstrap {
  constructor(private readonly skillService: SkillService) {}

  async onApplicationBootstrap() {
    await this.syncAllSkillDirectories();
    this.startWatchingSkillDirectories();
  }

  private getSkillDirectories(): string[] {
    const homeDir = os.homedir();

    return [
      path.join(homeDir, '.agents', 'skills'),
      path.join(homeDir, '.claude', 'skills'),
      path.join(homeDir, '.gemini', 'skills'),
    ];
  }

  private ensureDirectoryExists(dir: string): boolean {
    if (fs.existsSync(dir)) return true;

    try {
      fs.mkdirSync(dir, { recursive: true });
      return true;
    } catch {
      return false;
    }
  }

  private async syncAllSkillDirectories() {
    const directories = this.getSkillDirectories();

    for (const dir of directories) {
      const isReady = this.ensureDirectoryExists(dir);
      if (!isReady) continue;

      await this.syncSkillsFromDirectory(dir);
    }
  }

  private async syncSkillsFromDirectory(dir: string) {
    try {
      const files = await fs.promises.readdir(dir);

      for (const file of files) {
        const filePath = path.join(dir, file);
        await this.processSkillFile(filePath);
      }
    } catch (error) {
      console.error(`Failed to sync directory ${dir}:`, error);
    }
  }

  private startWatchingSkillDirectories() {
    const watcher = chokidar.watch(this.getSkillDirectories(), {
      ignored: /(^|[/\\])\../,
      persistent: true,
      ignoreInitial: true,
    });

    watcher.on('add', this.onSkillFileChanged.bind(this));
    watcher.on('change', this.onSkillFileChanged.bind(this));
  }

  private async onSkillFileChanged(filePath: string) {
    await this.processSkillFile(filePath);
  }

  private async processSkillFile(filePath: string) {
    try {
      const isValidSkillFile = await this.isValidSkillFile(filePath);

      if (!isValidSkillFile) return;

      const { content, name } = await this.readSkillFile(filePath);

      const description = this.extractSkillDescription(content, filePath);

      await this.upsertSkill({
        name,
        description,
        content,
      });
    } catch (error) {
      console.error(`Failed to sync system skill from ${filePath}:`, error);
    }
  }

  private async isValidSkillFile(filePath: string): Promise<boolean> {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) return false;

    const ext = path.extname(filePath);
    return ['.md', '.txt', '.json'].includes(ext);
  }

  private async readSkillFile(filePath: string): Promise<{ name: string; content: string }> {
    const content = await fs.promises.readFile(filePath, 'utf-8');
    const ext = path.extname(filePath);
    const name = path.basename(filePath, ext);

    return { name, content };
  }

  private extractSkillDescription(content: string, filePath: string): string {
    const defaultDescription = `Auto-imported system skill from ${filePath}`;

    const match = content.match(/^description:\s*([^\r\n]+)/im);

    if (!match) return defaultDescription;

    return match[1].trim().replace(/^["'](.*)["']$/, '$1');
  }

  private async upsertSkill(data: { name: string; description: string; content: string }) {
    const existingSkill = await this.skillService.findByName(data.name);

    if (existingSkill) {
      await this.updateExistingSkill(existingSkill, data);
    } else {
      await this.createNewSkill(data);
    }
  }

  private async updateExistingSkill(skill: any, data: { description: string; content: string }) {
    skill.promptTemplate = data.content;
    skill.description = data.description;

    await this.skillService.update(skill);
  }

  private async createNewSkill(data: { name: string; description: string; content: string }) {
    await this.skillService.create({
      name: data.name,
      description: data.description,
      promptTemplate: data.content,
    });
  }
}
