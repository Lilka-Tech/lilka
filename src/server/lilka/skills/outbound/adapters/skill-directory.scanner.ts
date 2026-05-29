import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';

@Injectable()
export class SkillDirectoryScanner {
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
      const pluginDirs = fs.readdirSync(pluginCacheDir, { withFileTypes: true });
      for (const pluginDir of pluginDirs) {
        if (!pluginDir.isDirectory()) continue;
        const pluginPath = path.join(pluginCacheDir, pluginDir.name);
        try {
          const versions = fs.readdirSync(pluginPath, { withFileTypes: true });
          for (const version of versions) {
            if (!version.isDirectory()) continue;
            const skillsPath = path.join(pluginPath, version.name, 'skills');
            if (fs.existsSync(skillsPath)) {
              dirs.push(skillsPath);
            }
          }
        } catch {
          const skillsPath = path.join(pluginPath, 'skills');
          if (fs.existsSync(skillsPath)) {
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
    if (fs.existsSync(dir)) return true;

    try {
      fs.mkdirSync(dir, { recursive: true });
      this.logger.info({ dir }, 'Created skill directory');
      return true;
    } catch (error) {
      this.logger.error({ dir, error: error instanceof Error ? error.message : String(error) }, 'Failed to create skill directory');
      return false;
    }
  }

  async isValidSkillFile(filePath: string): Promise<boolean> {
    try {
      if (SkillFilePathPolicy.isSystemFilePath(filePath)) return false;
      const stat = await fs.promises.stat(filePath);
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
