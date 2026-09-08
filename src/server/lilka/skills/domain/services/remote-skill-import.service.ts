import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecHelper } from '../../../../shared/helpers/exec.helper';
import { ManifestScriptSchema } from '../types/skill.types';
import { CreateSkillUseCase } from '../use-cases/create-skill.use-case';
import { DeleteSkillUseCase } from '../use-cases/delete-skill.use-case';
import { QuerySkillByNameUseCase } from '../use-cases/query-skill-by-name.use-case';
import { UpdateSkillUseCase } from '../use-cases/update-skill.use-case';
import { SkillFilePathPolicy } from './skill-file-path.policy';
import { SkillFileSyncService } from './skill-file-sync.service';

const TEXT_EXTENSIONS = new Set([
  '.cjs',
  '.css',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.md',
  '.mjs',
  '.py',
  '.sh',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.yaml',
  '.yml',
]);

export type RemoteSkillImportInput = {
  repo: string;
  /** Immutable Git commit selected by a signed/cataloged marketplace entry. */
  commit?: string;
  /** Repository-relative directory containing SKILL.md. */
  directory?: string;
  skillName?: string;
  displayName?: string;
  description?: string;
};

@Injectable()
export class RemoteSkillImportService {
  constructor(
    @InjectPinoLogger(RemoteSkillImportService.name)
    private readonly logger: PinoLogger,
    private readonly querySkillByNameUseCase: QuerySkillByNameUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly deleteSkillUseCase: DeleteSkillUseCase,
  ) {}

  async importFromGitHub(input: RemoteSkillImportInput): Promise<{ skillId: string }> {
    this.logger.debug(`input=${JSON.stringify({ repo: input.repo, skillName: input.skillName })}`);
    const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-'));
    try {
      const repoUrl = RemoteSkillImportService.toGitHubUrl(input.repo);
      await ExecHelper.execFile('git', ['clone', '--depth=1', repoUrl, workspace], { timeout: 60_000 });
      if (input.commit) {
        if (!/^[a-f0-9]{40}$/i.test(input.commit)) throw new Error('Remote skill commit must be a full Git SHA');
        await ExecHelper.execFile('git', ['fetch', '--depth=1', 'origin', input.commit], { cwd: workspace, timeout: 60_000 });
        await ExecHelper.execFile('git', ['checkout', '--detach', input.commit], { cwd: workspace, timeout: 60_000 });
      }
      const requestedDirectory = input.directory ? path.resolve(workspace, input.directory) : null;
      if (requestedDirectory && !requestedDirectory.startsWith(`${workspace}${path.sep}`)) throw new Error('Remote skill directory escapes repository');
      const skillDir = requestedDirectory ?? (await this.resolveSkillDirectory(workspace, input.skillName));
      if (requestedDirectory && !(await fs.promises.stat(path.join(requestedDirectory, 'SKILL.md')).catch(() => null))?.isFile())
        throw new Error(`No SKILL.md found at catalog path "${input.directory}"`);
      const files = await this.readSkillFiles(skillDir);
      this.validateImportedFiles(files);
      const skillMd = files.find((file) => file.path === 'SKILL.md');
      const name = input.displayName || input.skillName || path.basename(skillDir);
      const description = input.description || this.extractDescription(skillMd?.content, name);

      const existing = await this.querySkillByNameUseCase.execute(name);
      const [createdResult, createError] = existing
        ? [existing, null]
        : await this.createSkillUseCase.execute({
            name,
            installationOrigin: 'downloaded',
            description,
            promptTemplate: skillMd?.content,
          });
      const skill = existing ?? createdResult;
      if (createError || !skill) throw createError ?? new Error(`Failed to import skill "${name}"`);

      await this.syncImportedFiles(skill.id, files, !existing);
      if (existing && (existing.description !== description || existing.installationOrigin !== 'downloaded')) {
        await this.updateSkillUseCase.execute({ id: existing.id, description, installationOrigin: 'downloaded' });
      }
      this.logger.debug(`completed skillId=${skill.id}`);
      return { skillId: skill.id };
    } finally {
      await fs.promises.rm(workspace, { recursive: true, force: true });
    }
  }

  async importFiles(input: { name: string; description: string; files: Array<{ path: string; content: string }> }): Promise<{ skillId: string }> {
    this.logger.debug(`input=${JSON.stringify({ name: input.name, files: input.files.length })}`);
    this.validateImportedFiles(input.files);
    const skillMd = input.files.find((file) => file.path === 'SKILL.md');
    const existing = await this.querySkillByNameUseCase.execute(input.name);
    const [createdResult, createError] = existing
      ? [existing, null]
      : await this.createSkillUseCase.execute({
          installationOrigin: 'downloaded',
          name: input.name,
          description: input.description,
          promptTemplate: skillMd?.content,
        });
    const skill = existing ?? createdResult;
    if (createError || !skill) throw createError ?? new Error(`Failed to import skill "${input.name}"`);
    await this.syncImportedFiles(skill.id, input.files, !existing);
    if (existing && (existing.description !== input.description || existing.installationOrigin !== 'downloaded')) {
      await this.updateSkillUseCase.execute({ id: existing.id, description: input.description, installationOrigin: 'downloaded' });
    }
    this.logger.debug(`completed skillId=${skill.id}`);
    return { skillId: skill.id };
  }

