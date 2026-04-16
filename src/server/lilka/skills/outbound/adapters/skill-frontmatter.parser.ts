import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

export interface FrontmatterResult {
  body: string;
  name?: string;
  description?: string;
}

@Injectable()
export class SkillFrontmatterParser {
  constructor(private readonly logger: PinoLogger) {}

  parse(raw: string): FrontmatterResult {
    const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
    if (!match) return { body: raw };

    const frontmatter = match[1];
    const body = match[2].trim();

    const nameMatch = frontmatter.match(/^name:\s*(.+)$/im);
    const descMatch = frontmatter.match(/^description:\s*(.+)$/im);

    return {
      body,
      name: nameMatch?.[1].trim().replace(/^["'](.*)["']$/, '$1'),
      description: descMatch?.[1].trim().replace(/^["'](.*)["']$/, '$1'),
    };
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
