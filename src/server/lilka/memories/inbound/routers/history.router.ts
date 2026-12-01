import { BadRequestException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { HistoryService } from '../../domain/services/history.service';
import { HistoryCurationService } from '../../domain/services/history-curation.service';
import { HistoryRecoveryService } from '../../domain/services/history-recovery.service';
import { HistoryTriggerService } from '../../domain/services/history-trigger.service';
import {
  type ConfigureHistoryInput,
  ConfigureHistorySchema,
  HistoryJournalInputSchema,
  HistoryJournalOutputSchema,
  HistoryOverviewSchema,
  HistoryOverviewTargetSchema,
  HistorySourceIdSchema,
  HistoryStorageInputSchema,
  HistoryStorageUsageSchema,
  type HistoryTarget,
  HistoryTargetSchema,
  ReadHistoryResponseSchema,
  ReauthorizeHistoryBatchSchema,
  RunHistoryResponseSchema,
} from '../dtos/history.dto';

@Router()
export class HistoryRouter {
  constructor(
    private readonly history: HistoryService,
    private readonly curation: HistoryCurationService,
    private readonly triggers: HistoryTriggerService,
    private readonly recovery: HistoryRecoveryService,
  ) {}

  @Query({ output: z.array(z.object({ id: z.string().uuid(), name: z.string() })) })
  attributionProjects() {
    return this.history.attributionProjects();
  }

  @Query({ input: HistoryStorageInputSchema, output: HistoryStorageUsageSchema })
  async storageUsage(@Input() input: Record<string, never>) {
    HistoryStorageInputSchema.parse(input);
    return this.history.storageUsage();
  }

  @Query({ input: HistoryJournalInputSchema, output: HistoryJournalOutputSchema })
  async executionJournal(@Input() input: { batchId: string; projectId?: string; cursor?: { traceId: string; sequence: number } }) {
    try {
      return await this.history.executionJournal(input);
    } catch (error) {
      if (error instanceof BadRequestException) throw new TRPCError({ code: 'NOT_FOUND', message: 'Curation journal unavailable' });
      throw error;
    }
  }

  @Query({ input: HistoryOverviewTargetSchema, output: HistoryOverviewSchema })
  async overview(@Input() input: HistoryTarget & { offset?: number }) {
    const result = await this.history.overview(input.projectId, input.offset);
    return JSON.parse(JSON.stringify({ ...result, automation: await this.triggers.describe(input.projectId) }));
  }

  @Mutation({ input: ConfigureHistorySchema, output: HistoryOverviewSchema })
  async configure(@Input() input: ConfigureHistoryInput) {
    const current = await this.history.setting(input.projectId);
    const activatingCapture = !!input.policy?.enabled && !current.policy.enabled;
    const activatingChronicles = !!input.chroniclesEnabled && !current.chroniclesEnabled;
    if (input.chronicleModelId !== undefined) {
      if (input.chronicleModelId === null && (input.chroniclesEnabled ?? current.chroniclesEnabled))
        throw new BadRequestException('Disable Chronicles before removing its runtime binding');
      if (input.chronicleModelId) {
        const personal = input.projectId ? await this.history.setting() : current;
        const images =
          (input.chroniclesEnabled ?? current.chroniclesEnabled) &&
          personal.policy.enabled &&
          (!input.projectId || personal.rules.some((rule) => rule.authorized && rule.projectId === input.projectId));
        await this.curation.validateAgency(
          'chronicle',
          images,
          undefined,
          input.chronicleModelId,
          { type: current.scopeType, id: current.scopeId },
          current.principalId,
        );
      }
    }
    // A new link can add screenshots to an already enabled project Chronicle.
    // Validate before persisting the link, including links saved before capture activation.
    if (!input.projectId && (input.policy?.enabled || input.rules)) {
      const personal = await this.history.setting();
      if (input.policy?.enabled ?? personal.policy.enabled) {
        const previousProjects = new Set(personal.rules.filter((rule) => rule.authorized).map((rule) => rule.projectId));
        const projects = new Set((input.rules ?? personal.rules).filter((rule) => rule.authorized).map((rule) => rule.projectId));
        for (const projectId of projects) {
          if (!activatingCapture && previousProjects.has(projectId)) continue;
          const project = await this.history.setting(projectId);
          if (project.chroniclesEnabled)
            await this.curation.validateAgency('chronicle', true, undefined, project.chronicleModelId, { type: 'project', id: projectId });
        }
      }
    }
    if (activatingCapture || activatingChronicles) {
      if (!input.processingDisclosureAccepted) throw new BadRequestException('Accept processing of evidence by configured agency models before enabling');
      const personal = input.projectId ? await this.history.setting() : current;
      const historyEnabled = input.projectId ? personal.policy.enabled : (input.policy?.enabled ?? personal.policy.enabled);
      const chroniclesEnabled = input.chroniclesEnabled ?? current.chroniclesEnabled;
      const includesImages = historyEnabled && (!input.projectId || personal.rules.some((rule) => rule.authorized && rule.projectId === input.projectId));
      if (activatingCapture) await this.curation.validateCaptureActivation(current.principalId);
      if (chroniclesEnabled)
        await this.curation.validateAgency('chronicle', includesImages, undefined, input.chronicleModelId ?? current.chronicleModelId, {
          type: current.scopeType,
          id: current.scopeId,
        });
    }
    await this.history.configure(input, current.version, current.id);
    await this.triggers.sync();
    return this.overview(input);
  }

  @Mutation({ input: HistoryTargetSchema, output: RunHistoryResponseSchema })
  run(@Input() input: HistoryTarget) {
    return this.curation.run(input.projectId);
  }

  @Mutation({ input: HistorySourceIdSchema, output: RunHistoryResponseSchema })
  async retryBatch(@Input() input: { id: string }) {
    const target = await this.recovery.retry(input.id);
    if (target.reconciled) return { processed: 0 };
    return this.curation.run(target.projectId);
  }

  @Mutation({ input: ReauthorizeHistoryBatchSchema, output: RunHistoryResponseSchema })
  async reauthorizeBatch(@Input() input: { id: string; acknowledgeCurrentPolicy: true }) {
    const target = await this.recovery.reauthorizeUnstarted(input.id);
    return this.curation.run(target.projectId);
  }

  @Query({ input: HistorySourceIdSchema, output: ReadHistoryResponseSchema })
  async readSource(@Input() input: { id: string }) {
    const result = await this.history.readSource(input.id);
    return { state: result.source.state, text: result.content ? JSON.stringify(result.content, null, 2) : null, screenshot: result.screenshot };
  }
}
