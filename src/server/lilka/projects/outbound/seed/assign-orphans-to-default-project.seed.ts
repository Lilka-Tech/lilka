import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityTarget, IsNull } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { normalizeResourceName, resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProjectEntity } from '../../domain/entities/project.entity';
import { EnsureDefaultProjectUseCase } from '../../domain/use-cases/ensure-default-project.use-case';

type OwnershipResource = {
  id: string;
  name: string;
  scopeProjectId?: string | null;
  projectId?: string | null;
  originProjectId?: string | null;
  installationOrigin?: string;
  clonedFromSkillId?: string | null;
  originCapabilityId?: string | null;
};

/**
 * Repairs project ownership on every boot, including resources created by deferred seeds.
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

    await this.reconcileOrphanOwnership(defaultProject);
    await this.reconcileOrphanTriggers(defaultProject, dryRun);
  }

  private async reconcileOrphanOwnership(defaultProject: ProjectEntity): Promise<void> {
    // Ownership repair is independent of the opt-in trigger activation migration.
    // Keep ids and permission references intact, and resolve destination name
    // collisions before changing scope so existing unique indexes remain valid.
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const resources: Array<[EntityTarget<OwnershipResource>, string]> = [
        [AgentEntity, 'scopeProjectId'],
        [AgencyEntity, 'projectId'],
        [SkillEntity, 'originProjectId'],
        [CommandEntity, 'projectId'],
      ];
      for (const [entity, column] of resources) {
        if (!this.dataSource.hasMetadata(entity)) continue;
        const repository = manager.getRepository(entity);
        const select: Array<keyof OwnershipResource> =
          entity === SkillEntity ? ['id', 'name', 'installationOrigin', 'clonedFromSkillId', 'originCapabilityId'] : ['id', 'name'];
        const orphans = await repository.find({ where: { [column]: IsNull() }, order: { id: 'ASC' }, select });
        if (!orphans.length) continue;
        const destination = await repository.find({ where: { [column]: defaultProject.id }, select: ['id', 'name'] });
        const accepted = [...destination];
        for (const orphan of orphans) {
          const canonicalSkill = entity === SkillEntity && orphan.installationOrigin === 'system' && !orphan.clonedFromSkillId && !orphan.originCapabilityId;
          // Native templates retain their canonical name for future project
          // provisioning. Independent copies keep their id, files and grants.
          if (canonicalSkill) {
            const conflict = accepted.find((row) => normalizeResourceName(row.name) === normalizeResourceName(orphan.name));
            if (conflict) {
              const name = resolveUniqueResourceName(conflict.name, [...accepted, orphan]);
              await repository.update(conflict.id, { name });
              conflict.name = name;
            }
          }
          const name = resolveUniqueResourceName(orphan.name, accepted);
          await repository.update(orphan.id, { [column]: defaultProject.id, name });
          accepted.push({ ...orphan, [column]: defaultProject.id, name });
        }
        this.logger.info({ entity: repository.metadata.name, assigned: orphans.length, defaultProjectId: defaultProject.id }, 'Assigned project ownership');
      }
      // Direct legacy repairs bypass the create-use-case link adapters. Keep
      // project membership consistent with ownership for tools and triggers.
      const agents = await manager.getRepository(AgentEntity).find({ where: { scopeProjectId: defaultProject.id as never }, select: ['id'] });
      const agencies = await manager.getRepository(AgencyEntity).find({ where: { projectId: defaultProject.id as never }, select: ['id'] });
      const project = await manager.getRepository(ProjectEntity).findOneByOrFail({ id: defaultProject.id });
      const linkedAgentIds = [...new Set([...(project.linkedAgentIds ?? []), ...agents.map((agent) => agent.id)])];
      const linkedAgencyIds = [
        ...new Set([...(project.linkedAgencyIds ?? []), ...(project.linkedAgencyId ? [project.linkedAgencyId] : []), ...agencies.map((agency) => agency.id)]),
      ];
      if (linkedAgentIds.length !== (project.linkedAgentIds ?? []).length || linkedAgencyIds.length !== (project.linkedAgencyIds ?? []).length) {
        await manager.getRepository(ProjectEntity).update(project.id, { linkedAgentIds, linkedAgencyIds });
      }
    });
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
