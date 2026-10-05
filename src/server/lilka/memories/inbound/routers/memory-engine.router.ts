import { ConflictException, Inject } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { MemoryEngineEvolutionService } from '@/server/lilka/improvements/domain/services/memory-engine-evolution.service';
import { MemoryCandidateService } from '../../domain/services/memory-candidate.service';
import { MemoryDomainService } from '../../domain/services/memory-domain.service';
import { MemoryEngineAccessService } from '../../domain/services/memory-engine-access.service';
import { MemoryEngineMigrationService } from '../../domain/services/memory-engine-migration.service';
import { MemoryEngineStoreService } from '../../domain/services/memory-engine-store.service';
import { NativeMemoryProjectionService } from '../../domain/services/native-memory-projection.service';
import {
  EngineCandidateResolveSchema,
  EngineCandidateSchema,
  EngineCandidatesInputSchema,
  EngineCandidatesSchema,
  EngineConfigurationUpdateSchema,
  EngineCreateDraftSchema,
  EngineDomainInputSchema,
  EngineDomainSchema,
  EngineDraftIdSchema,
  EngineDraftSchema,
  EngineEffectiveSchema,
  EngineEvaluationSchema,
  EngineMigrationInputSchema,
  EngineMigrationPreviewSchema,
  EngineProjectionResolveSchema,
  EngineProjectionStatusSchema,
  EngineRevisionSchema,
  EngineRollbackSchema,
  EngineTargetSchema,
  EngineUpdateDraftSchema,
} from '../dtos/memory-engine.dto';

