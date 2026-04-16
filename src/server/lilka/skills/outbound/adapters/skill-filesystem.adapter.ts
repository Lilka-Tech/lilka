import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillFilesystemContract } from '../../domain/contracts/skill-filesystem.contract';

@Injectable()
export class SkillFilesystemAdapter extends SkillFilesystemContract {
  private readonly skillsDir = path.join(os.homedir(), '.agents', 'skills');

  constructor(private readonly logger: PinoLogger) {
    super();
  }

  async syncSkillToFilesystem(skillName: string, files: { path: string; content: string }[]): Promise<void> {
    this.logger.info(`input=skillName="${skillName}", files.length=${files.length}`);
    const skillDir = path.join(this.skillsDir, skillName);
    await fs.promises.rm(skillDir, { recursive: true, force: true });

    for (const file of files) {
      const filePath = this.validateRelativePath(skillDir, file.path);
      const dir = path.dirname(filePath);
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(filePath, file.content, 'utf-8');
    }

    this.logger.info(`completed`);
  }

  async removeSkillDirectory(skillName: string): Promise<void> {
    this.logger.info(`input=skillName="${skillName}"`);
    const skillDir = path.join(this.skillsDir, skillName);
    try {
      await fs.promises.rm(skillDir, { recursive: true, force: true });
    } catch {
      // Directory may not exist
    }
    this.logger.info(`completed`);
  }

  async readSkillDirectory(dirPath: string): Promise<{ path: string; content: string }[]> {
    this.logger.info(`input=dirPath="${dirPath}"`);
    const files: { path: string; content: string }[] = [];
    await this.walkDirectory(dirPath, dirPath, files);
    this.logger.info(`completed`);
    return files;
  }

  private validateRelativePath(basePath: string, relativePath: string): string {
    const resolved = path.resolve(basePath, relativePath);
    const rel = path.relative(basePath, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Invalid file path: ${relativePath}`);
    }
    return resolved;
  }

  private async walkDirectory(basePath: string, currentPath: string, files: { path: string; content: string }[]): Promise<void> {
    const entries = await fs.promises.readdir(currentPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        await this.walkDirectory(basePath, fullPath, files);
      } else {
        const relativePath = path.relative(basePath, fullPath);
        const content = await fs.promises.readFile(fullPath, 'utf-8');
        files.push({ path: relativePath, content });
      }
    }
  }
}
