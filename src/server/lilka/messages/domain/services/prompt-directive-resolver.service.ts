import { basename } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CommandContract } from '../contracts/command.contract';
import { FileContentContract } from '../contracts/file-content.contract';
import { SkillContract } from '../contracts/skill.contract';
import type { CommandSnapshot, ParsedUserPrompt, SkillSnapshot, SkillSnapshotSummary } from '../dtos/messages.dto';
import { DEFAULT_MEDIA_TYPE, MEDIA_TYPE_MAP } from '../helpers/file-content.helper';

const MAX_INLINE_FILE_CHARS = 20_000;
const DIRECTIVE_BOUNDARY_REGEX = /[\s,.;:!?()[\]{}"'`]/;

export interface ResolvedPromptDirectives {
  prompt: string;
  parts: ParsedUserPrompt[];
  appliedCommand?: CommandSnapshot;
  explicitSkills: SkillSnapshotSummary[];
  fileMentions: string[];
}

type NamedCandidate = {
  id: string;
  name: string;
};

type NamedMatch<T extends NamedCandidate> = {
  candidate: T;
  start: number;
  end: number;
};

@Injectable()
export class PromptDirectiveResolverService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly commandContract: CommandContract,
    private readonly skillContract: SkillContract,
    private readonly fileContentContract: FileContentContract,
  ) {
    this.logger.setContext(PromptDirectiveResolverService.name);
  }

  async resolve(prompt: string, commandId?: string | null): Promise<ResolvedPromptDirectives> {
    this.logger.info(`input=${JSON.stringify({ length: prompt.length, hasCommandId: Boolean(commandId) })}`);
    const commandResolved = await this.resolveCommand(prompt, commandId);
    const skillsResolved = await this.resolveExplicitSkills(commandResolved.prompt);
    const filesResolved = await this.resolveFileMentions(skillsResolved.prompt);
    const result = {
      prompt: filesResolved.prompt,
      parts: [...skillsResolved.parts, ...filesResolved.parts],
      appliedCommand: commandResolved.command,
      explicitSkills: skillsResolved.skills,
      fileMentions: filesResolved.fileMentions,
    };
    this.logger.info(
      `completed command=${result.appliedCommand?.name ?? '<none>'} explicitSkills=${result.explicitSkills.length} fileMentions=${result.fileMentions.length}`,
    );
    return result;
  }

  withAgentSkillDescriptions<T extends { systemPrompt: string; skills?: SkillSnapshotSummary[] }>(agent: T): T {
    const skillContext = this.formatAgentSkillDescriptions(agent.skills ?? []);
    if (!skillContext) return agent;
    return {
      ...agent,
      systemPrompt: `${agent.systemPrompt || ''}\n\n${skillContext}`,
    };
  }

  private async resolveCommand(prompt: string, commandId?: string | null): Promise<{ prompt: string; command?: CommandSnapshot }> {
    if (commandId) {
      const [command] = await this.commandContract.queryCommandById(commandId);
      if (!command) return { prompt };
      return { prompt: this.applyCommandTemplate(command, prompt), command };
    }

    const slash = this.extractLeadingSlashCommand(prompt);
    if (!slash) return { prompt };

    const [commands] = await this.commandContract.queryCommands();
    const command = commands ? this.findNamedPrefixMatch(slash.nameAndBody, commands)?.candidate : null;
    if (!command) return { prompt };

    const matched = this.findNamedPrefixMatch(slash.nameAndBody, [command]);
    const commandInput = matched ? slash.nameAndBody.slice(matched.end).trim() : slash.nameAndBody;
    return {
      prompt: this.applyCommandTemplate(command, commandInput),
      command,
    };
  }

  private extractLeadingSlashCommand(prompt: string): { nameAndBody: string } | null {
    const trimmedStart = prompt.trimStart();
    if (!trimmedStart.startsWith('/') || trimmedStart.startsWith('//')) return null;
    return { nameAndBody: trimmedStart.slice(1).trimStart() };
  }

  private applyCommandTemplate(command: CommandSnapshot, rawUserPrompt: string): string {
    const input = rawUserPrompt.trim();
    const template = command.inputTemplate?.trim();
    if (!template) {
      return [`Comando: ${command.name}`, `Descrição: ${command.description}`, input ? `Entrada do usuário:\n${input}` : ''].filter(Boolean).join('\n\n');
    }
    return template.includes('{{input}}') ? template.replace('{{input}}', input) : [template, input].filter(Boolean).join('\n');
  }

  private async resolveExplicitSkills(prompt: string): Promise<{ prompt: string; parts: ParsedUserPrompt[]; skills: SkillSnapshotSummary[] }> {
    if (!prompt.includes('//')) return { prompt, parts: [], skills: [] };

    const [skills] = await this.skillContract.querySkills();
    if (!skills?.length) return { prompt, parts: [], skills: [] };

    const matches = this.findMarkerMatches(prompt, '//', skills);
    if (matches.length === 0) return { prompt, parts: [], skills: [] };

    const parts: ParsedUserPrompt[] = [];
    const invokedSkills: SkillSnapshotSummary[] = [];
    for (const match of matches) {
      const file = this.findSkillMd(match.candidate);
      invokedSkills.push({ id: match.candidate.id, name: match.candidate.name, description: match.candidate.description });
      if (!file) continue;
      parts.push({
        type: 'file',
        mediaType: 'text/markdown',
        url: `skill://${match.candidate.id}/SKILL.md`,
        name: `${match.candidate.name}/SKILL.md`,
        textPreview: this.truncate(file.content),
      });
    }

    return {
      prompt: this.removeRanges(prompt, matches).trim(),
      parts,
      skills: invokedSkills,
    };
  }

  private async resolveFileMentions(prompt: string): Promise<{ prompt: string; parts: ParsedUserPrompt[]; fileMentions: string[] }> {
    if (!prompt.includes('@')) return { prompt, parts: [], fileMentions: [] };

    const mentions = this.findFileMentionRanges(prompt);
    if (mentions.length === 0) return { prompt, parts: [], fileMentions: [] };

    const parts: ParsedUserPrompt[] = [];
    const fileMentions: string[] = [];
    for (const mention of mentions) {
      const [content] = await this.fileContentContract.readText(mention.path);
      if (!content) continue;
      fileMentions.push(mention.path);
      parts.push({
        type: 'file',
        mediaType: this.getMediaType(mention.path),
        url: `file://${mention.path}`,
        name: basename(mention.path),
        textPreview: this.truncate(content),
      });
    }

    return {
      prompt: this.removeRanges(prompt, mentions).trim(),
      parts,
      fileMentions,
    };
  }

  private findMarkerMatches<T extends NamedCandidate>(prompt: string, marker: string, candidates: T[]): NamedMatch<T>[] {
    const matches: NamedMatch<T>[] = [];
    let index = 0;
    while (index < prompt.length) {
      const start = prompt.indexOf(marker, index);
      if (start === -1) break;
      if (!this.isMarkerBoundary(prompt, start)) {
        index = start + marker.length;
        continue;
      }
      const tail = prompt.slice(start + marker.length);
      const match = this.findNamedPrefixMatch(tail, candidates);
      if (!match) {
        index = start + marker.length;
        continue;
      }
      matches.push({ candidate: match.candidate, start, end: start + marker.length + match.end });
      index = start + marker.length + match.end;
    }
    return this.deduplicateMatches(matches);
  }

  private findNamedPrefixMatch<T extends NamedCandidate>(text: string, candidates: T[]): { candidate: T; end: number } | null {
    const sorted = [...candidates].sort((a, b) => b.name.length - a.name.length);
    for (const candidate of sorted) {
      const variants = this.nameVariants(candidate.name);
      for (const variant of variants) {
        const candidateText = text.slice(0, variant.length);
        if (candidateText.toLowerCase() !== variant.toLowerCase()) continue;
        const next = text[variant.length];
        if (next && !DIRECTIVE_BOUNDARY_REGEX.test(next)) continue;
        return { candidate, end: variant.length };
      }
    }
    return null;
  }

  private nameVariants(name: string): string[] {
    const trimmed = name.trim();
    const slug = trimmed.toLowerCase().replace(/\s+/g, '-');
    const underscored = trimmed.toLowerCase().replace(/\s+/g, '_');
    return Array.from(new Set([trimmed, slug, underscored]));
  }

  private findFileMentionRanges(prompt: string): Array<{ start: number; end: number; path: string }> {
    const matches: Array<{ start: number; end: number; path: string }> = [];
    const quotedRegex = /(^|\s)@"((?:\\.|[^"\\])+)"/g;
    for (const match of prompt.matchAll(quotedRegex)) {
      const prefix = match[1] ?? '';
      const rawPath = match[2] ?? '';
      if (!rawPath || rawPath.includes('@')) continue;
      const start = (match.index ?? 0) + prefix.length;
      matches.push({ start, end: start + rawPath.length + 3, path: this.unescapeQuotedPath(rawPath) });
    }

    const regex = /(^|\s)@([^\s<>"'`]+)/g;
    for (const match of prompt.matchAll(regex)) {
      const prefix = match[1] ?? '';
      const rawPath = match[2]?.replace(/[),.;:!?]+$/g, '') ?? '';
      if (!rawPath || rawPath.includes('@')) continue;
      const start = (match.index ?? 0) + prefix.length;
      if (matches.some((quoted) => start >= quoted.start && start < quoted.end)) continue;
      matches.push({ start, end: start + rawPath.length + 1, path: rawPath });
    }
    return matches;
  }

  private findSkillMd(skill: SkillSnapshot): { path: string; content: string } | null {
    return skill.files?.find((file) => basename(file.path).toLowerCase() === 'skill.md') ?? null;
  }

  private removeRanges(prompt: string, ranges: Array<{ start: number; end: number }>): string {
    if (ranges.length === 0) return prompt;
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    let cursor = 0;
    let result = '';
    for (const range of sorted) {
      result += prompt.slice(cursor, range.start);
      cursor = Math.max(cursor, range.end);
    }
    result += prompt.slice(cursor);
    return result
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n');
  }

  private deduplicateMatches<T extends NamedCandidate>(matches: NamedMatch<T>[]): NamedMatch<T>[] {
    const seen = new Set<string>();
    return matches.filter((match) => {
      const key = `${match.candidate.id}:${match.start}:${match.end}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private isMarkerBoundary(prompt: string, start: number): boolean {
    return start === 0 || /\s/.test(prompt[start - 1]);
  }

  private getMediaType(path: string): string {
    const extension = path.includes('.') ? `.${path.split('.').pop()?.toLowerCase() ?? ''}` : '';
    return MEDIA_TYPE_MAP[extension] ?? DEFAULT_MEDIA_TYPE;
  }

  private unescapeQuotedPath(path: string): string {
    return path.replace(/\\(["\\])/g, '$1');
  }

  private truncate(content: string): string {
    if (content.length <= MAX_INLINE_FILE_CHARS) return content;
    return `${content.slice(0, MAX_INLINE_FILE_CHARS)}\n\n[conteúdo truncado em ${MAX_INLINE_FILE_CHARS} caracteres]`;
  }

  private formatAgentSkillDescriptions(skills: SkillSnapshotSummary[]): string {
    if (skills.length === 0) return '';
    const lines = skills.map((skill) => `- ${skill.name}: ${skill.description}`);
    return ['Skills disponíveis neste agente (descrição apenas; use quando forem relevantes):', ...lines].join('\n');
  }
}
