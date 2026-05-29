import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillSourceContract, type SkillSourceResult } from '../../domain/contracts/skill-source.contract';

@Injectable()
export class SkillsShSourceAdapter extends SkillSourceContract {
  readonly source = 'skills-sh';

  constructor(
    @InjectPinoLogger(SkillsShSourceAdapter.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async search(query: string, limit: number): Promise<SkillSourceResult[]> {
    if (query.trim().length < 2) return [];
    try {
      const response = await fetch(`https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=${limit}`);
      if (!response.ok) return [];
      const data = (await response.json()) as Array<{ name: string; repo: string; description?: string }>;
      return data.slice(0, limit).map((s) => ({
        ref: `skills-sh:${s.repo}`,
        name: s.name,
        description: s.description || `Skill from ${s.repo}`,
      }));
    } catch (err) {
      this.logger.warn(`skills.sh search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async fetchContent(ref: string): Promise<SkillSourceResult | null> {
    const id = ref.replace('skills-sh:', '');
    try {
      const response = await fetch(`https://skills.sh/api/skill/${encodeURIComponent(id)}`);
      if (!response.ok) return null;
      const data = (await response.json()) as { name: string; description?: string; content?: string };
      return {
        ref,
        name: data.name,
        description: data.description || id,
        files: data.content ? [{ path: 'SKILL.md', content: data.content }] : null,
      };
    } catch {
      return null;
    }
  }
}
