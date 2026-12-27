import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { FileContentHelper } from '@/server/shared/helpers/file-content.helper';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { CommandContract } from '../contracts/command.contract';
import type { FileContentContract } from '../contracts/file-content.contract';
import type { SkillContract } from '../contracts/skill.contract';
import type { AvailableExecutionTargetSummary, ExecutionTargetResolverService } from './execution-target-resolver.service';

type DirectiveRange = {
  start: number;
  end: number;
};

type NamedDirectiveMatch<T> = DirectiveRange & {
  candidate: T;
};

type FileMention = DirectiveRange & {
  path: string;
  quoted: boolean;
};

export type PromptEntityMention = {
  kind: 'line' | 'chat' | 'task';
  token: string;
  reference: string;
};

type PromptDirectiveResolution = {
  originalPrompt: string;
  prompt: string;
  parts: ParsedUserPrompt[];
  appliedCommand?: CommandEntity;
  explicitSkills: SkillEntity[];
  fileMentions: string[];
  mentionedTargets?: AvailableExecutionTargetSummary[];
  mentionedEntities?: PromptEntityMention[];
  appliedCommandProvenance?: {
    commandId: UUID;
    projectId: UUID;
    name: string;
    templateHash: string;
  };
};

const SKILL_DIRECTIVE_MARKER = '//';
const COMMAND_DIRECTIVE_MARKER = '/';
const FILE_DIRECTIVE_MARKER = '@';
const SKILL_MARKDOWN_FILE_NAME = 'skill.md';
const COMMAND_TEMPLATE_INPUT_TOKEN = '{{input}}';
const DIRECTIVE_NAME_BOUNDARY_PATTERN = /[\s,.;:!?()[\]{}"'`]/;
const QUOTED_FILE_MENTION_PATTERN = /(^|\s)@(?:file:)?"((?:\\.|[^"\\])+)"/gi;
const UNQUOTED_FILE_MENTION_PATTERN = /(^|\s)@((?:file:)?[^\s<>"'`]+)/gi;
const TRAILING_FILE_MENTION_PUNCTUATION_PATTERN = /[),.;:!?]+$/g;
const QUOTED_PATH_ESCAPE_PATTERN = /\\(["\\])/g;
const DUPLICATE_HORIZONTAL_SPACE_PATTERN = /[ \t]{2,}/g;
const SPACE_BEFORE_NEWLINE_PATTERN = /[ \t]+\n/g;
const SPACE_AFTER_NEWLINE_PATTERN = /\n[ \t]+/g;
const EXCESSIVE_NEWLINES_PATTERN = /\n{3,}/g;
const WHITESPACE_PATTERN = /\s/;
const MAX_FILE_MENTIONS = 8;
const MAX_FILE_MENTION_BYTES = 128 * 1024;
const MAX_FILE_MENTION_CHARS = 128 * 1024;

export type PromptDirectiveFileMentionErrorCode =
  | 'PROMPT_DIRECTIVE_TOO_MANY_FILES'
  | 'PROMPT_DIRECTIVE_FILE_TOO_LARGE'
  | 'PROMPT_DIRECTIVE_NOT_A_FILE'
  | 'PROMPT_DIRECTIVE_INVALID_FILE_PATH';

export type PromptDirectiveFileMentionErrorCause = {
  promptDirectiveError: true;
  code: PromptDirectiveFileMentionErrorCode;
  displayMessage: string;
};

export class PromptDirectiveFileMentionError extends TRPCError {
  readonly directiveCode: PromptDirectiveFileMentionErrorCode;
  readonly displayMessage: string;

  constructor(code: PromptDirectiveFileMentionErrorCode, displayMessage: string) {
    super({
      code: 'BAD_REQUEST',
      message: displayMessage,
      cause: {
        promptDirectiveError: true,
        code,
        displayMessage,
      } satisfies PromptDirectiveFileMentionErrorCause,
    });
    this.name = 'PromptDirectiveFileMentionError';
    this.directiveCode = code;
    this.displayMessage = displayMessage;
  }
}

@Injectable()
export class PromptDirectiveResolverService {
  constructor(
    @InjectPinoLogger(PromptDirectiveResolverService.name)
    private readonly logger: PinoLogger,
    private readonly commandContract: CommandContract,
    private readonly skillContract: SkillContract,
    private readonly fileContentContract: FileContentContract,
    @Optional() private readonly executionTargetResolver?: ExecutionTargetResolverService,
  ) {}

  async resolve(
    prompt: string,
    projectId?: UUID | null,
    commandId?: UUID | null,
    commandOrigin?: 'harness' | 'acp-native' | null,
    commandName?: string,
  ): Promise<PromptDirectiveResolution> {
    this.logger.info(`Resolving prompt directives: ${JSON.stringify({ promptLength: prompt.length, projectId, commandId })}`);

    const commandResolved = await this.resolveCommandDirective(prompt, projectId, commandId, commandOrigin, commandName);
    const skillsResolved = await this.resolveSkillDirectives(commandResolved.prompt, projectId);
    const targetsResolved = await this.resolveExecutionTargetMentions(skillsResolved.prompt, projectId);
    const entitiesResolved = this.resolveWorkspaceEntityMentions(skillsResolved.prompt, targetsResolved.ranges);
    const filesResolved = await this.resolveFileDirectives(skillsResolved.prompt, projectId, [...targetsResolved.ranges, ...entitiesResolved.ranges]);

    const result = {
      originalPrompt: prompt,
      prompt: filesResolved.prompt,
      parts: [...skillsResolved.parts, ...filesResolved.parts],
      appliedCommand: commandResolved.command,
      explicitSkills: skillsResolved.skills,
      fileMentions: filesResolved.fileMentions,
      mentionedTargets: targetsResolved.targets,
      mentionedEntities: entitiesResolved.entities,
      ...(commandResolved.command && projectId
        ? {
            appliedCommandProvenance: {
              commandId: commandResolved.command.id,
              projectId,
              name: commandResolved.command.name,
              templateHash: createHash('sha256')
                .update(commandResolved.command.inputTemplate ?? '')
                .digest('hex'),
            },
          }
        : {}),
    };

    this.logger.info(
      `Resolved prompt directives: ${JSON.stringify({
        command: result.appliedCommand?.name ?? null,
        explicitSkills: result.explicitSkills.length,
        fileMentions: result.fileMentions.length,
        parts: result.parts.length,
      })}`,
    );

    return result;
  }

  private async resolveCommandDirective(
    prompt: string,
    projectId?: UUID | null,
    commandId?: UUID | null,
    commandOrigin?: 'harness' | 'acp-native' | null,
    commandName?: string,
  ): Promise<{ prompt: string; command?: CommandEntity }> {
    // A native ACP command selected in the UI must remain protocol input even if
    // a Harness command with the same name exists in the active project.
    if (commandOrigin === 'acp-native') return { prompt };
    // Commands are project-owned. Only unselected slash text is ordinary input outside a project.
    if (!projectId) {
      if (commandId || commandOrigin === 'harness')
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'A project is required for a selected Harness command',
        });
      return { prompt };
    }
    if (commandId) {
      this.logger.info(`Resolving command by id: ${commandId}`);

      const command = await this.commandContract.queryCommandById(projectId, commandId);

      this.logger.info(`Resolved command by id: ${command.name}`);
      const slash = this.extractLeadingSlashCommand(prompt);
      const matched = slash ? this.matchDirectiveName(slash.nameAndBody, [command]) : null;
      if (commandOrigin === 'harness' && ((commandName !== undefined && commandName !== command.name) || (slash && !matched))) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Command selection is stale; select the current command again',
        });
      }
      const commandInput = slash && matched ? slash.nameAndBody.slice(matched.end).trim() : prompt;
      return {
        prompt: this.applyCommandTemplate(command, commandInput),
        command,
      };
    }

    const slash = this.extractLeadingSlashCommand(prompt);
    if (!slash) return { prompt };

    this.logger.info('Resolving leading slash command');
    const commands = await this.commandContract.queryCommands(projectId);
    const command = this.matchDirectiveName(slash.nameAndBody, commands)?.candidate ?? null;
    if (!command) return { prompt };

    const matched = this.matchDirectiveName(slash.nameAndBody, [command]);
    const commandInput = matched ? slash.nameAndBody.slice(matched.end).trim() : slash.nameAndBody;
    return {
      prompt: this.applyCommandTemplate(command, commandInput),
      command,
    };
  }

  private extractLeadingSlashCommand(prompt: string): { nameAndBody: string } | null {
    const trimmedStart = prompt.trimStart();
    if (!trimmedStart.startsWith(COMMAND_DIRECTIVE_MARKER) || trimmedStart.startsWith(SKILL_DIRECTIVE_MARKER)) return null;
    return {
      nameAndBody: trimmedStart.slice(COMMAND_DIRECTIVE_MARKER.length).trimStart(),
    };
  }

  private applyCommandTemplate(command: CommandEntity, rawUserPrompt: string): string {
    const input = rawUserPrompt.trim();
    const template = command.inputTemplate?.trim();
    if (!template) {
      return [`Comando: ${command.name}`, `Descrição: ${command.description}`, input ? `Entrada do usuário:\n${input}` : ''].filter(Boolean).join('\n\n');
    }
    return template.includes(COMMAND_TEMPLATE_INPUT_TOKEN)
      ? template.replaceAll(COMMAND_TEMPLATE_INPUT_TOKEN, input)
      : [template, input].filter(Boolean).join('\n');
  }

  private async resolveSkillDirectives(
    prompt: string,
    projectId?: UUID | null,
  ): Promise<{
    prompt: string;
    parts: ParsedUserPrompt[];
    skills: SkillEntity[];
  }> {
    if (!prompt.includes(SKILL_DIRECTIVE_MARKER)) return { prompt, parts: [], skills: [] };

    this.logger.info('Resolving explicit skill directives');
    const skills = await this.skillContract.querySkills();
    if (!skills?.length) return { prompt, parts: [], skills: [] };

    // Provenance does not restrict globally installed skills. Ambiguous names
    // must not select content by project or database order.
    const matches = this.findNamedDirectiveMatches(prompt, SKILL_DIRECTIVE_MARKER, skills);
    for (const match of matches) {
      if (skills.filter((skill) => skill.name.trim().toLowerCase() === match.candidate.name.trim().toLowerCase()).length > 1) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Skill name is ambiguous; rename the duplicate skills before using this directive',
        });
      }
    }
    if (matches.length === 0) return { prompt, parts: [], skills: [] };

    const invokedSkills = [...new Map(matches.map((match) => [match.candidate.id, match.candidate])).values()];
    const parts = invokedSkills.flatMap((skill) => this.toSkillFilePart(skill));

    return {
      prompt: this.removeRanges(prompt, matches).trim(),
      parts,
      skills: invokedSkills,
    };
  }

  private async resolveExecutionTargetMentions(
    prompt: string,
    projectId?: UUID | null,
  ): Promise<{
    targets: AvailableExecutionTargetSummary[];
    ranges: DirectiveRange[];
  }> {
    if (!prompt.includes(FILE_DIRECTIVE_MARKER) || !this.executionTargetResolver) {
      return { targets: [], ranges: [] };
    }
    const available = await this.executionTargetResolver.listAvailableTargets(projectId);
    if (available.length === 0) return { targets: [], ranges: [] };

    const sorted = [...available].sort((a, b) => b.mentionToken.length - a.mentionToken.length);
    const ranges: DirectiveRange[] = [];
    const matched: AvailableExecutionTargetSummary[] = [];
    const seenKeys = new Set<string>();

    const pattern = /(^|\s)(@[^\s<"'`]+)/g;
    for (const match of prompt.matchAll(pattern)) {
      const prefix = match[1] ?? '';
      const rawToken = (match[2] ?? '').replace(TRAILING_FILE_MENTION_PUNCTUATION_PATTERN, '');
      if (!rawToken) continue;
      const lowered = rawToken.toLowerCase();
      const normalizedColon = lowered.replace(/>/g, ':');
      const withoutAgentPrefix = normalizedColon.startsWith('@agent:') ? `@${normalizedColon.slice('@agent:'.length)}` : normalizedColon;
      const withAgentPrefix = normalizedColon.startsWith('@agent:') ? normalizedColon : `@agent:${normalizedColon.slice(1)}`;
      const target = sorted.find((candidate) => {
        const candidateLower = candidate.mentionToken.toLowerCase().replace(/>/g, ':');
        return (
          candidateLower === normalizedColon ||
          candidateLower === withAgentPrefix ||
          candidateLower === withoutAgentPrefix ||
          (candidateLower.startsWith('@agent:') && `@${candidateLower.slice('@agent:'.length)}` === withoutAgentPrefix)
        );
      });
      if (!target) continue;
      const start = (match.index ?? 0) + prefix.length;
      const end = start + rawToken.length;
      ranges.push({ start, end });
      const dedupKey = `${target.mentionToken.toLowerCase()}:${JSON.stringify(target.ref)}`;
      if (!seenKeys.has(dedupKey)) {
        seenKeys.add(dedupKey);
        matched.push(target);
      }
    }

    return { targets: matched, ranges };
  }

  private resolveWorkspaceEntityMentions(
    prompt: string,
    excludedRanges: readonly DirectiveRange[],
  ): { entities: PromptEntityMention[]; ranges: DirectiveRange[] } {
    if (!prompt.includes(FILE_DIRECTIVE_MARKER)) return { entities: [], ranges: [] };
    const ranges: DirectiveRange[] = [];
    const entities: PromptEntityMention[] = [];
    const seen = new Set<string>();
    const pattern = /(^|\s)(@(line|chat|task):([^\s<"'`]+))/gi;
    for (const match of prompt.matchAll(pattern)) {
      const prefix = match[1] ?? '';
      const rawToken = (match[2] ?? '').replace(TRAILING_FILE_MENTION_PUNCTUATION_PATTERN, '');
      const kind = (match[3] ?? '').toLowerCase() as 'line' | 'chat' | 'task';
      const reference = rawToken.slice(`@${kind}:`.length).trim();
      if (!reference) continue;
      const start = (match.index ?? 0) + prefix.length;
      const end = start + rawToken.length;
      if (excludedRanges.some((excluded) => start < excluded.end && end > excluded.start)) continue;
      ranges.push({ start, end });
      const key = `${kind}:${reference.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        entities.push({ kind, token: rawToken, reference });
      }
    }
    return { entities, ranges };
  }

  private async resolveFileDirectives(
    prompt: string,
    projectId?: UUID | null,
    excludedRanges: readonly DirectiveRange[] = [],
  ): Promise<{
    prompt: string;
    parts: ParsedUserPrompt[];
    fileMentions: string[];
  }> {
    if (!prompt.includes(FILE_DIRECTIVE_MARKER)) return { prompt, parts: [], fileMentions: [] };

    const mentions = this.findFileMentionRanges(prompt).filter(
      (mention) => !excludedRanges.some((excluded) => mention.start < excluded.end && mention.end > excluded.start),
    );
    if (mentions.length === 0) return { prompt, parts: [], fileMentions: [] };

    this.logger.info(`Resolving file mention directives: ${mentions.length}`);
    this.assertFileMentionCount(mentions);
    const parts: ParsedUserPrompt[] = [];
    const fileMentions: string[] = [];
    const resolvedMentions: FileMention[] = [];

    for (const mention of mentions) {
      const readable = await this.checkFileMentionReadable(mention, projectId);
      if (!readable) continue;
      const part = await this.toFileMentionPart(mention.path, projectId);
      if (!part) continue;
      fileMentions.push(mention.path);
      parts.push(part);
      resolvedMentions.push(mention);
    }

    return {
      prompt: this.removeRanges(prompt, resolvedMentions).trim(),
      parts,
      fileMentions,
    };
  }

  private toSkillFilePart(skill: SkillEntity): ParsedUserPrompt[] {
    const file = this.findSkillMd(skill);
    if (!file) return [];
    return [
      {
        type: 'file',
        mediaType: 'text/markdown',
        url: `skill://${skill.id}/SKILL.md`,
        name: `${skill.name}/SKILL.md`,
        textPreview: file.content,
        delivery: 'text',
      },
    ];
  }

  private async toFileMentionPart(path: string, projectId?: UUID | null): Promise<Extract<ParsedUserPrompt, { type: 'file' }> | null> {
    const content = await this.fileContentContract.readText(path, projectId);
    this.assertFileMentionContentLength(content);
    if (!content) return null;
    return {
      type: 'file',
      mediaType: FileContentHelper.getMediaType(path),
      url: `file://${path}`,
      name: basename(path),
      textPreview: content,
      delivery: 'text',
    };
  }

  private assertFileMentionCount(mentions: FileMention[]): void {
    if (mentions.length > MAX_FILE_MENTIONS) {
      throw new PromptDirectiveFileMentionError('PROMPT_DIRECTIVE_TOO_MANY_FILES', `Too many file mentions. Maximum allowed is ${MAX_FILE_MENTIONS}.`);
    }
  }

  private async checkFileMentionReadable(mention: FileMention, projectId?: UUID | null): Promise<boolean> {
    this.assertFileMentionPath(mention.path);
    let stat: { size: number; isFile: boolean };
    try {
      stat = await this.fileContentContract.stat(mention.path, projectId);
    } catch (error) {
      if (!mention.quoted && this.isMissingFileError(error)) {
        return false;
      }
      throw error;
    }
    if (!stat.isFile) {
      throw new PromptDirectiveFileMentionError('PROMPT_DIRECTIVE_NOT_A_FILE', `File mention must point to a regular file: ${mention.path}`);
    }
    if (stat.size > MAX_FILE_MENTION_BYTES) {
      throw new PromptDirectiveFileMentionError(
        'PROMPT_DIRECTIVE_FILE_TOO_LARGE',
        `File mention is too large. Maximum allowed size is ${MAX_FILE_MENTION_BYTES} bytes.`,
      );
    }
    return true;
  }

  private isMissingFileError(error: unknown): boolean {
    if (error instanceof PromptDirectiveFileMentionError) return false;
    const message = error instanceof Error ? error.message : String(error);
    return /\bENOENT\b/i.test(message);
  }

  private assertFileMentionPath(path: string): void {
    if (!path.trim()) {
      throw new PromptDirectiveFileMentionError('PROMPT_DIRECTIVE_INVALID_FILE_PATH', 'File mention path is required.');
    }
    if (path.includes('\0') || path.split(/[\\/]+/).includes('..')) {
      throw new PromptDirectiveFileMentionError('PROMPT_DIRECTIVE_INVALID_FILE_PATH', `Invalid file mention path: ${path}`);
    }
  }

  private assertFileMentionContentLength(content: string): void {
    if (content.length > MAX_FILE_MENTION_CHARS) {
      throw new PromptDirectiveFileMentionError(
        'PROMPT_DIRECTIVE_FILE_TOO_LARGE',
        `File mention is too large. Maximum allowed content length is ${MAX_FILE_MENTION_CHARS} characters.`,
      );
    }
  }

  private findNamedDirectiveMatches<T extends { id: string; name: string }>(prompt: string, marker: string, candidates: T[]): Array<NamedDirectiveMatch<T>> {
    const matches: Array<NamedDirectiveMatch<T>> = [];
    let index = 0;
    while (index < prompt.length) {
      const start = prompt.indexOf(marker, index);
      if (start === -1) break;
      if (!this.isMarkerBoundary(prompt, start)) {
        index = start + marker.length;
        continue;
      }
      const tail = prompt.slice(start + marker.length);
      const match = this.matchDirectiveName(tail, candidates);
      if (!match) {
        index = start + marker.length;
        continue;
      }
      matches.push({
        candidate: match.candidate,
        start,
        end: start + marker.length + match.end,
      });
      index = start + marker.length + match.end;
    }
    return this.deduplicateMatches(matches);
  }

  private matchDirectiveName<T extends { name: string }>(text: string, candidates: T[]): { candidate: T; end: number } | null {
    const sorted = [...candidates].sort((a, b) => b.name.length - a.name.length);
    for (const candidate of sorted) {
      const variants = this.nameVariants(candidate.name);
      for (const variant of variants) {
        const candidateText = text.slice(0, variant.length);
        if (candidateText.toLowerCase() !== variant.toLowerCase()) continue;
        const next = text[variant.length];
        if (next && !DIRECTIVE_NAME_BOUNDARY_PATTERN.test(next)) continue;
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

  private findFileMentionRanges(prompt: string): FileMention[] {
    const quotedMentions = this.findQuotedFileMentions(prompt);
    const unquotedMentions = this.findUnquotedFileMentions(prompt, quotedMentions);
    return [...quotedMentions, ...unquotedMentions];
  }

  private findQuotedFileMentions(prompt: string): FileMention[] {
    return Array.from(prompt.matchAll(QUOTED_FILE_MENTION_PATTERN)).flatMap((match) => this.toQuotedFileMention(match));
  }

  private findUnquotedFileMentions(prompt: string, quotedMentions: FileMention[]): FileMention[] {
    return Array.from(prompt.matchAll(UNQUOTED_FILE_MENTION_PATTERN)).flatMap((match) => this.toUnquotedFileMention(match, quotedMentions));
  }

  private toQuotedFileMention(match: RegExpMatchArray): FileMention[] {
    const prefix = match[1] ?? '';
    const rawPath = match[2] ?? '';
    if (!this.isValidFileMentionPath(rawPath)) return [];
    const start = (match.index ?? 0) + prefix.length;
    const tokenLength = match[0].length - prefix.length;
    return [
      {
        start,
        end: start + tokenLength,
        path: this.unescapeQuotedPath(rawPath),
        quoted: true,
      },
    ];
  }

  private toUnquotedFileMention(match: RegExpMatchArray, quotedMentions: FileMention[]): FileMention[] {
    const prefix = match[1] ?? '';
    const rawToken = match[2]?.replace(TRAILING_FILE_MENTION_PUNCTUATION_PATTERN, '') ?? '';
    const rawPath = rawToken.replace(/^file:/i, '');
    if (!this.isValidFileMentionPath(rawPath)) return [];
    const start = (match.index ?? 0) + prefix.length;
    if (quotedMentions.some((quoted) => start >= quoted.start && start < quoted.end)) return [];
    return [
      {
        start,
        end: start + rawToken.length + FILE_DIRECTIVE_MARKER.length,
        path: rawPath,
        quoted: false,
      },
    ];
  }

  private findSkillMd(skill: SkillEntity): { path: string; content: string } | null {
    return skill.files?.find((file) => basename(file.path).toLowerCase() === SKILL_MARKDOWN_FILE_NAME) ?? null;
  }

  private removeRanges(prompt: string, ranges: DirectiveRange[]): string {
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
      .replace(DUPLICATE_HORIZONTAL_SPACE_PATTERN, ' ')
      .replace(SPACE_BEFORE_NEWLINE_PATTERN, '\n')
      .replace(SPACE_AFTER_NEWLINE_PATTERN, '\n')
      .replace(EXCESSIVE_NEWLINES_PATTERN, '\n\n');
  }

  private deduplicateMatches<T extends { id: string }>(matches: Array<NamedDirectiveMatch<T>>): Array<NamedDirectiveMatch<T>> {
    const seen = new Set<string>();
    return matches.filter((match) => {
      const key = `${match.candidate.id}:${match.start}:${match.end}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private isMarkerBoundary(prompt: string, start: number): boolean {
    return start === 0 || WHITESPACE_PATTERN.test(prompt[start - 1]);
  }

  private isValidFileMentionPath(path: string): boolean {
    return Boolean(path) && !path.includes(FILE_DIRECTIVE_MARKER);
  }

  private unescapeQuotedPath(path: string): string {
    return path.replace(QUOTED_PATH_ESCAPE_PATTERN, '$1');
  }
}
