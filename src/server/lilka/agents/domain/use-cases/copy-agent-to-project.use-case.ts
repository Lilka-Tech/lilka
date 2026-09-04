import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class CopyAgentToProjectUseCase {
  private static readonly pendingCopies = new Map<string, Promise<AgentEntity>>();

  constructor(
    @InjectPinoLogger(CopyAgentToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectLink?: ProjectLinkContract,
    @Optional() private readonly copyRefs?: HarnessRefResolverService,
    @Optional() private readonly projectRepository?: ProjectRepository,
  ) {}

  async execute(agentId: UUID, targetProjectId: UUID): Promise<AgentEntity> {
    const key = `${targetProjectId}:agent:${agentId}`;
    const pending = CopyAgentToProjectUseCase.pendingCopies.get(key);
    if (pending) return pending;
    const operation = this.copyOnce(agentId, targetProjectId).finally(() => CopyAgentToProjectUseCase.pendingCopies.delete(key));
    CopyAgentToProjectUseCase.pendingCopies.set(key, operation);
    return operation;
  }

  private async copyOnce(agentId: UUID, targetProjectId: UUID): Promise<AgentEntity> {
    this.logger.info(`Copying agent ${agentId} to project ${targetProjectId}`);

    const source = await this.agentRepository.findAgentById(agentId);

    if (source.scopeProjectId === targetProjectId) {
      throw new ConflictException(`Agent ${agentId} already belongs to project ${targetProjectId}`);
    }

    const lineageRef = `copy-agent:${agentId}`;
    const existingCopyId = await this.copyRefs?.resolveLocalId(targetProjectId, lineageRef);
    if (existingCopyId) {
      try {
        const existing = await this.agentRepository.findAgentById(existingCopyId as UUID);
        if (existing.scopeProjectId === targetProjectId) return existing;
      } catch {
        // A stale lineage is repaired by the successful copy below.
      }
    }

    let reservationToken: string | null = null;
    if (this.copyRefs) {
      const reservation = await this.copyRefs.reserveCopy(targetProjectId, 'agent', lineageRef);
      reservationToken = reservation.ownerToken;
      if (!reservationToken) {
        const resolvedId = reservation.localId ?? (await this.copyRefs.waitForCopy(targetProjectId, lineageRef));
        if (!resolvedId) throw new ConflictException(`Timed out waiting for concurrent agent copy ${agentId}`);
        return this.agentRepository.findAgentById(resolvedId as UUID);
      }
    }

    let copy: AgentEntity;
    try {
      const targetAgents = await this.agentRepository.findByProjectId(targetProjectId);
      const targetProject = await this.projectRepository?.findById(targetProjectId);
      const uniqueName = resolveUniqueResourceName(source.name, targetAgents, { projectName: targetProject?.name });
      copy = await this.agentRepository.createAgent({
        type: source.type,
        name: uniqueName,
        description: source.description,
        emoji: source.emoji,
        systemPrompt: source.systemPrompt,
        acpCommand: source.acpCommand,
        acpArgs: source.acpArgs,
        acpEnv: source.acpEnv,
        acpOptions: source.acpOptions,
        toolUseMode: source.toolUseMode,
        skillUseMode: source.skillUseMode,
        mcpUseMode: source.mcpUseMode,
        toolExecutionMode: source.toolExecutionMode,
        fallbackModelIds: source.fallbackModelIds,
        fallbackAcpProviderIds: source.fallbackAcpProviderIds,
        executionSequence: source.executionSequence,
        temperature: source.temperature,
        topP: source.topP,
        presencePenalty: source.presencePenalty,
        frequencyPenalty: source.frequencyPenalty,
        reasoningEffort: source.reasoningEffort,
        contextStrategy: source.contextStrategy,
        // Knowledge is project-owned. A copy never carries bindings across the project boundary.
        knowledgeLabIds: [],
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: targetProjectId,
        ...(source.model ? { model: { id: source.model.id } } : {}),
        ...(source.acpProvider ? { acpProvider: { id: source.acpProvider.id } } : {}),
        toolCallPermissions: source.toolCallPermissions?.map((p) => ({
          kind: p.kind,
          toolId: p.toolId,
          mcpId: p.mcpId,
          skillId: p.skillId,
        })),
      });
    } catch (error) {
      if (reservationToken) await this.copyRefs?.releaseCopy(targetProjectId, lineageRef, reservationToken);
      throw error;
    }

    this.logger.info(`Agent ${agentId} copied to project ${targetProjectId} as ${copy.id}`);

    try {
      await this.projectLink?.linkAgentToProject(targetProjectId, copy.id as UUID);
      await this.copyRefs?.registerMapping({
        projectId: targetProjectId,
        entityType: 'agent',
        harnessRef: lineageRef,
        localId: copy.id,
        remoteRef: agentId,
      });
      return copy;
    } catch (error) {
      // The repositories do not currently share an EntityManager. Compensate the
      // only externally observable partial state until that boundary is unified.
      await this.agentRepository.deleteAgent(copy.id);
      if (reservationToken) await this.copyRefs?.releaseCopy(targetProjectId, lineageRef, reservationToken);
      throw error;
    }
  }

  /** Compensation hook for aggregate copies that fail after this copy linked. */
  async rollbackCopy(agentId: UUID): Promise<void> {
    await this.projectLink?.unlinkAgentFromAllProjects(agentId).catch(() => undefined);
    await this.agentRepository.deleteAgent(agentId);
  }
}
