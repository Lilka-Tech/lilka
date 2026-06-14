import { basename } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import { SkillCatalogRefService } from '../../../domain/services/skill-catalog-ref.service';
import { SkillScriptService } from '../../../domain/services/skill-script.service';
import type { SkillCatalogResult } from '../../../domain/types/skill-catalog.types';
import { QuerySkillByIdUseCase } from '../../../domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillsUseCase } from '../../../domain/use-cases/query-skills.use-case';

@Injectable()
export class InstalledSkillCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'installed' as const;

  constructor(
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
  ) {}

  async search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]> {
    const query = options.query.trim().toLowerCase();
    const [skills, error] = await this.querySkillsUseCase.execute();
    if (error || !skills) return [];
    return skills
      .filter((skill) => {
        if (!query) return true;
        const haystack = [skill.name, skill.description, ...(skill.files ?? []).map((file) => file.path)].join(' ').toLowerCase();
        return haystack.includes(query);
      })
      .slice(0, options.limit)
      .map((skill) => ({
        ref: SkillCatalogRefService.build(this.source, skill.id),
        name: skill.name,
        description: skill.description,
        source: this.source,
        installed: true,
        files: options.includeFiles ? skill.files?.map((file) => ({ path: file.path })) : undefined,
        scripts: this.parseScripts(skill.files ?? []),
      }));
  }

  async install(ref: string): Promise<{ skillId: string | null }> {
    const parsed = SkillCatalogRefService.parse(ref);
    const [skill, error] = await this.querySkillByIdUseCase.execute(parsed.id);
    if (!error && skill) return { skillId: skill.id };

    const [skills, queryError] = await this.querySkillsUseCase.execute();
    if (queryError || !skills) return { skillId: null };
    const normalizedId = this.normalize(parsed.id);
    const matchedSkill = skills.find((item) => this.normalize(item.name) === normalizedId);
    return { skillId: matchedSkill?.id ?? null };
  }

  private parseScripts(files: Array<{ path: string; content: string }>) {
    const manifest = files.find((file) => basename(file.path) === 'manifest.json');
    return manifest ? SkillScriptService.parseManifestScripts(manifest.content) : [];
  }

  private normalize(value: string): string {
    return value.trim().toLowerCase();
  }
}
