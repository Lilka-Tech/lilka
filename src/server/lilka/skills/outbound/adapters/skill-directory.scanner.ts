import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';

type SkillDirectoryFileSystem = Pick<typeof fs, 'existsSync' | 'mkdirSync' | 'readdirSync' | 'statSync'> & {
  promises: Pick<typeof fs.promises, 'stat'>;
};

@Injectable()
export class SkillDirectoryScanner {
  private readonly fileSystem: SkillDirectoryFileSystem = fs;

  constructor(
    @InjectPinoLogger(SkillDirectoryScanner.name)
    private readonly logger: PinoLogger,
  ) {}

  getSkillDirectories(): string[] {
    const homeDir = os.homedir();

    const dirs = [
      path.join(homeDir, '.agents', 'skills'),
      path.join(homeDir, '.claude', 'skills'),
      path.join(homeDir, '.gemini', 'skills'),
      path.join(homeDir, '.cursor', 'skills'),
      path.join(homeDir, '.windsurf', 'skills'),
      path.join(homeDir, '.copilot', 'skills'),
      path.join(homeDir, '.cline', 'skills'),
    ];

    this.logger.debug({ dirs }, 'Base skill directories');

    const pluginCacheDir = path.join(homeDir, '.claude', 'plugins', 'cache');
    try {
      const pluginDirs = this.fileSystem.readdirSync(pluginCacheDir, { withFileTypes: true });
      for (const pluginDir of pluginDirs) {
        if (!pluginDir.isDirectory()) continue;
        const pluginPath = path.join(pluginCacheDir, pluginDir.name);
        try {
          const versions = this.fileSystem.readdirSync(pluginPath, { withFileTypes: true });
          for (const version of versions) {
            if (!version.isDirectory()) continue;
            const skillsPath = path.join(pluginPath, version.name, 'skills');
            if (this.fileSystem.existsSync(skillsPath)) {
              dirs.push(skillsPath);
            }
          }
        } catch {
          const skillsPath = path.join(pluginPath, 'skills');
          if (this.fileSystem.existsSync(skillsPath)) {
            dirs.push(skillsPath);
          }
        }
      }
    } catch {
      this.logger.debug('Plugin cache dir does not exist');
    }

    this.logger.debug({ totalDirs: dirs.length }, 'Total skill directories discovered');
    return dirs;
  }

  ensureDirectoryExists(dir: string): boolean {
    if (this.fileSystem.existsSync(dir)) {
      if (this.isDirectory(dir)) return true;

      this.logger.error({ dir }, 'Skill directory path exists but is not a directory');
      return false;
    }

    try {
      this.fileSystem.mkdirSync(dir, { recursive: true });
      this.logger.info({ dir }, 'Created skill directory');
      return true;
    } catch (error) {
      if (this.isExistingDirectoryRace(dir, error)) return true;

      this.logger.error({ dir, error: error instanceof Error ? error.message : String(error) }, 'Failed to create skill directory');
      return false;
    }
  }

  private isExistingDirectoryRace(dir: string, error: unknown): boolean {
    if (!this.hasErrorCode(error, 'EEXIST')) return false;
    return this.isDirectory(dir);
  }

  private isDirectory(dir: string): boolean {
    try {
      return this.fileSystem.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  }

  private hasErrorCode(error: unknown, code: string): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
  }

  async isValidSkillFile(filePath: string): Promise<boolean> {
    try {
      if (SkillFilePathPolicy.isSystemFilePath(filePath)) return false;
      const stat = await this.fileSystem.promises.stat(filePath);
      if (!stat.isFile()) return false;

      const ext = path.extname(filePath);
      const valid = ['.md', '.txt', '.json'].includes(ext);
      this.logger.trace({ filePath, valid }, 'Validated skill file');
      return valid;
    } catch {
      return false;
    }
  }
}
