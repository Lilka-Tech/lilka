import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { parseFrontmatterMarkdown } from '@/server/shared/dotagents/dotagents-yaml.codec';

export interface ExternalMemoryImportInput {
  readonly workspaceRoot: string;
  readonly targetAgentsRoot: string;
}

export interface ExternalMemoryImportResult {
  readonly targetAgentsRoot: string;
  readonly importedFiles: string[];
  readonly updatedAgentsMd: boolean;
  readonly updatedBriefMd: boolean;
  readonly workFiles: string[];
  readonly skippedDuplicates: number;
}

const RULE_FILE_CANDIDATES = ['CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md', 'AGENTS.override.md', 'GEMINI.md', '.github/copilot-instructions.md'] as const;

const EXTERNAL_AGENT_MEMORY_DIRS = ['.claude/memory', '.cursor/memory', '.codex/memory', '.windsurf/memory'] as const;

const STOP_WORDS = new Set([
  'a',
  'o',
  'e',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'um',
  'uma',
  'para',
  'por',
  'com',
  'que',
  'se',
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
]);

function normalizeLine(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^[-*]\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isDuplicateLine(candidate: string, existing: string): boolean {
  const left = normalizeLine(candidate);
  const right = normalizeLine(existing);
  if (!left || !right) return false;
  if (right.includes(left) || left.includes(right)) {
    return Math.min(left.length, right.length) >= 16;
  }
  const leftTokens = new Set(left.split(' ').filter((token) => token.length >= 3 && !STOP_WORDS.has(token)));
  const rightTokens = new Set(right.split(' ').filter((token) => token.length >= 3 && !STOP_WORDS.has(token)));
  if (leftTokens.size === 0 || rightTokens.size === 0) return false;
  let shared = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) shared += 1;
  }
  return shared / Math.min(leftTokens.size, rightTokens.size) >= 0.8;
}

async function collectCursorRules(workspaceRoot: string): Promise<string[]> {
  const rulesDir = join(workspaceRoot, '.cursor', 'rules');
  const entries = await readdir(rulesDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && /\.(?:mdc|md)$/i.test(entry.name))
    .map((entry) => join(rulesDir, entry.name))
    .sort();
}

async function collectExternalAgentMemoryFiles(workspaceRoot: string): Promise<string[]> {
  const collected: string[] = [];
  for (const relDir of EXTERNAL_AGENT_MEMORY_DIRS) {
    const dir = join(workspaceRoot, relDir);
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isFile() && /\.(?:md|txt)$/i.test(entry.name)) {
        collected.push(join(dir, entry.name));
      }
    }
  }
  return collected;
}

function extractRuleLines(markdownBody: string): string[] {
  return markdownBody
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= 12 && !line.startsWith('#') && !line.startsWith('```'))
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);
}

function parseSafeFrontmatter(raw: string): { description: string; body: string } {
  try {
    const parsed = parseFrontmatterMarkdown(raw);
    return {
      description: typeof parsed.frontmatter.description === 'string' ? parsed.frontmatter.description.trim() : '',
      body: parsed.body || raw.trim(),
    };
  } catch {
    return { description: '', body: raw.trim() };
  }
}

