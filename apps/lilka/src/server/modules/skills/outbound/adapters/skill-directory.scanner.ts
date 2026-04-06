import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';

@Injectable()
export class SkillDirectoryScanner {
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

    // Discover plugin cache skill directories (e.g. ~/.claude/plugins/cache/*/skills/)
    const pluginCacheDir = path.join(homeDir, '.claude', 'plugins', 'cache');
    try {
      const pluginDirs = fs.readdirSync(pluginCacheDir, { withFileTypes: true });
      for (const pluginDir of pluginDirs) {
        if (!pluginDir.isDirectory()) continue;
        const pluginPath = path.join(pluginCacheDir, pluginDir.name);
        // Handle versioned plugins (e.g. superpowers/5.0.6/skills/)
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
          // Not a versioned plugin, check direct skills/ folder
          const skillsPath = path.join(pluginPath, 'skills');
          if (fs.existsSync(skillsPath)) {
            dirs.push(skillsPath);
          }
        }
      }
    } catch {
      // Plugin cache dir doesn't exist, skip
    }

    return dirs;
  }

  ensureDirectoryExists(dir: string): boolean {
    if (fs.existsSync(dir)) return true;

    try {
      fs.mkdirSync(dir, { recursive: true });
      return true;
    } catch {
      return false;
    }
  }

  async isValidSkillFile(filePath: string): Promise<boolean> {
    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) return false;

      const ext = path.extname(filePath);
      return ['.md', '.txt', '.json'].includes(ext);
    } catch {
      return false;
    }
  }
}
