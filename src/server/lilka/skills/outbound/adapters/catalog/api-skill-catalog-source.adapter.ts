import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import { RemoteSkillImportService } from '../../../domain/services/remote-skill-import.service';
import type { SkillCatalogResult } from '../../../domain/types/skill-catalog.types';

type ApiSkillEntry = {
  id: string;
  ref: string;
  name: string;
  description: string;
  source: string;
  files: Array<{ path: string; content: string }> | null;
  scripts: Array<{ name: string; description?: string; args?: Record<string, string> }> | null;
  downloadCount: number;
};

@Injectable()
export class ApiSkillCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'lilka-marketplace' as const;

  constructor(
    @InjectPinoLogger(ApiSkillCatalogSourceAdapter.name)
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly env: EnvAdapter,
    private readonly remoteSkillImportService: RemoteSkillImportService,
  ) {}

  async search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]> {
    try {
      const url = `${this.env.marketplaceUrl}/trpc/skillCatalogRouter.searchSkills`;
      const input = JSON.stringify({ query: options.query, limit: options.limit });
      const [response, error] = await this.httpPort.get<{ result: { data: ApiSkillEntry[] } }>({
        url: `${url}?input=${encodeURIComponent(input)}`,
      });
      if (error || !response?.body?.result?.data) return [];
      return response.body.result.data.map((entry) => ({
        ref: entry.ref,
        name: entry.name,
        description: entry.description,
        source: this.source,
        installed: false,
        files: options.includeFiles ? entry.files?.map((f) => ({ path: f.path, content: f.content })) : undefined,
        usageCount: entry.downloadCount,
      })) satisfies SkillCatalogResult[];
    } catch (err) {
      this.logger.warn(`API skill catalog search failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  async install(ref: string): Promise<{ skillId: string | null }> {
    try {
      const url = `${this.env.marketplaceUrl}/trpc/skillCatalogRouter.downloadSkill`;
      const input = JSON.stringify({ ref });
      const [response, error] = await this.httpPort.get<{ result: { data: ApiSkillEntry } }>({
        url: `${url}?input=${encodeURIComponent(input)}`,
      });
      if (error || !response?.body?.result?.data) return { skillId: null };
      const entry = response.body.result.data;
      if (!entry.files?.length) return { skillId: null };
      const result = await this.remoteSkillImportService.importFiles({
        name: entry.name,
        description: entry.description,
        files: entry.files,
      });
      return { skillId: result.skillId };
    } catch (err) {
      this.logger.warn(`API skill install failed: ${err instanceof Error ? err.message : String(err)}`);
      return { skillId: null };
    }
  }
}
