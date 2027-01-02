import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectLinkContract } from '@/server/lilka/agents/domain/contracts/project-link.contract';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { CopyAgentToProjectUseCase } from '@/server/lilka/agents/domain/use-cases/copy-agent-to-project.use-case';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { resolveUniqueResourceName } from '@/server/shared/domain/resource-name-uniqueness';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { mapConversationProcessingReferences } from '@/server/shared/portable/conversation-processing.schema';
import { ConversationProcessingPolicySchema } from '@/server/shared/types/conversation-processing';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectAgencyLinkContract } from '../contracts/project-agency-link.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class CopyAgencyToProjectUseCase {
  private static readonly pendingCopies = new Map<string, Promise<AgencyEntity>>();

  constructor(
    @InjectPinoLogger(CopyAgencyToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly agencyFinalStepService: AgencyFinalStepService,
    private readonly copyAgentToProject: CopyAgentToProjectUseCase,
    private readonly agentRepository: AgentRepository,
    @Optional()
    @Inject(ProjectAgencyLinkContract)
    private readonly projectAgencyLinkContract?: ProjectAgencyLinkContract,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectAgentLinkContract?: ProjectLinkContract,
    @Optional() private readonly copyRefs?: HarnessRefResolverService,
    @Optional() private readonly projectRepository?: ProjectRepository,
  ) {}

  async execute(agencyId: UUID, targetProjectId: UUID): Promise<AgencyEntity> {
    const key = `${targetProjectId}:agency:${agencyId}`;
    const pending = CopyAgencyToProjectUseCase.pendingCopies.get(key);
    if (pending) return pending;
    const operation = this.copyOnce(agencyId, targetProjectId).finally(() => CopyAgencyToProjectUseCase.pendingCopies.delete(key));
    CopyAgencyToProjectUseCase.pendingCopies.set(key, operation);
    return operation;
  }

  private async copyOnce(agencyId: UUID, targetProjectId: UUID): Promise<AgencyEntity> {
    const createdAgencyIds = new Set<UUID>();
    const createdAgentIds = new Set<UUID>();
    try {
      return await this.copyAggregate(agencyId, targetProjectId, new Map(), new Map(), createdAgencyIds, createdAgentIds);
    } catch (error) {
      // Compensate dependencies created before a later graph/version/link failure.
      // Deletes are best-effort because nested copies may already have cleaned up.
      for (const createdAgencyId of [...createdAgencyIds].reverse()) {
        await this.projectAgencyLinkContract?.unlinkAgencyFromAllProjects(createdAgencyId).catch(() => undefined);
        await this.agencyRepository.delete(createdAgencyId).catch(() => undefined);
      }
      for (const createdAgentId of createdAgentIds) await this.copyAgentToProject.rollbackCopy(createdAgentId).catch(() => undefined);
      throw error;
    }
  }

  private async copyAggregate(
    agencyId: UUID,
    targetProjectId: UUID,
    agencyIdMap: Map<UUID, UUID>,
    agentIdMap: Map<UUID, UUID>,
    createdAgencyIds: Set<UUID>,
    createdAgentIds: Set<UUID>,
  ): Promise<AgencyEntity> {
    this.logger.info(`Copying agency ${agencyId} to project ${targetProjectId}`);

    const source = await this.agencyRepository.findById(agencyId);

    if (source.projectId === targetProjectId) {
      if (this.projectAgencyLinkContract) {
        await this.projectAgencyLinkContract.linkAgencyToProject(targetProjectId, source.id as UUID);
      }
      return source;
    }

    const existingCopyId = agencyIdMap.get(source.id);
    if (existingCopyId) return this.agencyRepository.findById(existingCopyId);

    const lineageRef = `copy-agency:${agencyId}`;
    const persistedCopyId = await this.copyRefs?.resolveLocalId(targetProjectId, lineageRef);
    if (persistedCopyId) {
      try {
        const existing = await this.agencyRepository.findById(persistedCopyId as UUID);
        if (existing.projectId === targetProjectId) {
          agencyIdMap.set(source.id, existing.id);
          return existing;
        }
      } catch {
        // A stale lineage is repaired by the successful aggregate copy below.
      }
    }

    let reservationToken: string | null = null;
    if (this.copyRefs) {
      const reservation = await this.copyRefs.reserveCopy(targetProjectId, 'agency', lineageRef);
      reservationToken = reservation.ownerToken;
      if (!reservationToken) {
        const resolvedId = reservation.localId ?? (await this.copyRefs.waitForCopy(targetProjectId, lineageRef));
        if (!resolvedId) throw new ConflictException(`Timed out waiting for concurrent agency copy ${agencyId}`);
        const existing = await this.agencyRepository.findById(resolvedId as UUID);
        agencyIdMap.set(source.id, existing.id);
        return existing;
      }
    }

    const sourceSteps = source.steps ?? [];
    const sourceStepIds = new Set(sourceSteps.map((step) => step.id));
    for (const step of sourceSteps) {
      if (step.parentId && !sourceStepIds.has(step.parentId)) {
        throw new ConflictException(`Agency copy is incomplete: step ${step.id} has an external parent ${step.parentId}`);
      }
      const externalNextStepId = (step.allowedNextStepIds ?? []).find((id) => !sourceStepIds.has(id as UUID));
      if (externalNextStepId) {
        throw new ConflictException(`Agency copy is incomplete: step ${step.id} routes to external step ${externalNextStepId}`);
      }
    }

    let copy: AgencyEntity;
    try {
      const targetAgencies = await this.agencyRepository.findByProjectId(targetProjectId);
      const targetProject = await this.projectRepository?.findById(targetProjectId);
      const uniqueName = resolveUniqueResourceName(source.name, targetAgencies, { projectName: targetProject?.name });
      copy = await this.agencyRepository.create({
        name: uniqueName,
        description: source.description,
        outputPath: source.outputPath,
        outputFormat: source.outputFormat,
        projectId: targetProjectId,
      });
    } catch (error) {
      if (reservationToken) await this.copyRefs?.releaseCopy(targetProjectId, lineageRef, reservationToken);
      throw error;
    }
    agencyIdMap.set(source.id, copy.id);
    createdAgencyIds.add(copy.id);

    try {
      const processAgents = source.conversationProcessing
        ? [
            source.conversationProcessing.decisionAgentId,
            source.conversationProcessing.draftingAgentId,
            ...source.conversationProcessing.routes.filter((route) => route.destination === 'instruction').map((route) => route.targetId),
          ].filter((id): id is UUID => Boolean(id))
        : [];
      for (const sourceAgentId of new Set([...sourceSteps.flatMap((step) => (step.agentId ? [step.agentId] : [])), ...processAgents])) {
        const agent = await this.agentRepository.findAgentById(sourceAgentId);
        if (agent.scopeProjectId === targetProjectId) {
          await this.projectAgentLinkContract?.linkAgentToProject(targetProjectId, sourceAgentId);
          agentIdMap.set(sourceAgentId, sourceAgentId);
        } else if (agent.type === AgentType.ACP_DIRECT || Boolean(agent.managedAcpProviderId)) {
          // Global ACP_DIRECT harnesses are available in every project; reuse directly without cloning.
          agentIdMap.set(sourceAgentId, sourceAgentId);
        } else {
          const agentCopy = await this.copyAgentToProject.execute(sourceAgentId, targetProjectId);
          agentIdMap.set(sourceAgentId, agentCopy.id);
          createdAgentIds.add(agentCopy.id);
        }
      }
      for (const sourceSubAgencyId of new Set(sourceSteps.flatMap((step) => (step.subAgencyId ? [step.subAgencyId] : [])))) {
        if (!agencyIdMap.has(sourceSubAgencyId)) {
          const subAgency = await this.agencyRepository.findById(sourceSubAgencyId);
          if (subAgency.projectId === targetProjectId) {
            await this.projectAgencyLinkContract?.linkAgencyToProject(targetProjectId, sourceSubAgencyId);
            agencyIdMap.set(sourceSubAgencyId, sourceSubAgencyId);
          } else await this.copyAggregate(sourceSubAgencyId, targetProjectId, agencyIdMap, agentIdMap, createdAgencyIds, createdAgentIds);
        }
      }
      // Clone steps, mapping old step IDs to new ones. Terminals are owned by
      // AgencyFinalStepService and source duplicates intentionally converge.
      const stepIdMap = new Map<UUID, UUID>();
      const terminals = await this.agencyFinalStepService.ensureTerminalSteps(copy.id);
      for (const step of sourceSteps) {
        const terminalKind = this.agencyFinalStepService.classifyTerminalStep(step);
        if (terminalKind === 'final') stepIdMap.set(step.id, terminals.finalStep.id);
        else if (terminalKind === 'fail') stepIdMap.set(step.id, terminals.failStep.id);
      }

      const sortedSteps = sourceSteps;

      // First pass: create steps without parent references
      for (const step of sortedSteps) {
        if (this.agencyFinalStepService.classifyTerminalStep(step)) continue;
        if (step.parentId) continue; // Skip children, they will be created with their parent

        const newStep = await this.createStepUseCase.execute({
          agencyId: copy.id,
          name: step.name,
          curationStage: step.curationStage ?? null,
          description: step.description ?? undefined,
          agentId: step.agentId ? agentIdMap.get(step.agentId) : undefined,
          subAgencyId: step.subAgencyId ? agencyIdMap.get(step.subAgencyId) : undefined,
          maxRetries: step.maxRetries,
          stationConfig: step.stationConfig,
          numberOfReexecutions: step.numberOfReexecutions ?? undefined,
          stepKind: step.stepKind,
        });
        stepIdMap.set(step.id, newStep.id);
      }

      // Second pass: create child steps (parallel children)
      for (const step of sortedSteps) {
        if (this.agencyFinalStepService.classifyTerminalStep(step)) continue;
        if (!step.parentId) continue;

        const newParentId = stepIdMap.get(step.parentId);
        if (!newParentId) {
          throw new ConflictException(`Agency copy is incomplete: parent ${step.parentId} was not copied`);
        }

        const newStep = await this.createStepUseCase.execute({
          agencyId: copy.id,
          name: step.name,
          curationStage: step.curationStage ?? null,
          description: step.description ?? undefined,
          agentId: step.agentId ? agentIdMap.get(step.agentId) : undefined,
          subAgencyId: step.subAgencyId ? agencyIdMap.get(step.subAgencyId) : undefined,
          parentId: newParentId,
          maxRetries: step.maxRetries,
          stationConfig: step.stationConfig,
          numberOfReexecutions: step.numberOfReexecutions ?? undefined,
          stepKind: step.stepKind,
        });
        stepIdMap.set(step.id, newStep.id);
      }

      // Third pass: update allowedNextStepIds with new IDs
      for (const step of sortedSteps) {
        if (!step.allowedNextStepIds || step.allowedNextStepIds.length === 0) continue;

        const newStepId = stepIdMap.get(step.id);
        if (!newStepId) continue;

        const mappedNextIds = step.allowedNextStepIds.map((oldId) => stepIdMap.get(oldId as UUID)).filter((id): id is UUID => Boolean(id));

        if (mappedNextIds.length !== step.allowedNextStepIds.length) {
          throw new ConflictException(`Agency copy is incomplete: not all routes from step ${step.id} were copied`);
        }

        if (mappedNextIds.length > 0) {
          await this.updateStepUseCase.execute({
            id: newStepId,
            allowedNextStepIds: [...new Set(mappedNextIds)],
          });
        }
      }

      const processing = await mapConversationProcessingReferences(source.conversationProcessing, async (kind, id) =>
        kind === 'agent' ? (agentIdMap.get(id as UUID) ?? null) : null,
      );
      await this.agencyRepository.update(copy.id, {
        ...(processing ? { conversationProcessing: ConversationProcessingPolicySchema.parse({ ...processing, enabled: false }) } : {}),
        entryStepId: source.entryStepId ? (stepIdMap.get(source.entryStepId) ?? null) : null,
      });

      this.logger.info(`Agency ${agencyId} copied to project ${targetProjectId} as ${copy.id}`);

      if (this.projectAgencyLinkContract) {
        await this.projectAgencyLinkContract.linkAgencyToProject(targetProjectId, copy.id as UUID);
      }

      await this.copyRefs?.registerMapping({
        projectId: targetProjectId,
        entityType: 'agency',
        harnessRef: lineageRef,
        localId: copy.id,
        remoteRef: agencyId,
      });

      return await this.agencyRepository.findById(copy.id);
    } catch (error) {
      // Repository cascade removes partially cloned steps. This gives the
      // non-transactional boundary an atomic observable outcome.
      await this.projectAgencyLinkContract?.unlinkAgencyFromAllProjects(copy.id).catch(() => undefined);
      await this.agencyRepository.delete(copy.id);
      createdAgencyIds.delete(copy.id);
      agencyIdMap.delete(source.id);
      if (reservationToken) await this.copyRefs?.releaseCopy(targetProjectId, lineageRef, reservationToken);
      throw error;
    }
  }
}
