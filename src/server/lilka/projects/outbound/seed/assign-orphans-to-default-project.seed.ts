import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, IsNull } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { ProjectEntity } from '../../domain/entities/project.entity';
import { EnsureDefaultProjectUseCase } from '../../domain/use-cases/ensure-default-project.use-case';

/**
 * One-time migration seed that assigns orphaned agents and agencies
 * (those with NULL project references) to the default project on boot.
 *
 * Idempotent: only touches records where the project column IS NULL.
 */
@Injectable()
export class AssignOrphansToDefaultProjectSeed {
  constructor(
    @InjectPinoLogger(AssignOrphansToDefaultProjectSeed.name)
    private readonly logger: PinoLogger,
    private readonly ensureDefaultProjectUseCase: EnsureDefaultProjectUseCase,
    private readonly dataSource: DataSource,
  ) {}

  async runBootstrap() {
    const defaultProject = await this.ensureDefaultProjectUseCase.execute();
    const applyMigration = process.env.LILKA_APPLY_TRIGGER_SCOPE_MIGRATION === 'true';
    const dryRun = !applyMigration;

    await this.reconcileOrphanOwnership(defaultProject, dryRun);
    await this.reconcileOrphanTriggers(defaultProject, dryRun);
  }

  private async reconcileOrphanOwnership(defaultProject: ProjectEntity, dryRun: boolean): Promise<void> {
    const agentRepository = this.dataSource.getRepository(AgentEntity);
    const agencyRepository = this.dataSource.getRepository(AgencyEntity);
    const orphanAgentCount = await agentRepository.count({ where: { scopeProjectId: IsNull() } });
    const orphanAgencyCount = await agencyRepository.count({ where: { projectId: IsNull() } });

    this.logger.info({ dryRun, orphanAgentCount, orphanAgencyCount, defaultProjectId: defaultProject.id }, 'Orphan ownership migration report');
    if (dryRun) return;

    const agentResult = await agentRepository
      .createQueryBuilder()
      .update(AgentEntity)
      .set({ scopeProjectId: defaultProject.id })
      .where('scopeProjectId IS NULL')
      .execute();

    if (agentResult.affected && agentResult.affected > 0) {
      this.logger.info(`Assigned ${agentResult.affected} orphaned agent(s) to default project "${defaultProject.name}" (${defaultProject.id})`);
    }

    const agencyResult = await agencyRepository
      .createQueryBuilder()
      .update(AgencyEntity)
      .set({ projectId: defaultProject.id })
      .where('projectId IS NULL')
      .execute();

    if (agencyResult.affected && agencyResult.affected > 0) {
      this.logger.info(`Assigned ${agencyResult.affected} orphaned agency(ies) to default project "${defaultProject.name}" (${defaultProject.id})`);
    }
  }

  async reconcileOrphanTriggers(_defaultProject: ProjectEntity, dryRun = true): Promise<void> {
    const triggers = await this.dataSource.getRepository(TriggerEntity).find({ where: { projectId: IsNull() } });
    const agencies = this.dataSource.getRepository(AgencyEntity);
    const agents = this.dataSource.getRepository(AgentEntity);
    const conversations = this.dataSource.getRepository(ConversationEntity);
    const projects = this.dataSource.getRepository(ProjectEntity);
    let assigned = 0;
    let disabled = 0;

    for (const trigger of triggers) {
      if (trigger.historySettingId) continue;
      const candidateIds: string[] = [];
      const targetAgencyIds = [trigger.agencyId, trigger.sourceAgencyId].filter(Boolean) as string[];
      const targetAgencies = targetAgencyIds.length ? await agencies.findByIds(targetAgencyIds as never[]) : [];
      candidateIds.push(...(targetAgencies.map((agency) => agency.projectId).filter(Boolean) as string[]));
      if (trigger.agentId) {
        const agent = await agents.findOne({ where: { id: trigger.agentId as never } });
        if (agent?.scopeProjectId) candidateIds.push(agent.scopeProjectId);
      }
      if (trigger.conversationId) {
        const conversation = await conversations.findOne({ where: { id: trigger.conversationId as never } });
        if (conversation?.projectId) candidateIds.push(conversation.projectId);
      }
      const unique = [...new Set(candidateIds)];
      const candidate = unique.length === 1 ? await projects.findOne({ where: { id: unique[0] } }) : null;
      const agenciesLinked = targetAgencyIds.every((id) => (candidate?.linkedAgencyIds ?? []).includes(id));
      const agentLinked = !trigger.agentId || (candidate?.linkedAgentIds ?? []).includes(trigger.agentId);
      const decision = candidate && agenciesLinked && agentLinked ? 'assign' : trigger.isActive ? 'disable' : 'unresolved';
      this.logger.info({ triggerId: trigger.id, decision, candidateProjectId: candidate?.id ?? null, dryRun }, 'Trigger scope migration row');
      if (decision === 'assign') {
        if (dryRun) assigned += 1;
        else {
          const result = await this.dataSource.getRepository(TriggerEntity).update({ id: trigger.id, projectId: IsNull() }, { projectId: candidate?.id });
          assigned += result.affected ?? 0;
        }
      } else if (trigger.isActive) {
        if (dryRun) disabled += 1;
        else {
          const result = await this.dataSource.getRepository(TriggerEntity).update({ id: trigger.id, projectId: IsNull() }, { isActive: false });
          disabled += result.affected ?? 0;
        }
      }
    }
    this.logger.info({ dryRun, assigned, disabled, unresolved: triggers.length - assigned - disabled }, 'Trigger scope migration report');
  }
}
