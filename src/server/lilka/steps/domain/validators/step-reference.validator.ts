import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { isHumanGateStepKind } from '@/server/shared/constants/step-kind.constants';
import type { UUID } from '@/server/shared/types/uuid';
import { type StepCreateData, StepRepository, type StepUpdateData } from '../repositories/step.repository';

@Injectable()
export class StepReferenceValidator {
  constructor(
    @InjectPinoLogger(StepReferenceValidator.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly agentRepository: AgentRepository,
  ) {}

  async validateCreate(data: StepCreateData): Promise<StepCreateData> {
    const agency = await this.assertAgencyExists(data.agencyId, 'agencyId');
    await this.assertAgentExists(data.agentId, agency);
    await this.assertSubAgencyBelongsToProject(data.subAgencyId, agency);
    await this.assertStepReference(data.parentId, data.agencyId, 'parentId');
    await this.assertStepReference(data.returnStepId, data.agencyId, 'returnStepId');
    this.assertAggregatorRoutes({
      name: data.name,
      subAgencyId: data.subAgencyId,
      parentId: data.parentId,
      allowedNextStepIds: data.allowedNextStepIds ?? [],
      hasParallelChildren: false,
    });

    if (data.allowedNextStepIds) {
      for (const nextStepId of data.allowedNextStepIds) {
        await this.assertStepReference(nextStepId, data.agencyId, 'allowedNextStepIds', agency?.continuousLoop);
      }
    }
    if (data.stepKind === 'final' || data.stepKind === 'fail') {
      throw new BadRequestException('Terminal stations are managed by the line terminal-station service');
    }
    this.assertHumanGateConstraints({
      name: data.name,
      stepKind: data.stepKind,
      parentId: data.parentId,
      subAgencyId: data.subAgencyId,
      hasParallelChildren: false,
    });
    if (isHumanGateStepKind(data.stepKind)) {
      return { ...data, agentId: undefined };
    }
    return data;
  }

  async validateUpdate(data: StepUpdateData): Promise<StepUpdateData> {
    const existing = await this.stepRepository.findById(data.id);
    if (!existing) {
      throw new NotFoundException(`Station with id ${data.id} not found`);
    }
    if (existing.stepKind === 'final' || existing.stepKind === 'fail' || data.stepKind === 'final' || data.stepKind === 'fail') {
      throw new BadRequestException('Terminal stations cannot be modified through the generic station API');
    }

    const owningAgency = await this.assertAgencyExists(existing.agencyId, 'agencyId');
    await this.assertAgentExists(data.agentId === null ? undefined : data.agentId, owningAgency);
    await this.assertSubAgencyBelongsToProject(data.subAgencyId === null ? undefined : data.subAgencyId, owningAgency);

    const parentId = data.parentId === null ? undefined : data.parentId;
    await this.assertStepReference(parentId, existing.agencyId, 'parentId');

    const returnStepId = data.returnStepId === null ? undefined : data.returnStepId;
    if (returnStepId === data.id) {
      throw new BadRequestException('A station cannot use itself as returnStepId');
    }
    await this.assertStepReference(returnStepId, existing.agencyId, 'returnStepId');

    if (data.allowedNextStepIds) {
      for (const nextStepId of data.allowedNextStepIds) {
        await this.assertStepReference(nextStepId, existing.agencyId, 'allowedNextStepIds', owningAgency?.continuousLoop);
      }
    }
    if (data.parallelAgentIds) {
      for (const agentId of data.parallelAgentIds) await this.assertAgentExists(agentId, owningAgency);
    }
    if (data.parallelTasks) {
      for (const task of data.parallelTasks) await this.assertAgentExists(task.agentId, owningAgency);
    }
    const hasParallelChildren =
      data.parallelTasks !== undefined
        ? data.parallelTasks.length > 0
        : data.parallelAgentIds !== undefined
          ? data.parallelAgentIds.length > 0
          : Boolean(existing.parallelChildren?.length);
    const effectiveStepKind = data.stepKind ?? existing.stepKind;
    const effectiveParentId = data.parentId === undefined ? existing.parentId : data.parentId;
    const effectiveSubAgencyId = data.subAgencyId === undefined ? existing.subAgencyId : data.subAgencyId;

    this.assertAggregatorRoutes({
      name: data.name ?? existing.name,
      subAgencyId: effectiveSubAgencyId,
      parentId: effectiveParentId,
      allowedNextStepIds: data.allowedNextStepIds ?? existing.allowedNextStepIds ?? [],
      hasParallelChildren,
    });
    this.assertHumanGateConstraints({
      name: data.name ?? existing.name,
      stepKind: effectiveStepKind,
      parentId: effectiveParentId,
      subAgencyId: effectiveSubAgencyId,
      hasParallelChildren,
    });

    if (isHumanGateStepKind(effectiveStepKind)) {
      return { ...data, agentId: null };
    }
    return data;
  }

  private assertHumanGateConstraints(input: {
    name: string;
    stepKind?: string | null;
    parentId?: string | null;
    subAgencyId?: string | null;
    hasParallelChildren: boolean;
  }): void {
    if (!isHumanGateStepKind(input.stepKind)) return;
    if (input.parentId) {
      throw new BadRequestException(`Human gate station "${input.name}" cannot be nested inside a parallel branch.`);
    }
    if (input.subAgencyId || input.hasParallelChildren) {
      throw new BadRequestException(`Human gate station "${input.name}" cannot be combined with a sub-line or parallel branches.`);
    }
  }

  private assertAggregatorRoutes(input: {
    name: string;
    subAgencyId?: string | null;
    parentId?: string | null;
    allowedNextStepIds: string[];
    hasParallelChildren: boolean;
  }): void {
    if (input.parentId && input.allowedNextStepIds.length > 0) {
      throw new BadRequestException(`Parallel branch "${input.name}" cannot own workflow routes; its parent owns the continuation.`);
    }
    if (!input.parentId && (input.subAgencyId || input.hasParallelChildren) && input.allowedNextStepIds.length > 1) {
      throw new BadRequestException(`Aggregator station "${input.name}" can have at most one next station.`);
    }
  }

  private async assertAgencyExists(
    id: string | undefined | null,
    field: 'agencyId' | 'subAgencyId',
  ): Promise<{ id: string; projectId?: string | null; continuousLoop?: boolean } | undefined> {
    if (!id) return undefined;
    this.logger.info(`validating ${field}=${id}`);
    return await this.agencyRepository.findById(id as UUID);
  }

  private async assertSubAgencyBelongsToProject(
    subAgencyId: string | undefined | null,
    owningAgency: { id: string; projectId?: string | null } | undefined,
  ): Promise<void> {
    if (!subAgencyId) return;
    const subAgency = await this.assertAgencyExists(subAgencyId, 'subAgencyId');
    if (!owningAgency || !subAgency) return;
    if (subAgency.id === owningAgency.id) {
      throw new BadRequestException('A line cannot use itself as a sub-line');
    }
    if (subAgency.projectId !== owningAgency.projectId) {
      throw new BadRequestException('Sub-line must belong to the same project as the owning line');
    }
    if (await this.canReachAgency(subAgency.id, owningAgency.id)) {
      throw new BadRequestException('Sub-line relationship would create a cycle');
    }
  }

  private async canReachAgency(startAgencyId: string, targetAgencyId: string): Promise<boolean> {
    const pending = [startAgencyId];
    const visited = new Set<string>();

    while (pending.length > 0) {
      const agencyId = pending.pop();
      if (!agencyId || visited.has(agencyId)) continue;
      if (agencyId === targetAgencyId) return true;
      visited.add(agencyId);

      const steps = await this.stepRepository.findByAgency(agencyId);
      for (const step of steps) {
        if (step.subAgencyId && !visited.has(step.subAgencyId)) pending.push(step.subAgencyId);
      }
    }

    return false;
  }

  private async assertAgentExists(id: string | undefined | null, agency?: { projectId?: string | null }): Promise<void> {
    if (!id) return;
    this.logger.info(`validating agentId=${id}`);
    const agent = await this.agentRepository.findAgentById(id as UUID);
    // Global native/shared agents remain selectable; project-owned agents cannot cross projects.
    if (agent.scopeProjectId && agent.scopeProjectId !== agency?.projectId) {
      throw new BadRequestException('Agent must belong to the same project as the owning line or be global');
    }
  }

  private async assertStepReference(
    id: string | undefined | null,
    agencyId: string,
    field: 'parentId' | 'allowedNextStepIds' | 'returnStepId',
    continuousLoop = false,
  ): Promise<void> {
    if (!id) return;
    this.logger.info(`validating ${field}=${id}`);
    const step = await this.stepRepository.findById(id);
    if (!step) {
      throw new NotFoundException(`${field} "${id}" not found`);
    }
    if (step.agencyId !== agencyId) {
      throw new BadRequestException(`${field} "${id}" belongs to another line`);
    }
    if (continuousLoop && field === 'allowedNextStepIds' && step.stepKind === 'final') {
      throw new BadRequestException('Cannot route to Completed on a continuous-loop line.');
    }
  }
}
