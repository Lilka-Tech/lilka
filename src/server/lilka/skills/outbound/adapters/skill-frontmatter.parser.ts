import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { type FrontmatterResult, parseSkillFrontmatter } from '../../domain/services/skill-frontmatter';

export type { FrontmatterResult } from '../../domain/services/skill-frontmatter';

@Injectable()
export class SkillFrontmatterParser {
  constructor(
    @InjectPinoLogger(SkillFrontmatterParser.name)
    private readonly logger: PinoLogger,
  ) {}

  parse(raw: string): FrontmatterResult {
    return parseSkillFrontmatter(raw);
  }

  stripFrontmatter(raw: string): string {
    return this.parse(raw).body;
  }

  extractDescription(content: string, filePath: string): string {
    const defaultDescription = `Auto-imported skill from ${path.basename(path.dirname(filePath))}`;
    const { description } = this.parse(content);
    if (!description) {
      this.logger.debug({ filePath }, 'Using default description');
    }
    return description || defaultDescription;
  }
}
