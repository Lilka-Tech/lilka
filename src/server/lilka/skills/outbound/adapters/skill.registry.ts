import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillFilesystemContract } from '../../domain/contracts/skill-filesystem.contract';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';
import { SkillFileSyncService } from '../../domain/services/skill-file-sync.service';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { QuerySkillByNameUseCase } from '../../domain/use-cases/query-skill-by-name.use-case';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';
import { SkillDirectoryScanner } from './skill-directory.scanner';
import { SkillFrontmatterParser } from './skill-frontmatter.parser';

@Injectable()
export class SkillsRegistry implements OnApplicationBootstrap, OnApplicationShutdown {
  private watcher?: chokidar.FSWatcher;

  constructor(
    @InjectPinoLogger(SkillsRegistry.name)
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByNameUseCase: QuerySkillByNameUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    private readonly skillFilesystemService: SkillFilesystemContract,
    private readonly skillFileSyncService: SkillFileSyncService,
    private readonly frontmatterParser: SkillFrontmatterParser,
    private readonly directoryScanner: SkillDirectoryScanner,
  ) {}

  async onApplicationBootstrap() {
    this.logger.info('Initializing skills registry');
    await this.syncAllSkillDirectories();
    await this.migrateExistingSkills();
    this.startWatchingSkillDirectories();
  }

  async onApplicationShutdown() {
    this.logger.info('Shutting down skills registry');
    await this.watcher?.close();
    this.watcher = undefined;
  }

  private async syncAllSkillDirectories() {
    this.logger.info('Syncing skill directories');
    const directories = this.directoryScanner.getSkillDirectories();
    this.logger.debug({ directories }, 'Found skill directories');

    for (const dir of directories) {
      const isReady = this.directoryScanner.ensureDirectoryExists(dir);
      if (!isReady) {
        this.logger.warn({ dir }, 'Could not ensure directory exists');
        continue;
      }

      await this.syncSkillsFromDirectory(dir);
    }
    this.logger.info('Skill directories synced');
  }

  /**
   * @deprecated Legacy migration: creates SkillFileEntity records for skills
   * that still only have data in the deprecated `promptTemplate` column.
   * Safe to remove once all skills have been migrated to SkillFileEntity.
   */
  private async migrateExistingSkills() {
    const [allSkills, migrateError] = await this.querySkillsUseCase.execute({ includeInvalid: true });
    if (migrateError || !allSkills) return;
    let migrated = 0;
    for (const skill of allSkills) {
      if (!skill.files || skill.files.length === 0) {
        await this.createSkillFileUseCase.execute({
          skillId: skill.id,
          path: 'SKILL.md',
          content: skill.promptTemplate || '',
        });
        await this.createSkillFileUseCase.execute({
          skillId: skill.id,
          path: 'manifest.json',
          content: JSON.stringify(
            {
              name: skill.name,
              description: skill.description,
              scripts: [],
            },
            null,
            2,
          ),
        });
        migrated++;
      }
    }
    if (migrated > 0) {
      this.logger.warn(`Migrated ${migrated} skill(s) from deprecated promptTemplate column to SkillFileEntity`);
    }
  }

  private async syncSkillsFromDirectory(dir: string) {
    try {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (SkillFilePathPolicy.isSystemFilePath(entry.name)) continue;

        if (entry.isDirectory()) {
          const skillMdPath = path.join(fullPath, 'SKILL.md');
          try {
            await fs.promises.access(skillMdPath);
            await this.processSkillDirectory(fullPath, entry.name);
          } catch {}
        } else {
          await this.processSkillFile(fullPath);
        }
      }
    } catch (error) {
      this.logger.error(`Failed to sync directory ${dir}:`, error);
    }
  }

  private startWatchingSkillDirectories() {
    const watchPaths = this.directoryScanner.getSkillDirectories();
    this.watcher = chokidar.watch(watchPaths, {
      ignored: (filePath) => SkillFilePathPolicy.isSystemFilePath(filePath),
      persistent: true,
      ignoreInitial: true,
      depth: 2,
    });

    this.watcher.on('add', (filePath) => this.onSkillFileChanged(filePath));
    this.watcher.on('change', (filePath) => this.onSkillFileChanged(filePath));
  }

  private async onSkillFileChanged(filePath: string) {
    if (SkillFilePathPolicy.isSystemFilePath(filePath)) return;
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
      const isValid = await this.directoryScanner.isValidSkillFile(filePath);
      if (!isValid) return;

      const { content, name } = await this.readSkillFile(filePath, nameOverride);
      const description = this.frontmatterParser.extractDescription(content, filePath);
      const skill = await this.upsertSkill({ name, description, content });
      await this.syncSkillFiles(skill.id, [
        { path: 'SKILL.md', content },
        {
          path: 'manifest.json',
          content: JSON.stringify({ name, description, scripts: [] }, null, 2),
        },
      ]);
    } catch (error) {
      this.logger.warn(`Failed to sync skill from ${filePath}: ${error}`);
    }
  }

  private async processSkillDirectory(dirPath: string, nameOverride?: string) {
    try {
      const skillMdPath = path.join(dirPath, 'SKILL.md');
      const raw = await fs.promises.readFile(skillMdPath, 'utf-8');
      const { body, description: fmDescription } = this.frontmatterParser.parse(raw);
      const name = nameOverride || path.basename(dirPath);

      const description = fmDescription;
      const skill = await this.upsertSkill({ name, description, content: body });
      const newFiles = await this.skillFilesystemService.readSkillDirectory(dirPath);
      await this.syncSkillFiles(skill.id, newFiles);
    } catch (error) {
      this.logger.warn(`Failed to sync skill directory ${dirPath}: ${error}`);
    }
  }

  private async syncSkillFiles(skillId: string, files: Array<{ path: string; content: string }>): Promise<void> {
    await this.skillFileSyncService.syncFiles(skillId, files);
  }

  private async readSkillFile(filePath: string, nameOverride?: string): Promise<{ name: string; content: string }> {
    const raw = await fs.promises.readFile(filePath, 'utf-8');
    const ext = path.extname(filePath);
    const name = nameOverride || path.basename(filePath, ext);
    const content = this.frontmatterParser.stripFrontmatter(raw);

    return { name, content };
  }

  private async upsertSkill(data: { name: string; description?: string; content: string }) {
    const existingSkill = await this.querySkillByNameUseCase.execute(data.name);

    if (existingSkill) {
      const [updated, updateError] = await this.updateSkillUseCase.execute({
        id: existingSkill.id,
        ...(data.description === undefined ? {} : { description: data.description }),
        promptTemplate: data.content,
      });
      if (updateError) throw updateError;
      return updated ?? existingSkill;
    }

    const [createdSkill, createError] = await this.createSkillUseCase.execute({
      name: data.name,
      description: data.description ?? `Auto-imported skill from ${data.name}`,
      promptTemplate: data.content,
    });

    if (createError || !createdSkill) {
      throw createError ?? new Error(`Failed to create skill "${data.name}"`);
    }

    return createdSkill;
  }
}
