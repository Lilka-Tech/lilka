import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import { normalizeGlobList } from '@/server/shared/dotagents/dotagents-glob';
import { DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { parseFrontmatterMarkdown } from '@/server/shared/dotagents/dotagents-yaml.codec';

export type ExternalRuleSource = 'claude' | 'agents' | 'gemini' | 'cursor';

export interface ImportedDomainRule {
  entity: string;
  event: string;
  globs: string[];
  content: string;
}

export interface ExternalRulesPreview {
  sourcePath: string;
  source: ExternalRuleSource;
  behavior: string[];
  domains: ImportedDomainRule[];
}

export interface ExternalRulesImportResult {
  sourcePath: string;
  source: ExternalRuleSource;
  behaviorWritten: number;
  domainsWritten: number;
  agentsMd: string;
}

/**
 * Imports rules from other agent conventions (CLAUDE.md, AGENTS.md, GEMINI.md,
 * `.cursor/rules/*.mdc`) into the DotAgents tree. Files with globs become
 * domain events; unscoped guidance is appended to `agents.md`. `preview` never
 * writes, so the UI can show a diff before applying.
 */
@Injectable()
export class ExternalRulesImportService {
  constructor(private readonly mutex: DotAgentsFileMutex) {}

  async preview(scopeRoot: string, sourcePath: string): Promise<ExternalRulesPreview> {
    const source = detectSource(sourcePath);
    const raw = await readFile(sourcePath, 'utf8');
    const { frontmatter, body } = parseFrontmatterMarkdown(raw);
    const globs = normalizeGlobList(frontmatter.alwaysApply === true ? ['**'] : frontmatter.globs);
    const lines = body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    if (globs.length > 0) {
      const entity = toDotAgentsSlug(String(frontmatter.description ?? basename(sourcePath).replace(/\.[^.]+$/, '')), 64, source);
      return {
        sourcePath,
        source,
        behavior: [],
        domains: [{ entity, event: 'imported-rules', globs, content: body.trim() }],
      };
    }
    void scopeRoot;
    return { sourcePath, source, behavior: lines, domains: [] };
  }

  async apply(scopeRoot: string, sourcePath: string): Promise<ExternalRulesImportResult> {
    const preview = await this.preview(scopeRoot, sourcePath);
    const agentsMd = join(scopeRoot, 'agents.md');
    if (preview.behavior.length > 0) {
      await this.mutex.runExclusive(agentsMd, async () => {
        const existing = await readFile(agentsMd, 'utf8').catch(() => '');
        const known = new Set(existing.split(/\r?\n/).map((line) => line.trim()));
        const lines = preview.behavior.map((line) => `- ${line}`).filter((line) => !known.has(line));
        if (lines.length === 0) return;
        await mkdir(dirname(agentsMd), { recursive: true });
        await appendFile(agentsMd, `${existing.trim() ? '\n\n' : ''}## Imported from ${basename(sourcePath)}\n\n${lines.join('\n')}\n`, 'utf8');
      });
    }
    for (const domain of preview.domains) {
      const directory = join(scopeRoot, DOTAGENTS_LAYOUT.memoryDomainsDir, domain.entity);
      await mkdir(directory, { recursive: true });
      const overview = join(directory, 'overview.md');
      const existingOverview = await readFile(overview, 'utf8').catch(() => null);
      if (existingOverview === null) {
        await writeFileAtomic(
          overview,
          `---\nglobs: ${JSON.stringify(domain.globs)}\ntriggers: []\n---\n\n# ${domain.entity}\n\n- Imported from ${basename(sourcePath)}\n`,
        );
      }
      const event = join(directory, `${domain.event}.md`);
      await this.mutex.runExclusive(event, async () => {
        const existing = await readFile(event, 'utf8').catch(() => '');
        if (existing.includes(domain.content)) return;
        await writeFileAtomic(event, `${existing.trim() ? `${existing.trim()}\n\n` : `# ${domain.event}\n\n`}${domain.content}\n`);
      });
    }
    return {
      sourcePath,
      source: preview.source,
      behaviorWritten: preview.behavior.length,
      domainsWritten: preview.domains.length,
      agentsMd,
    };
  }
}

function detectSource(sourcePath: string): ExternalRuleSource {
  const name = basename(sourcePath).toLowerCase();
  if (name === 'claude.md') return 'claude';
  if (name === 'gemini.md') return 'gemini';
  if (name === 'agents.md') return 'agents';
  return 'cursor';
}

async function writeFileAtomic(path: string, content: string): Promise<void> {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, content, 'utf8');
  await rename(temporary, path);
}
