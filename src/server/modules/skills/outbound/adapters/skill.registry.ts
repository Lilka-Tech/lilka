import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { SkillService } from '../../domain/services/skill.service';

@Injectable()
export class SkillsRegistry implements OnApplicationBootstrap {
  private readonly logger = new Logger(SkillsRegistry.name);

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
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          // Look for SKILL.md inside the subdirectory
          const skillMdPath = path.join(fullPath, 'SKILL.md');
          try {
            await fs.promises.access(skillMdPath);
            await this.processSkillFile(skillMdPath, entry.name);
          } catch {
            // No SKILL.md in this dir, skip
          }
        } else {
          await this.processSkillFile(fullPath);
        }
      }
    } catch (error) {
      this.logger.error(`Failed to sync directory ${dir}:`, error);
    }
  }

  private startWatchingSkillDirectories() {
    const watchPaths = this.getSkillDirectories();
    const watcher = chokidar.watch(watchPaths, {
      ignored: /(^|[/\\])\../,
      persistent: true,
      ignoreInitial: true,
      depth: 1,
    });

    watcher.on('add', (filePath) => this.onSkillFileChanged(filePath));
    watcher.on('change', (filePath) => this.onSkillFileChanged(filePath));
  }

  private async onSkillFileChanged(filePath: string) {
    const basename = path.basename(filePath);
    if (basename === 'SKILL.md') {
      const dirName = path.basename(path.dirname(filePath));
      await this.processSkillFile(filePath, dirName);
    } else {
      await this.processSkillFile(filePath);
    }
  }

  private async processSkillFile(filePath: string, nameOverride?: string) {
    try {
      const isValid = await this.isValidSkillFile(filePath);
      if (!isValid) return;

      const { content, name } = await this.readSkillFile(filePath, nameOverride);
      const description = this.extractSkillDescription(content, filePath);

      await this.upsertSkill({ name, description, content });
    } catch (error) {
      this.logger.warn(`Failed to sync skill from ${filePath}: ${error}`);
    }
  }

  private async isValidSkillFile(filePath: string): Promise<boolean> {
    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) return false;

      const ext = path.extname(filePath);
      return ['.md', '.txt', '.json'].includes(ext);
    } catch {
      return false;
    }
  }

  private async readSkillFile(
    filePath: string,
    nameOverride?: string,
  ): Promise<{ name: string; content: string }> {
    const content = await fs.promises.readFile(filePath, 'utf-8');
    const ext = path.extname(filePath);
    const name = nameOverride || path.basename(filePath, ext);

    return { name, content };
  }

  private extractSkillDescription(content: string, filePath: string): string {
    const defaultDescription = `Auto-imported skill from ${path.basename(path.dirname(filePath))}`;

    const match = content.match(/^description:\s*([^\r\n]+)/im);
    if (!match) return defaultDescription;

    return match[1].trim().replace(/^["'](.*)["']$/, '$1');
  }

  private async upsertSkill(data: { name: string; description: string; content: string }) {
    const existingSkill = await this.skillService.findByName(data.name);

    if (existingSkill) {
      existingSkill.promptTemplate = data.content;
      existingSkill.description = data.description;
      await this.skillService.update(existingSkill);
    } else {
      await this.skillService.create({
        name: data.name,
        description: data.description,
        promptTemplate: data.content,
      });
    }
  }
}
