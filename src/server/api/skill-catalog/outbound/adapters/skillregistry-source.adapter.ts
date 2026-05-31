import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExternalCatalogHttpAdapter } from '@/server/api/catalog-publishing/outbound/adapters/external-catalog-http.adapter';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { SkillSourceContract, type SkillSourceResult } from '../../domain/contracts/skill-source.contract';
import { inferNameAndDescriptionFromSkillMd, looksLikeSkillMarkdown } from '../helpers/skill-markdown.helper';

type SkillRegistryItem = { id?: string; name?: string; description?: string };

@Injectable()
export class SkillRegistrySourceAdapter extends SkillSourceContract {
  readonly source = 'skillregistry';

  constructor(
    @InjectPinoLogger(SkillRegistrySourceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly httpClient: ExternalCatalogHttpAdapter,
    private readonly env: EnvAdapter,
  ) {
    super();
  }

  async search(query: string, limit: number): Promise<SkillSourceResult[]> {
    if (query.trim().length < 2) return [];
    try {
      const data = await this.httpClient.getJson<unknown>(`${this.env.skillRegistryBaseUrl}/skills`, { search: query });
      if (!Array.isArray(data)) return [];
      return data
        .filter(isSkillRegistryItem)
        .slice(0, limit)
        .map((s) => ({
          ref: `skillregistry:${s.id}`,
          name: s.name ?? s.id ?? 'unknown',
          description: s.description || `SkillRegistry skill ${s.name}`,
        }));
    } catch (err) {
      this.logger.warn(`SkillRegistry search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async fetchContent(ref: string): Promise<SkillSourceResult | null> {
    const id = ref.replace('skillregistry:', '').trim();
    if (!id) return null;

    try {
      const url = `${this.env.skillRegistrySiteUrl}/skills/${encodeURIComponent(id)}.md`;
      const content = await this.httpClient.getText(url);
      if (!content || !looksLikeSkillMarkdown(content)) {
        this.logger.warn(`SkillRegistry fetchContent returned no valid markdown for ref=${ref}`);
        return null;
      }

      const { name, description } = inferNameAndDescriptionFromSkillMd(content, id);
      return {
        ref,
        name,
        description,
        files: [{ path: 'SKILL.md', content }],
      };
    } catch (err) {
      this.logger.warn(`SkillRegistry fetchContent failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
}

function isSkillRegistryItem(value: unknown): value is Required<Pick<SkillRegistryItem, 'id' | 'name'>> & SkillRegistryItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as SkillRegistryItem;
  return typeof item.id === 'string' && typeof item.name === 'string' && (item.description === undefined || typeof item.description === 'string');
}
