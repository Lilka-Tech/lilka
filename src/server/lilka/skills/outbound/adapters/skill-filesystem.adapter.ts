import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillFilesystemContract } from '../../domain/contracts/skill-filesystem.contract';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';

@Injectable()
export class SkillFilesystemAdapter implements SkillFilesystemContract {
  private readonly skillsDir = path.join(os.homedir(), '.agents', 'skills');

  constructor(
    @InjectPinoLogger(SkillFilesystemAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async syncSkillToFilesystem(skillName: string, files: { path: string; content: string }[]): Promise<void> {
    this.logger.debug(`input=skillName="${skillName}", files.length=${files.length}`);
    const baseDir = await this.getResolvedSkillsDir();
    const skillDir = path.join(baseDir, skillName);
    await fs.promises.rm(skillDir, { recursive: true, force: true });

    for (const file of files) {
      if (SkillFilePathPolicy.isSystemFilePath(file.path)) continue;
      const filePath = this.validateRelativePath(skillDir, file.path);
      const dir = path.dirname(filePath);
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(filePath, file.content, 'utf-8');
    }

    this.logger.debug(`completed`);
  }

  async removeSkillDirectory(skillName: string): Promise<void> {
    this.logger.debug(`input=skillName="${skillName}"`);
    const baseDir = await this.getResolvedSkillsDir();
    const skillDir = path.join(baseDir, skillName);
    try {
      await fs.promises.rm(skillDir, { recursive: true, force: true });
    } catch {}
    this.logger.debug(`completed`);
  }

  private async getResolvedSkillsDir(): Promise<string> {
    try {
      const stats = await fs.promises.lstat(this.skillsDir);
      if (stats.isSymbolicLink()) {
        const target = await fs.promises.readlink(this.skillsDir);
        const absoluteTarget = path.resolve(path.dirname(this.skillsDir), target);
        await fs.promises.mkdir(absoluteTarget, { recursive: true });
        return absoluteTarget;
      }
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        await fs.promises.mkdir(this.skillsDir, { recursive: true });
      } else {
        throw err;
      }
    }
    return this.skillsDir;
  }

  async readSkillDirectory(dirPath: string): Promise<{ path: string; content: string }[]> {
    this.logger.debug(`input=dirPath="${dirPath}"`);
    const files: { path: string; content: string }[] = [];
    await this.walkDirectory(dirPath, dirPath, files);
    this.logger.debug(`completed`);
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
        const relativePath = path.relative(basePath, fullPath);
        if (SkillFilePathPolicy.isSystemFilePath(relativePath)) continue;
        await this.walkDirectory(basePath, fullPath, files);
      } else {
        const relativePath = path.relative(basePath, fullPath);
        if (SkillFilePathPolicy.isSystemFilePath(relativePath)) continue;
        const content = await fs.promises.readFile(fullPath, 'utf-8');
        files.push({ path: relativePath, content });
      }
    }
  }
}
