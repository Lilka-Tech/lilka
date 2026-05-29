import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillSourceContract, type SkillSourceResult } from '../../domain/contracts/skill-source.contract';

@Injectable()
export class HuggingFaceSourceAdapter extends SkillSourceContract {
  readonly source = 'huggingface';

  constructor(
    @InjectPinoLogger(HuggingFaceSourceAdapter.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async search(query: string, limit: number): Promise<SkillSourceResult[]> {
    if (query.trim().length < 2) return [];
    try {
      const response = await fetch(`https://huggingface.co/api/models?search=${encodeURIComponent(query)}&limit=${limit}&filter=skill`);
      if (!response.ok) return [];
      const data = (await response.json()) as Array<{ modelId: string; id?: string; description?: string }>;
      return data.slice(0, limit).map((m) => ({
        ref: `huggingface:${m.modelId || m.id}`,
        name: (m.modelId || m.id || '').split('/').pop() || query,
        description: m.description || `HuggingFace skill ${m.modelId || m.id}`,
      }));
    } catch (err) {
      this.logger.warn(`HuggingFace search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async fetchContent(_ref: string): Promise<SkillSourceResult | null> {
    return null;
  }
}
