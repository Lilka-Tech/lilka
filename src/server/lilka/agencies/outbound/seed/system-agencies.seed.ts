import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { IMPROVEMENT_MANAGER_AGENT_NAME } from '@/server/lilka/agents/outbound/seed/improvement-manager-agent.seed';
import { MEMORY_MANAGER_AGENT_NAME } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.seed';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { CreateAgencyUseCase } from '../../domain/use-cases/create-agency.use-case';
import { QueryAgenciesUseCase } from '../../domain/use-cases/query-agencies.use-case';

export const MEMORY_EXTRACTION_AGENCY_NAME = 'Memory Extraction';
export const SELF_IMPROVEMENT_AGENCY_NAME = 'Self Improvement';

export const NOTIFICATION_STEP_NAME = 'Inbox notification';

export const MEMORY_WORK_STEP_DESCRIPTION = 'Daily memory extraction and consolidation from recent conversations.';
export const SELF_IMPROVEMENT_WORK_STEP_DESCRIPTION =
  'Review recent conversations and task outputs for evidence-based skill, prompt, and agency improvements. Do not send inbox notifications in this step.';

export const MEMORY_NOTIFICATION_STEP_DESCRIPTION = `You are the final step of the Memory Extraction agency. The Input contains the previous step's extraction and consolidation output.

Your ONLY job in this step:
1. Read the previous step output carefully.
2. Call spawn_subagent_team to deliver exactly one inbox notification through a subagent team leader (send_notification is subagent-only).
3. Use:
   - objective: "Send one inbox notification summarizing the memory extraction run"
   - suggestedTasks: ["Read the input summary and call send_notification once"]
   - leaderSystemPrompt: "You are a notification relay team leader. Read the team input, call send_notification exactly once with type agent_message for routine runs or improvement_proposal when skill/prompt gaps were identified. Include title, description, and metadata with agencyName Memory Extraction. Then call submit_result."
4. If nothing changed, still notify briefly so the user knows the run completed.

Do not perform additional memory extraction in this step.`;

export const SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION = `You are the final step of the Self Improvement agency. The Input contains the previous step's improvement analysis output.

Your ONLY job in this step:
1. Read the previous step output carefully.
2. Call spawn_subagent_team to deliver exactly one inbox notification through a subagent team leader (send_notification is subagent-only).
3. Use:
   - objective: "Send one inbox improvement notification summarizing the self-improvement run"
   - suggestedTasks: ["Read the input and call send_notification once"]
   - leaderSystemPrompt: "You are a notification relay team leader. Read the team input, call send_notification exactly once with type improvement_proposal. Title should name the top proposal or state that no durable proposals were found. Description should summarize skill/prompt/agency changes and reviewer next steps. Include metadata with agencyName Self Improvement. Then call submit_result."

If the previous step found no durable improvements, still send a brief completion notification.
Do not re-run full improvement analysis in this step.`;

type SystemAgencyDefinition = {
  name: string;
  description: string;
  emoji: string;
  agentName: string;
  cronExpression: string;
  workStepName: string;
  workStepDescription: string;
  notificationStepDescription: string;
};

const SYSTEM_AGENCIES: SystemAgencyDefinition[] = [
  {
    name: MEMORY_EXTRACTION_AGENCY_NAME,
    description: 'Daily memory extraction from recent conversations.',
    emoji: '🧠',
    agentName: MEMORY_MANAGER_AGENT_NAME,
    cronExpression: '0 12 * * *',
    workStepName: 'Extract & consolidate',
    workStepDescription: MEMORY_WORK_STEP_DESCRIPTION,
    notificationStepDescription: MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  },
  {
    name: SELF_IMPROVEMENT_AGENCY_NAME,
    description: 'Daily self-improvement review of recent conversations for skill, prompt, and agency upgrades.',
    emoji: '✨',
    agentName: IMPROVEMENT_MANAGER_AGENT_NAME,
    cronExpression: '0 13 * * *',
    workStepName: 'Analyze & improve',
    workStepDescription: SELF_IMPROVEMENT_WORK_STEP_DESCRIPTION,
    notificationStepDescription: SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION,
  },
];

export function isLegacyImprovementCronTrigger(trigger: { type: TriggerType; agencyId: string | null; name: string | null; isActive: boolean }): boolean {
  if (trigger.type !== TriggerType.CRON || trigger.agencyId || !trigger.isActive) return false;
  return (trigger.name?.toLowerCase() ?? '').includes('improvement manager');
}

