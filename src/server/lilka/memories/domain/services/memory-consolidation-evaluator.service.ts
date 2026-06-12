import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryManagementAiContract, type MemoryManagementConfig, MemoryManagementConfigContract } from '../contracts/memory-management-ai.contract';
import { MemoryRepository, type MemoryScope } from '../repositories/memory.repository';

export type MemoryConsolidationResult = {
  processed: boolean;
  changes: Array<{ type: string; id: UUID; scopeType: MemoryScopeType; scopeId: UUID | null }>;
  skippedReason?: string;
};

@Injectable()
export class MemoryConsolidationEvaluatorService {
  constructor(
    @InjectPinoLogger(MemoryConsolidationEvaluatorService.name)
    private readonly logger: PinoLogger,
    private readonly managementConfig: MemoryManagementConfigContract,
    private readonly managementAi: MemoryManagementAiContract,
    private readonly repository: MemoryRepository,
  ) {}

  queryConfig(): Promise<MemoryManagementConfig | null> {
    return this.managementConfig.query();
  }

  async consolidateScope(scope: MemoryScope, config?: MemoryManagementConfig): Promise<MemoryConsolidationResult> {
    const resolvedConfig = config ?? (await this.queryConfig());
    if (!resolvedConfig) return { processed: false, changes: [], skippedReason: 'memory-manager-model-missing' };

    const memories = await this.repository.queryMemories({ ...scope, active: true, take: 80 });
    if (memories.length === 0) return { processed: true, changes: [] };

    const currentProfile = await this.repository.findProfile(scope);
    const generated = this.normalizeGeneratedProfile(
      await this.managementAi.generateText({
        config: resolvedConfig,
        userPrompt: this.formatConsolidationPrompt(scope, currentProfile?.content ?? '', memories),
        maxOutputTokens: 4000,
      }),
    );

    if (!generated || generated === '<NO_CHANGE>' || generated === currentProfile?.content.trim()) {
      this.logger.info(`Memory consolidation found no profile changes for ${this.formatScope(scope)}`);
      return { processed: true, changes: [] };
    }

    const profile = await this.repository.upsertProfile({
      ...scope,
      scopeId: (scope.scopeId ?? null) as UUID | null,
      content: generated,
      active: true,
      source: 'memory-manager.consolidation',
      updatedBy: 'memory-manager',
    });

    this.logger.info(`Memory consolidation updated profile ${profile.id} for ${this.formatScope(scope)}`);
    return {
      processed: true,
      changes: [{ type: 'profile-updated', id: profile.id, scopeType: profile.scopeType, scopeId: profile.scopeId ?? null }],
    };
  }

  private formatConsolidationPrompt(
    scope: MemoryScope,
    currentProfile: string,
    memories: Array<{ id: UUID; title: string; content: string; tags?: string[] | null }>,
  ): string {
    return [
      `Consolidate MemPalace granular memories into the principal memory profile for scope ${this.formatScope(scope)}.`,
      '',
      'You are a Knowledge Architect. Your goal is to distill individual granular logs into a cohesive, high-signal "operational manual" for this scope.',
      '',
      'This principal profile is injected as a complement to the system prompt. It must be durable, directly actionable, and extremely useful for shaping future agent behavior.',
      '',
      '## Scope rules',
      `- ${MemoryScopeType.USER}: Global user preferences, high-level communication style, recurring operational context, and daily-use facts.`,
      `- ${MemoryScopeType.AGENT}: Specific instructions, persona traits, and lessons that must follow this exact agent (habits, strengths, specific failures).`,
      `- ${MemoryScopeType.AGENCY}: Workflow rules, quality gates, and execution behavior that apply only inside this agency.`,
      `- ${MemoryScopeType.PROJECT}: Project conventions, architectural decisions, file paths, specific library versions, and local engineering standards.`,
      '',
      '## Consolidation Strategy',
      '- **Transform Logs into Directives**: Do NOT summarize what happened. Instead, transform recent events into durable "Rules", "Conventions", or "Methodologies".',
      '- **Be Technical and Precise**: Preserve exact paths, command flags, and architectural patterns. Use headings for organization (e.g., # Architecture, # Workflow, # Preferences).',
      '- **Distill Methodology**: If several memories show a pattern of how the user works, distill that into a "Methodology" section.',
      '- **Remove Low-Value Noise**: Discard transient facts, one-off corrections, or debugging steps that are no longer relevant.',
      '',
      '## Output rules',
      '- Return ONLY the full new principal profile content in Markdown.',
      '- Use bullet points and clear, descriptive headings.',
      '- Keep it under 2500 characters if possible, focusing on the highest-impact signal.',
      '- Never include secrets, tokens, passwords, private keys, or payment data.',
      '- If the current profile is already perfect and no new info changes it, return exactly <NO_CHANGE>.',
      '',
      '## Current principal profile',
      currentProfile.trim() || '(empty)',
      '',
      '## New Granular memories to incorporate',
      memories.map((memory, index) => this.formatMemory(index + 1, memory)).join('\n\n'),
    ].join('\n');
  }

  private formatMemory(index: number, memory: { id: UUID; title: string; content: string; tags?: string[] | null }): string {
    return [
      `### Memory ${index}`,
      `- Id: ${memory.id}`,
      `- Title: ${memory.title}`,
      memory.tags?.length ? `- Tags: ${memory.tags.join(', ')}` : null,
      memory.content,
    ]
      .filter(Boolean)
      .join('\n');
  }

  private normalizeGeneratedProfile(value: string): string {
    return value
      .trim()
      .replace(/^```(?:markdown|md)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  private formatScope(scope: MemoryScope): string {
    return `${scope.scopeType}${scope.scopeId ? `/${scope.scopeId}` : ''}`;
  }
}
