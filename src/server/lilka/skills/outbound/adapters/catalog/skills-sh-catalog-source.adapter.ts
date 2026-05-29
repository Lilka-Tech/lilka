import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import { RemoteSkillImportService } from '../../../domain/services/remote-skill-import.service';
import { SkillCatalogRefService } from '../../../domain/services/skill-catalog-ref.service';
import { SkillCliService } from '../../../domain/services/skill-cli.service';
import type { SkillCatalogResult } from '../../../domain/types/skill-catalog.types';

@Injectable()
export class SkillsShCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'skills-sh' as const;

  constructor(
    @InjectPinoLogger(SkillsShCatalogSourceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly skillCliService: SkillCliService,
    private readonly remoteSkillImportService: RemoteSkillImportService,
  ) {}

  async search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]> {
    if (options.query.trim().length < 2) return [];
    try {
      const results = await this.skillCliService.find(options.query);
      return results.slice(0, options.limit).map((skill) => ({
        ref: SkillCatalogRefService.build(this.source, skill.repo),
        name: skill.name,
        description: skill.description || `Skill from ${skill.repo}`,
        source: this.source,
        installed: false,
        url: this.extractUrl(skill.description),
      }));
    } catch (error) {
      this.logger.warn(`skills.sh catalog search failed: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  async install(ref: string): Promise<{ skillId: string | null }> {
    const parsed = SkillCatalogRefService.parse(ref);
    const { repo, skillName } = this.parseRepoRef(parsed.id);
    const result = await this.remoteSkillImportService.importFromGitHub({
      repo,
      skillName,
      displayName: skillName,
      description: `Imported from skills.sh (${parsed.id})`,
    });
    return { skillId: result.skillId };
  }

  private parseRepoRef(ref: string): { repo: string; skillName?: string } {
    const [repo, skillName] = ref.split('@');
    return { repo, skillName };
  }

  private extractUrl(description: string | undefined): string | undefined {
    return description?.match(/https?:\/\/\S+/)?.[0];
  }
}
