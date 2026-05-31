import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExternalCatalogHttpAdapter } from '@/server/api/catalog-publishing/outbound/adapters/external-catalog-http.adapter';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { SkillSourceContract, type SkillSourceResult } from '../../domain/contracts/skill-source.contract';
import { GithubSkillContentHelper } from '../helpers/github-skill-content.helper';
import { inferNameAndDescriptionFromSkillMd } from '../helpers/skill-markdown.helper';

type SkillsShSearchResponse = {
  skills?: SkillsShSearchItem[];
};

type SkillsShSearchItem = {
  id?: string;
  skillId?: string;
  name?: string;
  description?: string;
  source?: string;
  installs?: number;
};

@Injectable()
export class SkillsShSourceAdapter extends SkillSourceContract {
  readonly source = 'skills-sh';

  constructor(
    @InjectPinoLogger(SkillsShSourceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly httpClient: ExternalCatalogHttpAdapter,
    private readonly env: EnvAdapter,
    private readonly githubSkillContent: GithubSkillContentHelper,
  ) {
    super();
  }

  async search(query: string, limit: number): Promise<SkillSourceResult[]> {
    if (query.trim().length < 2) return [];
    try {
      const data = await this.httpClient.getJson<SkillsShSearchResponse | SkillsShSearchItem[]>(`${this.env.skillsShBaseUrl}/search`, {
        q: query,
        limit,
      });
      const items = this.normalizeSearchItems(data);
      return items.slice(0, limit).map((item) => this.toSearchResult(item));
    } catch (err) {
      this.logger.warn(`skills.sh search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async fetchContent(ref: string): Promise<SkillSourceResult | null> {
    const id = ref.replace('skills-sh:', '');
    const content = await this.githubSkillContent.fetchSkillMarkdownFromRepoId(id);
    if (!content) return null;

    const { name, description } = inferNameAndDescriptionFromSkillMd(content, id);
    return {
      ref,
      name,
      description,
      files: [{ path: 'SKILL.md', content }],
    };
  }

  private normalizeSearchItems(data: SkillsShSearchResponse | SkillsShSearchItem[] | null): SkillsShSearchItem[] {
    if (!data) return [];
    if (Array.isArray(data)) {
      return data.filter((item) => typeof item?.id === 'string');
    }
    if (!Array.isArray(data.skills)) return [];
    return data.skills.filter((item) => typeof item?.id === 'string');
  }

  private toSearchResult(item: SkillsShSearchItem): SkillSourceResult {
    const id = typeof item.id === 'string' ? item.id : `${item.source}/${item.skillId}`;
    const name = typeof item.name === 'string' ? item.name : id.split('/').pop() ?? id;
    const description =
      typeof item.description === 'string'
        ? item.description
        : typeof item.source === 'string'
          ? `Skill from ${item.source}`
          : `Skill from ${id}`;

    return {
      ref: `skills-sh:${id}`,
      name,
      description,
    };
  }
}
