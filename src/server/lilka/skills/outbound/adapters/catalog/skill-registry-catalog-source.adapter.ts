import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import type { SkillCatalogResult } from '../../../domain/dtos/skill-catalog.dto';
import { RemoteSkillImportService } from '../../../domain/services/remote-skill-import.service';
import { SkillCatalogRefService } from '../../../domain/services/skill-catalog-ref.service';

const execFileAsync = promisify(execFile);

type SkillRegistryApiSkill = {
  id?: string;
  name?: string;
  description?: string;
};

@Injectable()
export class SkillRegistryCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'skillregistry' as const;

  constructor(
    private readonly logger: PinoLogger,
    private readonly remoteSkillImportService: RemoteSkillImportService,
  ) {}

  async search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]> {
    if (options.query.trim().length < 2) return [];
    try {
      const response = await fetch(`https://skillregistry.io/api/skills?search=${encodeURIComponent(options.query)}`);
      if (!response.ok) return [];
      const data = (await response.json()) as SkillRegistryApiSkill[];
      return data.slice(0, options.limit).flatMap((skill) => {
        if (!skill.id || !skill.name) return [];
        return [
          {
            ref: SkillCatalogRefService.build(this.source, skill.id),
            name: skill.name,
            description: skill.description ?? `SkillRegistry skill ${skill.name}`,
            source: this.source,
            installed: false,
            url: `https://skillregistry.io/`,
          },
        ];
      });
    } catch (error) {
      this.logger.warn(`SkillRegistry catalog search failed: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  async install(ref: string): Promise<{ skillId: string | null }> {
    const parsed = SkillCatalogRefService.parse(ref);
    const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'lilka-skillregistry-'));
    try {
      const skillDir = path.join(workspace, parsed.id);
      const skillPath = path.join(skillDir, 'SKILL.md');
      await fs.promises.mkdir(skillDir, { recursive: true });
      await execFileAsync('bunx', ['skill-registry-cli', 'install', parsed.id, '--path', skillPath], { timeout: 60_000 });
      const content = await fs.promises.readFile(skillPath, 'utf-8');
      const result = await this.remoteSkillImportService.importFiles({
        name: parsed.id,
        description: this.extractDescription(content, parsed.id),
        files: [
          { path: 'SKILL.md', content },
          {
            path: 'manifest.json',
            content: JSON.stringify({ name: parsed.id, description: this.extractDescription(content, parsed.id), scripts: [] }, null, 2),
          },
        ],
      });
      return { skillId: result.skillId };
    } finally {
      await fs.promises.rm(workspace, { recursive: true, force: true });
    }
  }

  private extractDescription(content: string, fallbackName: string): string {
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
    const descriptionLine = frontmatterMatch?.[1].split('\n').find((line) => line.toLowerCase().startsWith('description:'));
    if (descriptionLine)
      return descriptionLine
        .slice(descriptionLine.indexOf(':') + 1)
        .trim()
        .replace(/^["']|["']$/g, '');
    return `Imported from SkillRegistry (${fallbackName})`;
  }
}
