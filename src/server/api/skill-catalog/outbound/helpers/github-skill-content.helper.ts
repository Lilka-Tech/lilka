import { Injectable } from '@nestjs/common';
import { ExternalCatalogHttpAdapter } from '@/server/api/catalog-publishing/outbound/adapters/external-catalog-http.adapter';

type GitHubContentResponse = {
  content?: string;
  encoding?: string;
};

@Injectable()
export class GithubSkillContentHelper {
  constructor(private readonly httpClient: ExternalCatalogHttpAdapter) {}

  async fetchSkillMarkdownFromRepoId(repoId: string): Promise<string | null> {
    const segments = repoId.split('/').filter(Boolean);
    if (segments.length < 2) return null;

    const owner = segments[0];
    const repo = segments[1];
    const skillSegments = segments.slice(2);
    return this.fetchSkillMarkdownFromRepo(owner, repo, skillSegments);
  }

  async fetchSkillMarkdownFromRepo(owner: string, repo: string, skillSegments: string[] = []): Promise<string | null> {
    const candidates = [
      skillSegments.length > 0 ? `${skillSegments.join('/')}/SKILL.md` : 'SKILL.md',
      skillSegments.length > 0 ? `skills/${skillSegments.join('/')}/SKILL.md` : null,
      'SKILL.md',
    ].filter((value): value is string => Boolean(value));

    for (const branch of ['main', 'master']) {
      for (const candidate of candidates) {
        const content = await this.fetchGithubTextFile(owner, repo, branch, candidate);
        if (content) return content;
      }
    }

    return null;
  }

  async fetchGithubTextFile(owner: string, repo: string, branch: string, path: string): Promise<string | null> {
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`;
    const rawContent = await this.httpClient.getText(rawUrl);
    if (rawContent) return rawContent;

    try {
      const data = await this.httpClient.getJson<GitHubContentResponse>(
        `https://api.github.com/repos/${owner}/${repo}/contents/${path}`,
        { ref: branch },
      );
      if (!data?.content || data.encoding !== 'base64') return null;
      return Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
    } catch {
      return null;
    }
  }
}
