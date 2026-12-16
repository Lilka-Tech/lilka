import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import {
  type MemoryPolicyConfig,
  type ParsedFactLine,
  parseConsolidatedUntil,
  parseFactLines,
  withConsolidatedUntil,
} from '@/server/shared/dotagents/dotagents-memory.schema';
import { migrateDotAgentsPluralDirs } from '@/server/shared/dotagents/dotagents-plural-migration';
import { DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { DotAgentsFileMutex } from './dotagents-file-mutex';

export type ConsolidationClassification = 'discard' | 'behavior' | 'skill' | 'domain';

export interface ConsolidationDecision {
  classification: ConsolidationClassification;
  /** Entity or skill slug; defaults are derived from the fact text. */
  target?: string;
  /** Event slug inside a domain. */
  event?: string;
  /** Rewritten fact in business language. Defaults to the original text. */
  content?: string;
  /** Obsolete text to remove from agents.md or a skill before appending. */
  replaces?: string;
}

export type FactClassifier = (fact: ParsedFactLine & { file: string }) => Promise<ConsolidationDecision | null>;

export interface ConsolidationResult {
  processed: number;
  discarded: number;
  behavior: number;
  skill: number;
  domain: number;
  pending: number;
  checkpoint: string | null;
}

const AXIOM_PATTERN = /\[AXI-(\d+)\]/g;

/**
 * Applies the DotAgents fact lifecycle: checkpointed triage of `memories/facts`
 * into BEHAVIOR (agents.md), SKILL (skills/) or DOMAIN (memories/domains), with
 * chronicle rollup and safe pruning. Classification is injected so the runtime
 * can wire an LLM task without embedding model calls in the file pipeline.
 */
@Injectable()
export class DotAgentsConsolidationService {
  constructor(private readonly mutex: DotAgentsFileMutex) {}

  async consolidate(scopeRoot: string, classify: FactClassifier, policy: MemoryPolicyConfig): Promise<ConsolidationResult> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const factsRoot = join(scopeRoot, DOTAGENTS_LAYOUT.memoryFactsDir);
    const files = (await readdir(factsRoot).catch(() => [])).filter((file) => file.endsWith('.md')).sort();
    const result: ConsolidationResult = { processed: 0, discarded: 0, behavior: 0, skill: 0, domain: 0, pending: 0, checkpoint: null };
    for (const file of files) {
      const path = join(factsRoot, file);
      const source = await readFile(path, 'utf8').catch(() => '');
      const checkpoint = parseConsolidatedUntil(source);
      const pending = parseFactLines(source).filter((fact) => !checkpoint || fact.time > checkpoint);
      if (pending.length === 0) continue;
      let lastProcessed = checkpoint;
      let unclassified = 0;
      for (const fact of pending) {
        const decision = await classify({ ...fact, file });
        if (!decision) {
          unclassified += 1;
          continue;
        }
        await this.apply(scopeRoot, { ...fact, file }, decision);
        result.processed += 1;
        result[decision.classification === 'discard' ? 'discarded' : decision.classification] += 1;
        lastProcessed = fact.time;
      }
      result.pending += unclassified;
      if (lastProcessed && lastProcessed !== checkpoint) {
        await this.mutex.runExclusive(path, async () => {
          const current = await readFile(path, 'utf8').catch(() => '');
          await writeFile(path, withConsolidatedUntil(current, lastProcessed), 'utf8');
        });
        result.checkpoint = lastProcessed;
        await this.rollupChronicle(scopeRoot, file, lastProcessed, policy);
        if (policy.retention.auto_prune_consolidated) await this.prune(path, lastProcessed);
      }
    }
    return result;
  }

  private async apply(scopeRoot: string, fact: ParsedFactLine & { file: string }, decision: ConsolidationDecision): Promise<void> {
    const content = (decision.content ?? fact.text).trim();
    if (decision.classification === 'discard') return;
    if (decision.classification === 'behavior') {
      await this.appendUnique(join(scopeRoot, 'agents.md'), content, decision.replaces, '## Learned rules');
      return;
    }
    if (decision.classification === 'skill') {
      const slug = toDotAgentsSlug(decision.target ?? content, 64, 'learned-skill');
      const path = join(scopeRoot, 'skills', slug, 'SKILL.md');
      const existing = await readFile(path, 'utf8').catch(() => null);
      if (existing === null) {
        await writeFile(path, `---\nname: ${slug}\ndescription: ${content.replace(/\n/g, ' ')}\n---\n\n# ${slug}\n\n- ${content}\n`, 'utf8');
      } else {
        await this.appendUnique(path, content, decision.replaces, '## Learned');
      }
      return;
    }
    const entity = toDotAgentsSlug(decision.target ?? content, 64, 'general');
    const event = toDotAgentsSlug(decision.event ?? content, 64, 'events');
    const domainRoot = join(scopeRoot, DOTAGENTS_LAYOUT.memoryDomainsDir, entity);
    const overview = join(domainRoot, 'overview.md');
    const existingOverview = await readFile(overview, 'utf8').catch(() => null);
    if (existingOverview === null) {
      await mkdir(domainRoot, { recursive: true });
      await writeFile(overview, `---\nglobs: []\ntriggers: []\n---\n\n# ${entity}\n\n- ${content}\n`, 'utf8');
    }
    const eventPath = join(domainRoot, `${event}.md`);
    const axiom = await this.nextAxiom(domainRoot);
    const existingEvent = await readFile(eventPath, 'utf8').catch(() => null);
    const line = `- ${content} [AXI-${String(axiom).padStart(2, '0')}]`;
    if (existingEvent === null) {
      await writeFile(eventPath, `# ${event}\n\n${line}\n`, 'utf8');
    } else if (!existingEvent.includes(line)) {
      await writeFile(eventPath, `${existingEvent.replace(/\s*$/, '')}\n${line}\n`, 'utf8');
    }
  }

  private async appendUnique(path: string, content: string, replaces: string | undefined, heading: string): Promise<void> {
    const source = await readFile(path, 'utf8').catch(() => '');
    const lines = source.split(/\r?\n/).filter((line) => !(replaces && line.trim() === `- ${replaces.trim()}`));
    if (lines.some((line) => line.trim() === `- ${content}`)) return;
    const withoutTrailing = lines.join('\n').replace(/\s*$/, '');
    const hasHeading = withoutTrailing.split(/\r?\n/).some((line) => line.trim() === heading);
    const next = `${withoutTrailing}${withoutTrailing ? '\n\n' : ''}${hasHeading ? '' : `${heading}\n\n`}- ${content}\n`;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, next, 'utf8');
  }

  private async nextAxiom(domainRoot: string): Promise<number> {
    const files = await readdir(domainRoot).catch(() => []);
    let max = 0;
    for (const file of files) {
      if (!file.endsWith('.md')) continue;
      const source = await readFile(join(domainRoot, file), 'utf8').catch(() => '');
      for (const match of source.matchAll(AXIOM_PATTERN)) max = Math.max(max, Number(match[1]));
    }
    return max + 1;
  }

  private async rollupChronicle(scopeRoot: string, file: string, checkpoint: string, policy: MemoryPolicyConfig): Promise<void> {
    const facts = parseFactLines(await readFile(join(scopeRoot, DOTAGENTS_LAYOUT.memoryFactsDir, file), 'utf8').catch(() => '')).filter(
      (fact) => fact.time <= checkpoint,
    );
    if (facts.length === 0) return;
    const period = chroniclePeriod(checkpoint, policy.retention.chronicle_period, file);
    const path = join(scopeRoot, DOTAGENTS_LAYOUT.memoryChroniclesDir, `${period}.md`);
    const source = await readFile(path, 'utf8').catch(() => `# ${period}\n`);
    const existing = new Set(source.split(/\r?\n/));
    const lines = facts.map((fact) => `- [${fact.time}] ${fact.text}`).filter((line) => !existing.has(line));
    if (lines.length === 0) return;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${source.replace(/\s*$/, '')}\n${lines.join('\n')}\n`, 'utf8');
  }

  private async prune(path: string, checkpoint: string): Promise<void> {
    await this.mutex.runExclusive(path, async () => {
      const source = await readFile(path, 'utf8').catch(() => '');
      const kept = source
        .split(/\r?\n/)
        .filter((line) => {
          const match = /^\[(\d{2}:\d{2}:\d{2})\]/.exec(line.trim());
          return !match || match[1] > checkpoint;
        })
        .join('\n');
      await writeFile(path, withConsolidatedUntil(kept, checkpoint), 'utf8');
    });
  }
}

export function chroniclePeriod(time: string, period: 'daily' | 'weekly' | 'monthly', file: string): string {
  const datePart = /^(\d{4}-\d{2}-\d{2})/.exec(file)?.[1] ?? '1970-01-01';
  const date = new Date(`${datePart}T${time}Z`);
  if (period === 'monthly') return datePart.slice(0, 7);
  if (period === 'weekly') {
    const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((date.getTime() - start.getTime()) / 86_400_000 + start.getUTCDay() + 1) / 7);
    return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }
  return datePart;
}