  private static toGitHubUrl(repo: string): string {
    if (/^https:\/\/github\.com\//.test(repo)) return `${repo.replace(/\.git$/, '')}.git`;
    const normalized = repo.replace(/^gh:/, '').replace(/@[^/]+$/, '');
    return `https://github.com/${normalized}.git`;
  }

  private async resolveSkillDirectory(repoDir: string, skillName?: string): Promise<string> {
    const skillDirs = await this.findSkillDirectories(repoDir);
    if (skillDirs.length === 0) throw new Error('No SKILL.md found in remote skill repository');
    if (!skillName) return skillDirs[0];

    const normalizedSkillName = this.normalizeName(skillName);
    const byFolder = skillDirs.find((dir) => this.normalizeName(path.basename(dir)) === normalizedSkillName);
    if (byFolder) return byFolder;

    for (const dir of skillDirs) {
      const skillMd = await fs.promises.readFile(path.join(dir, 'SKILL.md'), 'utf-8');
      const name = this.extractFrontmatterField(skillMd, 'name');
      if (name && this.normalizeName(name) === normalizedSkillName) return dir;
    }

    return skillDirs.length === 1 ? skillDirs[0] : (skillDirs.find((dir) => dir.includes(skillName)) ?? skillDirs[0]);
  }

  private async findSkillDirectories(baseDir: string): Promise<string[]> {
    const dirs: string[] = [];
    await this.walk(baseDir, async (fullPath, entry) => {
      if (entry.isDirectory() && ['.git', 'node_modules', 'dist', 'build'].includes(entry.name)) return false;
      if (entry.isFile() && entry.name === 'SKILL.md') dirs.push(path.dirname(fullPath));
      return true;
    });
    return dirs.sort((left, right) => left.length - right.length);
  }

  private async readSkillFiles(skillDir: string): Promise<Array<{ path: string; content: string }>> {
    const files: Array<{ path: string; content: string }> = [];
    await this.walk(skillDir, async (fullPath, entry) => {
      const relativePath = path.relative(skillDir, fullPath);
      if (SkillFilePathPolicy.isSystemFilePath(relativePath)) return false;
      if (entry.isDirectory()) return true;
      if (!entry.isFile() || !this.isTextFile(fullPath)) return false;
      files.push({
        path: relativePath.replace(/\\/g, '/'),
        content: await fs.promises.readFile(fullPath, 'utf-8'),
      });
      return true;
    });
    return files.sort((left, right) => left.path.localeCompare(right.path));
  }

  private async syncImportedFiles(skillId: string, files: Array<{ path: string; content: string }>, deleteOnFailure: boolean): Promise<void> {
    try {
      await this.fileSyncService.syncFiles(skillId, files);
    } catch (error) {
      if (deleteOnFailure) {
        await this.deleteSkillUseCase.execute(skillId);
      }
      throw error;
    }
  }

  private validateImportedFiles(files: Array<{ path: string; content: string }>): void {
    for (const file of files) {
      SkillFilePathPolicy.assertSkillFilePath(file.path);
    }
    if (!files.some((file) => file.path === 'SKILL.md')) {
      throw new Error('Imported skill must include SKILL.md');
    }
    const manifest = files.find((file) => file.path === 'manifest.json');
    if (!manifest) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(manifest.content);
    } catch {
      throw new Error('Invalid skill manifest.json');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid skill manifest.json');
    }

    const scripts = (parsed as { scripts?: unknown }).scripts;
    if (scripts == null) return;

    const result = ManifestScriptSchema.array().safeParse(scripts);
    if (!result.success) {
      throw new Error('Invalid skill manifest.json');
    }
    for (const script of result.data) {
      SkillFilePathPolicy.assertSkillFilePath(script.entrypoint);
    }
  }

  private async walk(dir: string, visitor: (fullPath: string, entry: fs.Dirent) => Promise<boolean> | boolean): Promise<void> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const shouldContinue = await visitor(fullPath, entry);
      if (entry.isDirectory() && shouldContinue) await this.walk(fullPath, visitor);
    }
  }

  private isTextFile(filePath: string): boolean {
    return TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase());
  }

  private normalizeName(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  private extractDescription(skillMd: string | undefined, name: string): string {
    const frontmatterDescription = skillMd ? this.extractFrontmatterField(skillMd, 'description') : null;
    if (frontmatterDescription) return frontmatterDescription;
    const firstParagraph = skillMd
      ?.replace(/^---[\s\S]*?---/, '')
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#'));
    return firstParagraph || `Imported remote skill from ${name}`;
  }

  private extractFrontmatterField(markdown: string, field: string): string | null {
    const match = markdown.match(/^---\n([\s\S]*?)\n---/);
    if (!match) return null;
    const line = match[1].split('\n').find((item) => item.toLowerCase().startsWith(`${field.toLowerCase()}:`));
    if (!line) return null;
    return (
      line
        .slice(line.indexOf(':') + 1)
        .trim()
        .replace(/^["']|["']$/g, '') || null
    );
  }
}
