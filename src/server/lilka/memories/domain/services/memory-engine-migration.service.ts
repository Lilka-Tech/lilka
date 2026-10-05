import { createHash } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { type DataSource, In, IsNull } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import {
  MEMORY_EXTRACT_STEP_DESCRIPTION,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  MEMORY_REVIEW_STEP_DESCRIPTION,
} from '@/server/lilka/agencies/outbound/seed/system-agencies.seed';
import { OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { ResolveMemoryStoreInput } from '../memory-runtime.types';
import { MemoryEngineStoreService } from './memory-engine-store.service';
import { nativeMemoryScope } from './native-memory-store.service';

/** Inspect configuration only: never replays sources or rewrites custom/disabled hooks. */
@Injectable()
export class MemoryEngineMigrationService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(MemoryEngineStoreService) private readonly engines: MemoryEngineStoreService,
  ) {}
  private async initialize() {
    await this.db.query(
      'CREATE TABLE IF NOT EXISTS memory_engine_configuration_migrations (scope TEXT PRIMARY KEY, digest TEXT NOT NULL, decision TEXT NOT NULL, draft_id TEXT, created_at TEXT NOT NULL)',
    );
  }
  async preview(input: ResolveMemoryStoreInput) {
    await this.initialize();
    const scopedHooks = await this.db.getRepository(HookDefinitionEntity).find({
      where: { ownerType: input.scope.type, ownerId: input.scope.id },
      relations: { actions: true },
    });
    const referencedAgencies = scopedHooks.flatMap((hook) =>
      hook.actions.flatMap((action) =>
        action.config.kind === 'agency' && action.config.memoryScope && action.config.memoryScope !== 'none' ? [action.config.agency.id] : [],
      ),
    );
    // Match the canonical owner used by runtime: projectId takes precedence over portable originProjectId.
    const owners =
      input.scope.type === 'project'
        ? [{ projectId: input.scope.id as never }, { projectId: IsNull(), originProjectId: input.scope.id as never }]
        : [{ projectId: IsNull(), originProjectId: IsNull() }];
    const base = input.scope.type === 'project' ? { name: 'Memory Extraction' } : { id: '00000000-0000-4000-8000-000000000101' as never };
    const agencies = await this.db.getRepository(AgencyEntity).find({
      where: owners.flatMap((owner) => [{ ...owner, ...base }, ...(referencedAgencies.length ? [{ ...owner, id: In(referencedAgencies) }] : [])]),
      relations: { steps: { agent: { model: true } } },
    });
    const hooks = scopedHooks.filter(
      (hook) =>
        hook.migrationSource?.kind.endsWith('-memory-extraction-default') ||
        hook.actions.some((action) => {
          const config = action.config;
          return (
            'memoryScope' in config ||
            (config.kind === 'transform' && ['memory-extraction', 'user-memory', 'project-memory'].includes(config.transform.id)) ||
            (config.kind === 'agency' && agencies.some((agency) => agency.id === config.agency.id))
          );
        }),
    );
    const legacy = [...agencies]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((agency) => ({
        id: agency.id,
        name: agency.name,
        steps: [...agency.steps]
          .filter((step) => !isTerminalStepKind(step.stepKind))
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((step) => ({
            id: step.id,
            name: step.name,
            stage: step.curationStage ?? null,
            prompt: step.description ?? '',
            agentPrompt: step.agent?.systemPrompt ?? '',
            modelId: step.agent?.model?.id ?? null,
          })),
      }));
    const preservedHooks = [...hooks]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((hook) => ({
        id: hook.id,
        event: hook.event,
        enabled: hook.enabled,
        revision: hook.revision,
        actions: [...hook.actions]
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((action) => ({
            id: action.id,
            enabled: action.enabled,
            kind: action.kind,
            config: action.config,
          })),
      }));
    const digest = createHash('sha256').update(JSON.stringify({ legacy, preservedHooks })).digest('hex');
    const customized =
      hooks.some((hook) => hook.revision > 1 || !hook.migrationSource?.kind.endsWith('-memory-extraction-default')) ||
      legacy.some((agency) =>
        agency.steps.some(
          (step) =>
            ![MEMORY_EXTRACT_STEP_DESCRIPTION, MEMORY_REVIEW_STEP_DESCRIPTION, MEMORY_NOTIFICATION_STEP_DESCRIPTION].includes(step.prompt) ||
            (step.prompt === MEMORY_REVIEW_STEP_DESCRIPTION && step.stage !== 'classify') ||
            (step.prompt === MEMORY_EXTRACT_STEP_DESCRIPTION && step.stage !== 'operational') ||
            (step.prompt === MEMORY_NOTIFICATION_STEP_DESCRIPTION && step.stage !== 'summary') ||
            (step.agentPrompt && step.agentPrompt !== OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT),
        ),
      );
    const [checkpoint] = await this.db.query('SELECT * FROM memory_engine_configuration_migrations WHERE scope=?', [nativeMemoryScope(input)]);
    const matching = checkpoint?.digest === digest;
    const effective = await this.engines.read(input);
    const preservedDraft = matching && checkpoint.draft_id ? await this.engines.readDraft(input, checkpoint.draft_id) : null;
    const preservedActive = Boolean(preservedDraft && effective.revision.digest === preservedDraft.digest);
    return {
      digest,
      customized,
      pending: customized && (!matching || (checkpoint.decision === 'preserve' && !preservedActive)),
      agencies: legacy,
      hooks: preservedHooks,
      checkpoint: matching
        ? {
            decision: checkpoint.decision as 'defaults' | 'preserve',
            draftId: checkpoint.draft_id as string | null,
            createdAt: checkpoint.created_at as string,
          }
        : null,
      historyReplay: false as const,
    };
  }
  async migrate(
    input: ResolveMemoryStoreInput,
    options: {
      expectedDigest: string;
      decision: 'defaults' | 'preserve';
      agencyId?: string;
      authorize?: () => Promise<void>;
    },
  ) {
    const preview = await this.preview(input);
    if (preview.digest !== options.expectedDigest) throw new ConflictException('Legacy configuration changed; review the migration preview again');
    if (preview.checkpoint?.decision === options.decision) return preview;
    let draftId: string | null = null;
    if (options.decision === 'preserve' && preview.agencies.length) {
      const active = await this.engines.read(input);
      if (preview.agencies.length > 1 && !options.agencyId) throw new ConflictException('Choose which existing agency to preserve in this engine');
      const agency = preview.agencies.find((agency) => agency.id === (options.agencyId ?? preview.agencies[0].id));
      if (!agency) throw new ConflictException('Selected legacy agency is not available in this scope');
      const agencyId = agency.id;
      const document = structuredClone(active.revision.document);
      for (const stage of document.stages)
        if (stage.kind === 'extraction' || stage.kind === 'consolidation') {
          stage.options.agencyId = agencyId;
          const steps = agency.steps.filter((step) => (stage.kind === 'extraction' ? step.stage === 'classify' : step.stage === 'operational'));
          if (steps.length) stage.prompt = steps.map((step) => `${step.agentPrompt}\n\n${step.prompt}`).join('\n\n');
          stage.modelRef = steps.find((step) => step.modelId)?.modelId ?? null;
        }
      draftId = (
        await this.engines.createDraft(input, {
          document,
          name: 'Preserved memory configuration',
          requestKey: `migration:${nativeMemoryScope(input)}:${preview.digest}:preserve`,
          authorize: options.authorize,
        })
      ).id;
    }
    await runSerializedTransaction(this.db, async (manager) => {
      await options.authorize?.();
      await manager.query(
        'INSERT INTO memory_engine_configuration_migrations VALUES (?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET digest=excluded.digest,decision=excluded.decision,draft_id=excluded.draft_id,created_at=excluded.created_at',
        [nativeMemoryScope(input), preview.digest, options.decision, draftId, new Date().toISOString()],
      );
      await options.authorize?.();
    });
    return this.preview(input);
  }
}
