import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillSourceContract, type SkillSourceResult } from '../../domain/contracts/skill-source.contract';

@Injectable()
export class SkillRegistrySourceAdapter extends SkillSourceContract {
  readonly source = 'skillregistry';

  constructor(
    @InjectPinoLogger(SkillRegistrySourceAdapter.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async search(query: string, limit: number): Promise<SkillSourceResult[]> {
    if (query.trim().length < 2) return [];
    try {
      const response = await fetch(`https://skillregistry.io/api/skills?search=${encodeURIComponent(query)}`);
      if (!response.ok) return [];
      const data = (await response.json()) as Array<{ id?: string; name?: string; description?: string }>;
      return data
        .filter((s) => s.id && s.name)
        .slice(0, limit)
        .map((s) => ({
          ref: `skillregistry:${s.id}`,
          name: s.name!,
          description: s.description || `SkillRegistry skill ${s.name}`,
        }));
    } catch (err) {
      this.logger.warn(`SkillRegistry search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async fetchContent(_ref: string): Promise<SkillSourceResult | null> {
    return null;
  }
}
