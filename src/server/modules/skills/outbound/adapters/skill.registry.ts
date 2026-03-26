import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { SkillFileRepositoryService } from '../../domain/repositories/skill-file.repository';
import { SkillFilesystemService } from '../../domain/services/skill-filesystem.service';
import { SkillService } from '../../domain/services/skill.service';

@Injectable()
export class SkillsRegistry implements OnApplicationBootstrap {
  private readonly logger = new Logger(SkillsRegistry.name);

  constructor(
    private readonly skillService: SkillService,
    private readonly skillFilesystemService: SkillFilesystemService,
    private readonly skillFileRepo: SkillFileRepositoryService,
  ) {}

  async onApplicationBootstrap() {
    await this.syncAllSkillDirectories();
    await this.migrateExistingSkills();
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

  private async migrateExistingSkills() {
    const allSkills = await this.skillService.findAll();
    for (const skill of allSkills) {
      if (!skill.files || skill.files.length === 0) {
        // Create SKILL.md file
        await this.skillService.createFile({
          skillId: skill.id,
          path: 'SKILL.md',
          content: skill.promptTemplate,
        });
        // Create manifest.json
        await this.skillService.createFile({
          skillId: skill.id,
          path: 'manifest.json',
          content: JSON.stringify({
            name: skill.name,
            description: skill.description,
            scripts: [],
          }, null, 2),
        });
      }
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
            await this.processSkillDirectory(fullPath, entry.name);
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
      depth: 2,
    });

    watcher.on('add', (filePath) => this.onSkillFileChanged(filePath));
    watcher.on('change', (filePath) => this.onSkillFileChanged(filePath));
  }

  private async onSkillFileChanged(filePath: string) {
    const basename = path.basename(filePath);
    if (basename === 'SKILL.md') {
      const dirPath = path.dirname(filePath);
      const dirName = path.basename(dirPath);
      await this.processSkillDirectory(dirPath, dirName);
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

      const skill = await this.upsertSkill({ name, description, content });

      // Create/update the single SkillFileEntity for this standalone file
      await this.skillFileRepo.deleteBySkillId(skill.id);
      await this.skillFileRepo.create({
        path: 'SKILL.md',
        content,
        skill: { id: skill.id },
      });
    } catch (error) {
      this.logger.warn(`Failed to sync skill from ${filePath}: ${error}`);
    }
  }

  private async processSkillDirectory(dirPath: string, nameOverride?: string) {
    try {
      const skillMdPath = path.join(dirPath, 'SKILL.md');
      const skillMdContent = await fs.promises.readFile(skillMdPath, 'utf-8');
      const name = nameOverride || path.basename(dirPath);
      const description = this.extractSkillDescription(skillMdContent, skillMdPath);

      const skill = await this.upsertSkill({ name, description, content: skillMdContent });

      // Read all files from the directory and sync them
      const files = await this.skillFilesystemService.readSkillDirectory(dirPath);
      await this.skillFileRepo.deleteBySkillId(skill.id);
      for (const file of files) {
        await this.skillFileRepo.create({
          path: file.path,
          content: file.content,
          skill: { id: skill.id },
        });
      }
    } catch (error) {
      this.logger.warn(`Failed to sync skill directory ${dirPath}: ${error}`);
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

  private async upsertSkill(data: {
    name: string;
    description: string;
    content: string;
  }) {
    const existingSkill = await this.skillService.findByName(data.name);

    if (existingSkill) {
      existingSkill.promptTemplate = data.content;
      existingSkill.description = data.description;
      await this.skillService.update(existingSkill);
      return existingSkill;
    }

    return this.skillService.create({
      name: data.name,
      description: data.description,
      promptTemplate: data.content,
    });
  }
}