@Injectable()
export class SystemAgenciesSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(SystemAgenciesSeed.name)
    private readonly logger: PinoLogger,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly stepRepository: StepRepository,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly changeTriggerStatusUseCase: ChangeTriggerStatusUseCase,
  ) {}

  async onApplicationBootstrap() {
    const agencies = await this.queryAgenciesUseCase.execute();
    const agents = await this.queryAgentsUseCase.execute();

    for (const definition of SYSTEM_AGENCIES) {
      const agent = agents.find((candidate) => candidate.name === definition.agentName);
      if (!agent) {
        this.logger.warn(`Skipping system agency "${definition.name}" — agent "${definition.agentName}" not found`);
        continue;
      }

      const existing = agencies.find((agency) => agency.name === definition.name);
      if (existing) {
        await this.ensureAgencyStructure(existing, agent.id, definition);
        await this.ensureCronTrigger(existing.id, definition);
        if (definition.name === SELF_IMPROVEMENT_AGENCY_NAME) {
          await this.reconcileLegacyImprovementCronTriggers(existing.id);
        }
        continue;
      }

      const seededAgency = await this.seedAgency(agent.id, definition);
      if (definition.name === SELF_IMPROVEMENT_AGENCY_NAME) {
        await this.reconcileLegacyImprovementCronTriggers(seededAgency.id);
      }
    }
  }

  private async seedAgency(agentId: string, definition: SystemAgencyDefinition): Promise<AgencyEntity> {
    const agency = await this.createAgencyUseCase.execute({
      name: definition.name,
      description: definition.description,
      emoji: definition.emoji,
    });

    await this.stepRepository.create({
      agencyId: agency.id,
      agentId,
      name: definition.workStepName,
      description: definition.workStepDescription,
      order: 0,
    });

    await this.stepRepository.create({
      agencyId: agency.id,
      agentId,
      name: NOTIFICATION_STEP_NAME,
      description: definition.notificationStepDescription,
      order: 1,
    });

    await this.createTriggerUseCase.execute({
      type: TriggerType.CRON,
      name: `${definition.name} (daily)`,
      agencyId: agency.id,
      isActive: true,
      cronExpression: definition.cronExpression,
    });

    this.logger.info(`Seeded system agency "${definition.name}" with cron trigger "${definition.cronExpression}"`);
    return agency;
  }

  private async ensureAgencyStructure(agency: AgencyEntity, agentId: string, definition: SystemAgencyDefinition): Promise<void> {
    const steps = await this.stepRepository.findSequenceByAgency(agency.id);
    const rootSteps = steps.filter((step) => !step.parentId).sort((a, b) => a.order - b.order);

    if (rootSteps.length === 0) {
      await this.stepRepository.create({
        agencyId: agency.id,
        agentId,
        name: definition.workStepName,
        description: definition.workStepDescription,
        order: 0,
      });
      await this.stepRepository.create({
        agencyId: agency.id,
        agentId,
        name: NOTIFICATION_STEP_NAME,
        description: definition.notificationStepDescription,
        order: 1,
      });
      this.logger.info(`Rebuilt steps for system agency "${definition.name}"`);
      return;
    }

    const workStep = rootSteps[0];
    if (workStep) {
      await this.stepRepository.update({
        id: workStep.id,
        name: definition.workStepName,
        description: definition.workStepDescription,
        order: 0,
        agentId,
      });
    }

    const notificationStep = rootSteps.find((step) => step.name === NOTIFICATION_STEP_NAME) ?? rootSteps[1];
    if (notificationStep) {
      await this.stepRepository.update({
        id: notificationStep.id,
        name: NOTIFICATION_STEP_NAME,
        description: definition.notificationStepDescription,
        order: 1,
        agentId,
      });
      return;
    }

    await this.stepRepository.create({
      agencyId: agency.id,
      agentId,
      name: NOTIFICATION_STEP_NAME,
      description: definition.notificationStepDescription,
      order: 1,
    });
    this.logger.info(`Added notification step to system agency "${definition.name}"`);
  }

  private async ensureCronTrigger(agencyId: string, definition: SystemAgencyDefinition): Promise<void> {
    const triggers = await this.queryTriggersUseCase.execute();
    const existing = triggers.find((trigger) => trigger.agencyId === agencyId && trigger.type === TriggerType.CRON);
    if (existing) return;

    await this.createTriggerUseCase.execute({
      type: TriggerType.CRON,
      name: `${definition.name} (daily)`,
      agencyId,
      isActive: true,
      cronExpression: definition.cronExpression,
    });
    this.logger.info(`Added cron trigger for system agency "${definition.name}"`);
  }

  private async reconcileLegacyImprovementCronTriggers(selfImprovementAgencyId: string): Promise<void> {
    const triggers = await this.queryTriggersUseCase.execute();
    const hasCanonicalTrigger = triggers.some((trigger) => trigger.agencyId === selfImprovementAgencyId && trigger.type === TriggerType.CRON);
    if (!hasCanonicalTrigger) return;

    for (const trigger of triggers) {
      if (!isLegacyImprovementCronTrigger(trigger)) continue;
      await this.changeTriggerStatusUseCase.execute(trigger.id, false);
      this.logger.info(`Deactivated legacy improvement cron trigger "${trigger.name ?? trigger.id}"`);
    }
  }
}
