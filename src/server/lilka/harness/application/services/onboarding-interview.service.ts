import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import { DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';

export const OnboardingAnswerSchema = z.object({
  context: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(8_000),
  globs: z.array(z.string().trim().min(1)).max(64).default([]),
  decisions: z.array(z.string().trim().min(1)).max(64).default([]),
});

export type OnboardingAnswer = z.infer<typeof OnboardingAnswerSchema>;

export interface OnboardingInterviewResult {
  domains: { slug: string; path: string; events: string[] }[];
  overview: string;
}

/**
 * Turns the onboarding interview (one answer per bounded context) into the
 * DotAgents domain model: `memories/domains/<entity>/overview.md` with routing
 * globs, one event file per decision, and the domain catalog.
 */
@Injectable()
export class OnboardingInterviewService {
  constructor(private readonly mutex: DotAgentsFileMutex) {}

  async apply(scopeRoot: string, answers: OnboardingAnswer[]): Promise<OnboardingInterviewResult> {
    const domainsRoot = join(scopeRoot, DOTAGENTS_LAYOUT.memoryDomainsDir);
    const domains: OnboardingInterviewResult['domains'] = [];
    for (const answer of answers) {
      const slug = toDotAgentsSlug(answer.context, 64, 'context');
      const directory = join(domainsRoot, slug);
      await mkdir(directory, { recursive: true });
      const overviewPath = join(directory, 'overview.md');
      await this.mutex.runExclusive(overviewPath, async () => {
        const existing = await readFile(overviewPath, 'utf8').catch(() => null);
        const gl = JSON.stringify(answer.globs);
        const frontmatter = `---\nglobs: ${gl}\ntriggers: []\n---\n`;
        const body = [`# ${answer.context}`, '', answer.summary].join('\n');
        await writeFile(overviewPath, existing ? `${existing.replace(/\s*$/, '')}\n\n${body}\n` : `${frontmatter}\n${body}\n`, 'utf8');
      });
      const events: string[] = [];
      for (const [index, decision] of answer.decisions.entries()) {
        const event = `decision-${index + 1}`;
        const path = join(directory, `${event}.md`);
        await this.mutex.runExclusive(path, async () => {
          const existing = await readFile(path, 'utf8').catch(() => '');
          const axiom = `[AXI-${String(index + 1).padStart(2, '0')}]`;
          const line = `- ${decision} ${axiom}`;
          if (existing.includes(line)) return;
          await writeFile(path, `${existing.trim() ? `${existing.trim()}\n\n` : `# ${event}\n\n`}${line}\n`, 'utf8');
        });
        events.push(event);
      }
      domains.push({ slug, path: overviewPath, events });
    }
    const overview = await this.writeCatalog(
      domainsRoot,
      domains.map((domain) => domain.slug),
    );
    return { domains, overview };
  }

  private async writeCatalog(domainsRoot: string, domains: string[]): Promise<string> {
    const path = join(domainsRoot, 'overview.md');
    const entries = await readdir(domainsRoot, { withFileTypes: true }).catch(() => []);
    const slugs = new Set(domains);
    for (const entry of entries) if (entry.isDirectory() && !entry.name.startsWith('.')) slugs.add(entry.name);
    const lines = [...slugs].sort().map((slug) => `- [${slug}](./${slug}/overview.md)`);
    const source = `# Domains\n\n${lines.join('\n')}\n`;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, source, 'utf8');
    return path;
  }
}