type Target = z.infer<typeof EngineTargetSchema>;
@Router()
export class MemoryEngineRouter {
  constructor(
    @Inject(MemoryEngineAccessService) private readonly access: MemoryEngineAccessService,
    @Inject(MemoryEngineStoreService) private readonly engines: MemoryEngineStoreService,
    @Inject(MemoryCandidateService) private readonly candidates: MemoryCandidateService,
    @Inject(MemoryDomainService) private readonly domains: MemoryDomainService,
    @Inject(MemoryEngineMigrationService) private readonly migration: MemoryEngineMigrationService,
    @Inject(NativeMemoryProjectionService) private readonly projection: NativeMemoryProjectionService,
    @Inject(ModuleRef) private readonly modules: ModuleRef,
  ) {}
  private async checked<T>(
    input: Target,
    write: boolean | 'suggest',
    operation: (target: Awaited<ReturnType<MemoryEngineAccessService['resolve']>>, authorize: () => Promise<void>) => Promise<T>,
  ) {
    const target = await this.access.resolve(input, write);
    const assertion = {
      ...input,
      expectedPrincipal: input.expectedPrincipal ?? target.principalId,
    };
    const current = await this.access.resolve(assertion, write);
    if (current.scope.id !== target.scope.id) throw new ConflictException('Memory engine scope changed');
    const authorize = async () => {
      const current = await this.access.resolve(assertion, write);
      if (current.scope.id !== target.scope.id) throw new ConflictException('Memory engine scope changed');
    };
    const result = await operation(target, authorize);
    await this.access.resolve(assertion, write);
    return result;
  }
  @Query({ input: EngineTargetSchema, output: EngineEffectiveSchema })
  readEngine(@Input() input: Target) {
    return this.checked(input, false, (target) => this.engines.read(target));
  }
  @Query({ input: EngineTargetSchema, output: z.array(EngineRevisionSchema) })
  listEngineRevisions(@Input() input: Target) {
    return this.checked(input, false, (target) => this.engines.listRevisions(target));
  }
  @Mutation({ input: EngineRollbackSchema, output: EngineDraftSchema })
  createEngineRollbackDraft(@Input() input: z.infer<typeof EngineRollbackSchema>) {
    return this.checked(input, 'suggest', (target) =>
      this.modules.get(MemoryEngineEvolutionService, { strict: false }).createRollbackDraft(target, input.revisionId),
    );
  }
  @Query({ input: EngineTargetSchema, output: z.array(EngineDraftSchema) })
  listEngineDrafts(@Input() input: Target) {
    return this.checked(input, false, (target) => this.engines.listDrafts(target));
  }
  @Query({ input: EngineDraftIdSchema, output: z.array(EngineEvaluationSchema) })
  listEngineEvaluations(@Input() input: z.infer<typeof EngineDraftIdSchema>) {
    return this.checked(input, false, (target) => this.engines.listEvaluations(target, input.draftId));
  }
  @Mutation({ input: EngineCreateDraftSchema, output: EngineDraftSchema })
  createEngineDraft(@Input() input: z.infer<typeof EngineCreateDraftSchema>) {
    return this.checked(input, 'suggest', (target, authorize) => this.engines.createDraft(target, { ...input, authorize }));
  }
  @Mutation({ input: EngineUpdateDraftSchema, output: EngineDraftSchema })
  updateEngineDraft(@Input() input: z.infer<typeof EngineUpdateDraftSchema>) {
    return this.checked(input, 'suggest', (target, authorize) => this.engines.updateDraft(target, { ...input, authorize }));
  }
  @Mutation({ input: EngineConfigurationUpdateSchema, output: EngineEffectiveSchema })
  configureEngine(@Input() input: z.infer<typeof EngineConfigurationUpdateSchema>) {
    return this.checked(input, true, (target, authorize) => this.engines.configure(target, { ...input, authorize }));
  }
  @Mutation({ input: EngineDraftIdSchema, output: EngineEvaluationSchema })
  evaluateEngineDraft(@Input() input: z.infer<typeof EngineDraftIdSchema>) {
    return this.checked(input, 'suggest', (target) => this.modules.get(MemoryEngineEvolutionService, { strict: false }).evaluate(target, input.draftId));
  }
  @Mutation({ input: EngineDraftIdSchema, output: z.object({ id: z.string(), status: z.string(), title: z.string() }) })
  proposeEngineActivation(@Input() input: z.infer<typeof EngineDraftIdSchema>) {
    return this.checked(input, 'suggest', (target) =>
      this.modules.get(MemoryEngineEvolutionService, { strict: false }).proposeActivation(target, input.draftId, { source: 'human' }),
    );
  }
  @Query({ input: EngineCandidatesInputSchema, output: EngineCandidatesSchema })
  listEngineCandidates(@Input() input: z.infer<typeof EngineCandidatesInputSchema>) {
    return this.checked(input, false, (target) => this.candidates.list(target, input));
  }
  @Mutation({ input: EngineCandidateResolveSchema, output: EngineCandidateSchema })
  resolveEngineCandidate(@Input() input: z.infer<typeof EngineCandidateResolveSchema>) {
    return this.checked(input, true, (target) => this.candidates.resolve(target, input));
  }
  @Query({ input: EngineTargetSchema, output: z.array(EngineDomainSchema) })
  listMemoryDomains(@Input() input: Target) {
    return this.checked(input, false, (target) => this.domains.list(target));
  }
  @Mutation({ input: EngineDomainInputSchema, output: EngineDomainSchema })
  saveMemoryDomain(@Input() input: z.infer<typeof EngineDomainInputSchema>) {
    return this.checked(input, true, (target) =>
      this.domains.save(target, { id: input.id, name: input.name, skillIds: input.skillIds, expectedRevision: input.expectedRevision }),
    );
  }
  @Query({ input: EngineTargetSchema, output: EngineMigrationPreviewSchema })
  previewEngineMigration(@Input() input: Target) {
    return this.checked(input, false, (target) => this.migration.preview(target));
  }
  @Mutation({ input: EngineMigrationInputSchema, output: EngineMigrationPreviewSchema })
  migrateEngineConfiguration(@Input() input: z.infer<typeof EngineMigrationInputSchema>) {
    return this.checked(input, true, (target, authorize) => this.migration.migrate(target, { ...input, authorize }));
  }
  @Query({ input: EngineTargetSchema, output: EngineProjectionStatusSchema })
  engineSyncStatus(@Input() input: Target) {
    return this.checked(input, false, (target) => this.projection.engineStatus(target));
  }
  @Mutation({ input: EngineTargetSchema, output: EngineProjectionStatusSchema })
  syncEngine(@Input() input: Target) {
    return this.checked(input, true, async (target) => {
      await this.projection.reconcile(target);
      return this.projection.engineStatus(target);
    });
  }
  @Mutation({ input: EngineProjectionResolveSchema, output: EngineProjectionStatusSchema })
  resolveEngineConflict(@Input() input: z.infer<typeof EngineProjectionResolveSchema>) {
    return this.checked(input, true, (target) => this.projection.resolveEngineConflict(target, input));
  }
}