export async function importExternalMemories(input: ExternalMemoryImportInput): Promise<ExternalMemoryImportResult> {
  const workspaceRoot = resolve(input.workspaceRoot);
  const targetAgentsRoot = resolve(input.targetAgentsRoot);
  const memoryRoot = join(targetAgentsRoot, 'memories');
  const workRoot = join(memoryRoot, 'work');

  const ruleSources: string[] = [];
  for (const rel of RULE_FILE_CANDIDATES) {
    const candidate = join(workspaceRoot, rel);
    const raw = await readFile(candidate, 'utf8').catch(() => null);
    if (raw?.trim()) ruleSources.push(candidate);
  }
  ruleSources.push(...(await collectCursorRules(workspaceRoot)));

  const externalMemoryFiles = await collectExternalAgentMemoryFiles(workspaceRoot);
  const importedFiles: string[] = [];
  const summaryBullets: string[] = [];
  const extractedRules: string[] = [];

  for (const sourcePath of ruleSources) {
    const raw = await readFile(sourcePath, 'utf8').catch(() => null);
    if (!raw?.trim()) continue;
    const rel = relative(workspaceRoot, sourcePath).replaceAll('\\', '/');
    importedFiles.push(rel);
    const { description, body } = parseSafeFrontmatter(raw);
    const lines = extractRuleLines(body);
    if (description) {
      summaryBullets.push(`- ${rel}: ${description}`);
    } else if (lines[0]) {
      summaryBullets.push(`- ${rel}: ${lines[0].slice(0, 140)}`);
    }
    extractedRules.push(...lines);
  }

  const briefPath = join(memoryRoot, 'brief.md');
  const existingBrief = await readFile(briefPath, 'utf8').catch(() => '');
  const existingBriefLines = existingBrief.split(/\r?\n/).filter((line) => line.trim());
  const addedRules: string[] = [];
  let skippedDuplicates = 0;

  for (const rule of extractedRules) {
    const duplicatedInExisting = existingBriefLines.some((line) => isDuplicateLine(rule, line));
    const duplicatedInBatch = addedRules.some((line) => isDuplicateLine(rule, line));
    if (duplicatedInExisting || duplicatedInBatch) {
      skippedDuplicates += 1;
      continue;
    }
    addedRules.push(rule);
  }

  const updatedAgentsMd = false;

  const workFiles: string[] = [];
  const overviewEntries: string[] = [];
  for (const memoryFile of externalMemoryFiles) {
    const raw = await readFile(memoryFile, 'utf8').catch(() => null);
    if (!raw?.trim()) continue;
    const rel = relative(workspaceRoot, memoryFile).replaceAll('\\', '/');
    importedFiles.push(rel);
    const slug = toDotAgentsSlug(rel.replace(/\.[^.]+$/, ''), 64, toDotAgentsSlug(basename(memoryFile), 48, 'external-memory'));
    const destPath = join(workRoot, `imported-${slug}.md`);
    const content = `# Memória Importada (${rel})\n\n${raw.trim()}\n`;
    const previous = await readFile(destPath, 'utf8').catch(() => null);
    if (previous === content) {
      skippedDuplicates += 1;
      continue;
    }
    await mkdir(dirname(destPath), { recursive: true });
    await writeFile(destPath, content, 'utf8');
    workFiles.push(destPath);
    overviewEntries.push(`- **Importado · ${rel}** (\`imported-${slug}.md\`): memória importada de ${rel}.`);
  }

  for (const sourcePath of ruleSources) {
    const rel = relative(workspaceRoot, sourcePath).replaceAll('\\', '/');
    if (!rel.startsWith('.cursor/rules/') && !rel.startsWith('.claude/') && !/^GEMINI\.md$/i.test(rel)) continue;
    const raw = await readFile(sourcePath, 'utf8').catch(() => null);
    if (!raw?.trim()) continue;
    const slug = toDotAgentsSlug(rel.replace(/\.[^.]+$/, ''), 64, 'external-agent');
    const destPath = join(workRoot, `imported-${slug}.md`);
    const content = `# Contexto Importado (${rel})\n\n${raw.trim()}\n`;
    const previous = await readFile(destPath, 'utf8').catch(() => null);
    if (previous === content) {
      skippedDuplicates += 1;
      continue;
    }
    await mkdir(dirname(destPath), { recursive: true });
    await writeFile(destPath, content, 'utf8');
    workFiles.push(destPath);
    overviewEntries.push(`- **Importado · ${rel}** (\`imported-${slug}.md\`): contexto importado de ${rel}.`);
  }

  if (overviewEntries.length > 0) {
    const workOverviewPath = join(workRoot, 'overview.md');
    const existingOverview = await readFile(workOverviewPath, 'utf8').catch(() => '');
    const newOverviewLines = overviewEntries.filter((entry) => !existingOverview.includes(entry));
    if (newOverviewLines.length > 0) {
      const base = existingOverview.trimEnd();
      const nextOverview = base ? `${base}\n${newOverviewLines.join('\n')}\n` : `# Memória de Trabalho\n\n${newOverviewLines.join('\n')}\n`;
      await mkdir(dirname(workOverviewPath), { recursive: true });
      await writeFile(workOverviewPath, nextOverview, 'utf8');
    }
  }

  let updatedBriefMd = false;
  if (addedRules.length > 0 || summaryBullets.length > 0 || workFiles.length > 0) {
    const newBullets = [
      ...addedRules.map((rule) => `- ${rule}`),
      ...summaryBullets.filter((bullet) => !existingBriefLines.some((line) => isDuplicateLine(bullet, line))),
    ];
    if (newBullets.length > 0 || !existingBrief.trim()) {
      const heading = '## Diretrizes Importadas';
      const hasHeading = existingBriefLines.some((line) => line.trim() === heading);
      const base = existingBrief.trimEnd();
      const bulletsToWrite = newBullets.length > 0 ? newBullets : [`- Fontes importadas: ${importedFiles.join(', ')}`];
      const nextBrief = base
        ? `${base}${hasHeading ? '\n' : `\n\n${heading}\n`}${bulletsToWrite.join('\n')}\n`
        : `# Brief Automático\n\n${heading}\n${bulletsToWrite.join('\n')}\n`;
      await mkdir(dirname(briefPath), { recursive: true });
      await writeFile(briefPath, nextBrief, 'utf8');
      updatedBriefMd = true;
    }
  }

  return {
    targetAgentsRoot,
    importedFiles,
    updatedAgentsMd,
    updatedBriefMd,
    workFiles,
    skippedDuplicates,
  };
}

@Injectable()
export class DotAgentsExternalMemoryImportService {
  import(input: ExternalMemoryImportInput): Promise<ExternalMemoryImportResult> {
    return importExternalMemories(input);
  }
}
