import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { MEMORY_MANAGER_AGENT_NAME } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.seed';
import { IMPROVEMENT_MANAGER_AGENT_NAME } from '@/server/lilka/improvements/outbound/seed/self-improvement-agent.seed';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { CreateAgencyUseCase } from '../../domain/use-cases/create-agency.use-case';
import { QueryAgenciesUseCase } from '../../domain/use-cases/query-agencies.use-case';

const MEMORY_EXTRACTION_AGENCY_NAME = 'Memory Extraction';
const SELF_IMPROVEMENT_AGENCY_NAME = 'Self-Improvement';
const CRON_EXPRESSION = '0 12 * * *';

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
  ) {}

  async onApplicationBootstrap() {
    const agencies = await this.queryAgenciesUseCase.execute();
    const agents = await this.queryAgentsUseCase.execute();

    if (!agencies.find((a) => a.name === MEMORY_EXTRACTION_AGENCY_NAME)) {
      const agent = agents.find((a) => a.name === MEMORY_MANAGER_AGENT_NAME);
      if (agent) {
        await this.seedAgency(MEMORY_EXTRACTION_AGENCY_NAME, agent.id, 'Daily memory extraction from recent conversations.');
      }
    }

    if (!agencies.find((a) => a.name === SELF_IMPROVEMENT_AGENCY_NAME)) {
      const agent = agents.find((a) => a.name === IMPROVEMENT_MANAGER_AGENT_NAME);
      if (agent) {
        await this.seedAgency(SELF_IMPROVEMENT_AGENCY_NAME, agent.id, 'Daily evaluation of improvement signals and proposal creation.');
      }
    }
  }

  private async seedAgency(name: string, agentId: string, description: string): Promise<void> {
    const agency = await this.createAgencyUseCase.execute({ name, description, emoji: '🤖' });

    await this.stepRepository.create({ agencyId: agency.id, agentId, name, description, order: 0 });

    await this.createTriggerUseCase.execute({
      type: TriggerType.CRON,
      name: `${name} (daily)`,
      agencyId: agency.id,
      isActive: true,
      cronExpression: CRON_EXPRESSION,
    });

    this.logger.info(`Seeded system agency "${name}" with cron trigger "${CRON_EXPRESSION}"`);
  }
}
