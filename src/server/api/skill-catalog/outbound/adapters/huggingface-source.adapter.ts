import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExternalCatalogHttpAdapter } from '@/server/api/catalog-publishing/outbound/adapters/external-catalog-http.adapter';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { SkillSourceContract, type SkillSourceResult } from '../../domain/contracts/skill-source.contract';
import { GithubSkillContentHelper } from '../helpers/github-skill-content.helper';
import { inferNameAndDescriptionFromSkillMd, looksLikeSkillMarkdown } from '../helpers/skill-markdown.helper';

type HuggingFaceModel = { modelId?: string; id?: string; description?: string };

type HuggingFaceTreeEntry = {
  type?: string;
  path?: string;
};

const HUGGINGFACE_OFFICIAL_SKILLS_REPO = { owner: 'huggingface', repo: 'skills' };
const HUB_BRANCHES = ['main', 'master'] as const;

@Injectable()
export class HuggingFaceSourceAdapter extends SkillSourceContract {
  readonly source = 'huggingface';

  constructor(
    @InjectPinoLogger(HuggingFaceSourceAdapter.name)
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
      const data = await this.httpClient.getJson<unknown>(`${this.env.huggingFaceCatalogBaseUrl}/models`, { search: query, limit, filter: 'skill' });
      if (!Array.isArray(data)) return [];
      return data
        .filter(isHuggingFaceModel)
        .slice(0, limit)
        .map((m) => ({
          ref: `huggingface:${m.modelId || m.id}`,
          name: (m.modelId || m.id || '').split('/').pop() || query,
          description: m.description || `HuggingFace skill ${m.modelId || m.id}`,
        }));
    } catch (err) {
      this.logger.warn(`HuggingFace search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async fetchContent(ref: string): Promise<SkillSourceResult | null> {
    const modelId = ref.replace('huggingface:', '').trim();
    if (!modelId) return null;

    try {
      const content = await this.fetchSkillMarkdown(modelId);
      if (!content || !looksLikeSkillMarkdown(content)) {
        this.logger.warn(`HuggingFace fetchContent returned no valid markdown for ref=${ref}`);
        return null;
      }

      const { name, description } = inferNameAndDescriptionFromSkillMd(content, modelId);
      return {
        ref,
        name,
        description,
        files: [{ path: 'SKILL.md', content }],
      };
    } catch (err) {
      this.logger.warn(`HuggingFace fetchContent failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  private async fetchSkillMarkdown(modelId: string): Promise<string | null> {
    const slug = modelId.split('/').pop() ?? modelId;
    const resolveCandidates = [
      'SKILL.md',
      `skills/${slug}/SKILL.md`,
      `${slug}/SKILL.md`,
    ];

    for (const branch of HUB_BRANCHES) {
      for (const candidate of resolveCandidates) {
        const content = await this.fetchHubResolveFile(modelId, branch, candidate);
        if (content) return content;
      }
    }

    const treePath = await this.findSkillMdPathInHubTree(modelId);
    if (treePath) {
      for (const branch of HUB_BRANCHES) {
        const content = await this.fetchHubResolveFile(modelId, branch, treePath);
        if (content) return content;
      }
    }

    return this.githubSkillContent.fetchSkillMarkdownFromRepo(
      HUGGINGFACE_OFFICIAL_SKILLS_REPO.owner,
      HUGGINGFACE_OFFICIAL_SKILLS_REPO.repo,
      [slug],
    );
  }

  private async fetchHubResolveFile(modelId: string, branch: string, path: string): Promise<string | null> {
    const url = `${this.env.huggingFaceHubBaseUrl}/${modelId}/resolve/${branch}/${path}`;
    return this.httpClient.getText(url);
  }

  private async findSkillMdPathInHubTree(modelId: string): Promise<string | null> {
    for (const branch of HUB_BRANCHES) {
      const tree = await this.httpClient.getJson<HuggingFaceTreeEntry[]>(
        `${this.env.huggingFaceCatalogBaseUrl}/models/${encodeURIComponent(modelId)}/tree/${branch}`,
      );
      if (!Array.isArray(tree)) continue;

      const directMatch = tree.find((entry) => entry.type === 'file' && entry.path === 'SKILL.md');
      if (directMatch?.path) return directMatch.path;

      const nestedMatch = tree.find((entry) => entry.type === 'file' && entry.path?.endsWith('/SKILL.md'));
      if (nestedMatch?.path) return nestedMatch.path;
    }

    return null;
  }
}

function isHuggingFaceModel(value: unknown): value is HuggingFaceModel {
  if (!value || typeof value !== 'object') return false;
  const item = value as HuggingFaceModel;
  return (typeof item.modelId === 'string' || typeof item.id === 'string') && (item.description === undefined || typeof item.description === 'string');
}
