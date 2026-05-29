import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

export interface FrontmatterResult {
  body: string;
  name?: string;
  description?: string;
}

@Injectable()
export class SkillFrontmatterParser {
  constructor(
    @InjectPinoLogger(SkillFrontmatterParser.name)
    private readonly logger: PinoLogger,
  ) {}

  parse(raw: string): FrontmatterResult {
    const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
    if (!match) return { body: raw };

    const frontmatter = match[1];
    const body = match[2].trim();

    return {
      body,
      name: this.extractField(frontmatter, 'name'),
      description: this.extractField(frontmatter, 'description'),
    };
  }

  private extractField(frontmatter: string, field: string): string | undefined {
    const lines = frontmatter.split('\n');
    const headerRe = new RegExp(`^${field}:\\s*(.*)$`, 'i');
    const headerIdx = lines.findIndex((line) => headerRe.test(line));
    if (headerIdx === -1) return undefined;

    const header = (lines[headerIdx].match(headerRe)?.[1] ?? '').trim();
    const blockMarker = header === '>' || header === '|' ? header : null;

    if (!blockMarker) {
      return header.replace(/^["'](.*)["']$/, '$1') || undefined;
    }

    const collected: string[] = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (line === '' || /^\s/.test(line)) {
        collected.push(line.trim());
      } else {
        break;
      }
    }
    const joined = blockMarker === '>' ? collected.filter(Boolean).join(' ') : collected.join('\n');
    return joined.trim() || undefined;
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
