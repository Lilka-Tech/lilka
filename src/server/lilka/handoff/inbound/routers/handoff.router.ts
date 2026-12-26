import { BadRequestException, Inject, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import {
  HandoffConfigPatchSchema,
  HandoffConfigSchema,
  HandoffOutputModeSchema,
  HandoffPlaybookInputSchema,
  HandoffPlaybookStepSchema,
  HandoffSessionStatusSchema,
  HandoffTopologySummarySchema,
} from '@/shared/models/handoff.schema';
import { HandoffConfigService } from '../../application/services/handoff-config.service';
import { HandoffPlaybookService } from '../../application/services/handoff-playbook.service';
import { HandoffSessionService } from '../../application/services/handoff-session.service';
import type { HandoffSessionEntity } from '../../domain/entities/handoff-session.entity';
import { HandoffRepository } from '../../domain/repositories/handoff.repository';

const UpdateHandoffConfigInputSchema = HandoffConfigPatchSchema;

const DesktopHealthProbeOutputSchema = z.object({
  ok: z.boolean(),
  mode: z.enum(['registered_mcp', 'managed_stdio', 'unconfigured']),
  pid: z.number().nullable(),
  appCount: z.number().int().nonnegative(),
  tools: z.array(z.string()),
  error: z.string().optional(),
});

const HandoffSessionSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  topologyId: z.string(),
  activePieces: z.array(z.string()),
  outputMode: z.string(),
  status: z.string(),
  turnCount: z.number().int(),
  actionCount: z.number().int(),
  transcriptSummary: z.string(),
  timelineJson: z.string(),
  startedAt: z.date(),
  endedAt: z.date().nullable(),
});

const HandoffPlaybookOutputSchema = z.object({
  id: z.string(),
  bundleId: z.string(),
  appName: z.string(),
  intentTitle: z.string(),
  keywords: z.array(z.string()),
  steps: z.array(HandoffPlaybookStepSchema),
  source: z.enum(['builtin', 'learned', 'user']),
  successCount: z.number().int(),
  lastUsedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const ActiveSessionOutputSchema = z.object({
  sessionId: z.string(),
  status: HandoffSessionStatusSchema,
  outputMode: HandoffOutputModeSchema,
  topology: HandoffTopologySummarySchema,
  managedMcpPid: z.number().nullable(),
  turnCount: z.number().int(),
  actionCount: z.number().int(),
  activeApp: z.object({ bundleId: z.string(), appName: z.string(), pid: z.number() }).nullable(),
});

const ListSessionsInputSchema = z.object({ limit: z.number().int().min(1).max(200).optional() }).optional();
const ListPlaybooksInputSchema = z.object({ bundleId: z.string().trim().max(200).optional() }).optional();
const IdInputSchema = z.object({ id: UuidSchema });

const StartSessionInputSchema = z
  .object({
    outputMode: HandoffOutputModeSchema.optional(),
    title: z.string().trim().max(200).optional(),
    activeApp: z.object({ bundleId: z.string(), appName: z.string(), pid: z.number() }).nullable().optional(),
  })
  .optional();

function toSessionDto(entity: HandoffSessionEntity) {
  let activePieces: string[] = [];
  try {
    const parsed = JSON.parse(entity.activePiecesJson);
    if (Array.isArray(parsed)) activePieces = parsed.map(String);
  } catch {
    activePieces = [];
  }
  return {
    id: entity.id,
    title: entity.title,
    topologyId: entity.topologyId,
    activePieces,
    outputMode: entity.outputMode,
    status: entity.status,
    turnCount: entity.turnCount,
    actionCount: entity.actionCount,
    transcriptSummary: entity.transcriptSummary,
    timelineJson: entity.timelineJson,
    startedAt: entity.startedAt,
    endedAt: entity.endedAt ?? null,
  };
}

function rethrowTrpcError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}

@Router()
export class HandoffRouter {
  constructor(
    @Inject(HandoffConfigService) private readonly configService: HandoffConfigService,
    @Inject(HandoffRepository) private readonly repository: HandoffRepository,
    @Inject(HandoffPlaybookService) private readonly playbooks: HandoffPlaybookService,
    @Inject(HandoffSessionService) private readonly sessions: HandoffSessionService,
  ) {}

  @Query({ output: HandoffConfigSchema })
  getConfig() {
    return this.configService.getConfig();
  }

  @Mutation({ input: UpdateHandoffConfigInputSchema, output: HandoffConfigSchema })
  async updateConfig(@Input() input: z.infer<typeof UpdateHandoffConfigInputSchema>) {
    try {
      return await this.configService.updateConfig(input);
    } catch (error) {
      rethrowTrpcError(error);
    }
  }

  @Query({ output: HandoffTopologySummarySchema })
  previewTopology() {
    return this.sessions.previewTopology();
  }

  @Mutation({ output: DesktopHealthProbeOutputSchema })
  probeDesktopControl() {
    return this.sessions.probeDesktopControl();
  }

  @Query({ input: ListSessionsInputSchema, output: z.array(HandoffSessionSummarySchema) })
  async listSessions(@Input() input?: { limit?: number }) {
    const entities = await this.repository.listSessions(input?.limit ?? 50);
    return entities.map(toSessionDto);
  }

  @Query({ input: IdInputSchema, output: HandoffSessionSummarySchema.nullable() })
  async getSession(@Input() input: { id: string }) {
    const entity = await this.repository.findSessionById(input.id);
    return entity ? toSessionDto(entity) : null;
  }

  @Mutation({ input: IdInputSchema, output: z.object({ deleted: z.boolean() }) })
  async deleteSession(@Input() input: { id: string }) {
    return { deleted: await this.repository.deleteSession(input.id) };
  }

  @Query({ input: ListPlaybooksInputSchema, output: z.array(HandoffPlaybookOutputSchema) })
  listPlaybooks(@Input() input?: { bundleId?: string }) {
    return this.playbooks.listPlaybooks(input?.bundleId);
  }

  @Mutation({ input: HandoffPlaybookInputSchema, output: HandoffPlaybookOutputSchema })
  async upsertPlaybook(@Input() input: z.infer<typeof HandoffPlaybookInputSchema>) {
    try {
      return await this.playbooks.upsertPlaybook(input);
    } catch (error) {
      rethrowTrpcError(error);
    }
  }

  @Mutation({ input: IdInputSchema, output: z.object({ deleted: z.boolean() }) })
  async deletePlaybook(@Input() input: { id: string }) {
    return { deleted: await this.playbooks.deletePlaybook(input.id) };
  }

  @Mutation({ input: StartSessionInputSchema, output: ActiveSessionOutputSchema })
  async startSession(@Input() input?: z.infer<typeof StartSessionInputSchema>) {
    try {
      return await this.sessions.start({
        outputMode: input?.outputMode,
        title: input?.title,
        activeApp: input?.activeApp ?? null,
      });
    } catch (error) {
      rethrowTrpcError(error);
    }
  }

  @Mutation({ output: z.object({ stopped: z.boolean(), sessionId: z.string().nullable() }) })
  stopSession() {
    return this.sessions.stop();
  }
}
