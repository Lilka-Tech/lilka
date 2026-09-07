import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';
import type { MemoryContextBundle, MemoryScopeContext } from './memory-context.types';
import { ScopedMemoryMcpGateway } from './scoped-memory-mcp-gateway.service';

export type BuildMemoryContextInput = { userProfileId?: string | null; projectId?: string | null; conversationId?: string | null; query?: string };

@Injectable()
export class MemoryContextService {
  constructor(
    private readonly gateway: ScopedMemoryMcpGateway,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @Optional() @InjectPinoLogger(MemoryContextService.name) private readonly logger?: PinoLogger,
  ) {}

  async build(input: BuildMemoryContextInput): Promise<MemoryContextBundle> {
    const [userMemory, projectMemory] = await Promise.all([
      input.userProfileId ? this.buildScope(MemoryScopeType.USER, input.userProfileId, input.query ?? '') : undefined,
      input.projectId ? this.buildProjectScope(input.projectId, input.query ?? '') : undefined,
    ]);
    return { ...(userMemory ? { userMemory } : {}), ...(projectMemory ? { projectMemory } : {}) };
  }

  private async buildProjectScope(projectId: string, query: string): Promise<MemoryScopeContext | undefined> {
    const project = await this.projects.findOne({ where: { id: projectId as never } });
    if (!project?.localFolderPath) return undefined;
    return this.buildScope(MemoryScopeType.PROJECT, projectId, query, project);
  }

  private async buildScope(scopeType: MemoryScopeType, scopeId: string, query: string, project?: ProjectEntity): Promise<MemoryScopeContext | undefined> {
    try {
      const scope = { type: scopeType === MemoryScopeType.USER ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT, id: scopeId } as const;
      if (!await this.gateway.hasStore({ backend: MemoryBackendKind.OPERATIONAL, scope, project })) return undefined;
      const [briefing, relevant] = await Promise.all([
        this.gateway.callTool({
          backend: MemoryBackendKind.OPERATIONAL,
          scope,
          project,
          access: ['read'],
          name: 'memory_briefing',
          args: { recent_pages_limit: 10 },
        }),
        query.trim()
          ? this.gateway.callTool({ backend: MemoryBackendKind.OPERATIONAL, scope, project, access: ['read'], name: 'memory_query', args: { query, limit: 6 } })
          : null,
      ]);
      const briefingText = this.textContent(briefing);
      const relevantText = this.textContent(relevant);
      if (!briefingText && !relevantText) return undefined;
      return {
        scopeType,
        scopeId,
        ...(briefingText ? { profile: { id: `ai-memory:${scopeId}:briefing`, version: 1, content: briefingText } } : {}),
        entries: relevantText ? [{ id: `ai-memory:${scopeId}:query`, title: 'Relevant operational memory', content: relevantText }] : [],
      };
    } catch (error) {
      this.logger?.warn?.(
        { scopeType, scopeId, error: error instanceof Error ? error.message : String(error) },
        'Operational memory context unavailable; continuing without injected memory',
      );
      return undefined;
    }
  }

  private withoutRecordIds(text: string): string {
    const strip = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(strip);
      if (value && typeof value === 'object')
        return Object.fromEntries(
          Object.entries(value)
            .filter(([key]) => key !== 'id')
            .map(([key, item]) => [key, strip(item)]),
        );
      return value;
    };
    try {
      return JSON.stringify(strip(JSON.parse(text)));
    } catch {
      return text;
    }
  }

  private textContent(value: unknown): string {
    if (!Array.isArray(value)) return '';
    return value
      .filter((part): part is { type: 'text'; text: string } =>
        Boolean(part && typeof part === 'object' && (part as { type?: unknown }).type === 'text' && typeof (part as { text?: unknown }).text === 'string'),
      )
      .map((part) => this.withoutRecordIds(part.text.trim()))
      .filter(Boolean)
      .join('\n')
      .slice(0, 12_000);
  }
}
