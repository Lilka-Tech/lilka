import { basename } from 'node:path';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillCatalogSourceContract } from '../contracts/skill-catalog-source.contract';
import type {
  ExecuteSkillCatalogScriptInput,
  InstallCatalogSkillOutput,
  ReadSkillCatalogInput,
  ReadSkillCatalogOutput,
  SearchSkillCatalogInput,
  SkillCatalogResult,
  SkillCatalogSource,
} from '../types/skill-catalog.types';
import { ExecuteSkillScriptUseCase } from '../use-cases/execute-skill-script.use-case';
import { QuerySkillByIdUseCase } from '../use-cases/query-skill-by-id.use-case';
import { SkillCatalogRefService } from './skill-catalog-ref.service';
import { SkillFilePathPolicy } from './skill-file-path.policy';
import { SkillScriptService } from './skill-script.service';

export const SKILL_CATALOG_SOURCE = Symbol('SKILL_CATALOG_SOURCE');

type ReadableSkill = {
  name: string;
  files?: Array<{ path: string; content: string }>;
};

@Injectable()
export class SkillCatalogService {
  constructor(
    @InjectPinoLogger(SkillCatalogService.name)
    private readonly logger: PinoLogger,
    @Inject(SKILL_CATALOG_SOURCE)
    private readonly sources: SkillCatalogSourceContract[],
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly executeSkillScriptUseCase: ExecuteSkillScriptUseCase,
  ) {}

  async search(input: SearchSkillCatalogInput): Promise<SkillCatalogResult[]> {
    this.logger.debug(`input=${JSON.stringify({ query: input.query, sources: input.sources, limit: input.limit })}`);
    const selectedSources = new Set<SkillCatalogSource>(input.sources ?? this.sources.map((source) => source.source));
    const results = await Promise.all(
      this.sources
        .filter((source) => selectedSources.has(source.source))
        .map((source) => source.search({ query: input.query, limit: input.limit, includeFiles: input.include_files })),
    );
    const deduped = this.dedupe(results.flat()).slice(0, input.limit);
    this.logger.debug(`completed count=${deduped.length}`);
    return deduped;
  }

  async install(input: { ref: string }): Promise<InstallCatalogSkillOutput> {
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref })}`);
    const skillId = await this.ensureInstalled(input.ref);
    this.logger.debug(`completed skillId=${skillId ?? '<none>'}`);
    return { success: Boolean(skillId), skillId };
  }

  async read(input: ReadSkillCatalogInput): Promise<ReadSkillCatalogOutput> {
    const path = input.path?.trim() || 'SKILL.md';
    this.assertReadablePath(path);
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref, path })}`);
    const skillId = await this.ensureInstalled(input.ref);
    if (!skillId) throw new NotFoundException(`Skill not found for ref "${input.ref}"`);
    const [foundSkill, queryError] = await this.querySkillByIdUseCase.execute(skillId);
    if (queryError) throw queryError;
    const skill = foundSkill as ReadableSkill | null;
    if (!skill) throw new Error(`Skill not found for ref "${input.ref}"`);
    const file = skill.files?.find((item) => item.path === path);
    if (!file) throw new Error(`Skill file "${path}" not found. Pass a valid path returned by search_skills when reading files other than SKILL.md.`);
    const scripts = this.parseScripts(skill.files ?? []);
    this.logger.debug(`completed`);
    return {
      name: skill.name,
      path: file.path,
      content: file.content,
      scripts,
    };
  }

  async executeScript(input: ExecuteSkillCatalogScriptInput): Promise<{ output: string; stdout: string; stderr: string }> {
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref, scriptName: input.scriptName })}`);
    const skillId = await this.ensureInstalled(input.ref);
    if (!skillId) throw new NotFoundException(`Skill not found for ref "${input.ref}"`);
    const result = await this.executeSkillScriptUseCase.execute(skillId, input.scriptName, input.args);
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
    this.logger.debug(`completed`);
    return { output, stdout: result.stdout, stderr: result.stderr };
  }

  private async ensureInstalled(ref: string): Promise<string | null> {
    let resolvedRef = ref;
    if (!resolvedRef.includes(':')) {
      const [skill, error] = await this.querySkillByIdUseCase.execute(resolvedRef);
      if (error) throw error;
      if (skill) return skill.id;
      resolvedRef = SkillCatalogRefService.build('installed', resolvedRef);
    }
    const parsed = SkillCatalogRefService.parse(resolvedRef);
    const source = this.sources.find((item) => item.source === parsed.source);
    if (!source) throw new Error(`Unsupported skill source: ${parsed.source}`);
    const result = await source.install(resolvedRef);
    return result.skillId;
  }

  private dedupe(results: SkillCatalogResult[]): SkillCatalogResult[] {
    const seen = new Set<string>();
    return results.filter((result) => {
      const key = result.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private assertReadablePath(path: string): void {
    if (path.includes('..') || path.startsWith('/') || /^[a-z]+:\/\//i.test(path)) {
      throw new Error('Skill file path must be relative and stay inside the skill directory');
    }
    SkillFilePathPolicy.assertSkillFilePath(path);
  }

  private parseScripts(files: Array<{ path: string; content: string }>) {
    const manifest = files.find((file) => basename(file.path) === 'manifest.json');
    return manifest ? SkillScriptService.parseManifestScripts(manifest.content) : [];
  }
}
