import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { EnsureDefaultProjectUseCase } from '../../domain/use-cases/ensure-default-project.use-case';

/**
 * One-time migration seed that assigns orphaned agents and agencies
 * (those with NULL project references) to the default project on boot.
 *
 * Idempotent: only touches records where the project column IS NULL.
 */
@Injectable()
export class AssignOrphansToDefaultProjectSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(AssignOrphansToDefaultProjectSeed.name)
    private readonly logger: PinoLogger,
    private readonly ensureDefaultProjectUseCase: EnsureDefaultProjectUseCase,
    private readonly dataSource: DataSource,
  ) {}

  async onApplicationBootstrap() {
    const defaultProject = await this.ensureDefaultProjectUseCase.execute();

    const agentResult = await this.dataSource
      .getRepository(AgentEntity)
      .createQueryBuilder()
      .update(AgentEntity)
      .set({ scopeProjectId: defaultProject.id })
      .where('scopeProjectId IS NULL')
      .execute();

    if (agentResult.affected && agentResult.affected > 0) {
      this.logger.info(`Assigned ${agentResult.affected} orphaned agent(s) to default project "${defaultProject.name}" (${defaultProject.id})`);
    }

    const agencyResult = await this.dataSource
      .getRepository(AgencyEntity)
      .createQueryBuilder()
      .update(AgencyEntity)
      .set({ projectId: defaultProject.id })
      .where('projectId IS NULL')
      .execute();

    if (agencyResult.affected && agencyResult.affected > 0) {
      this.logger.info(`Assigned ${agencyResult.affected} orphaned agency(ies) to default project "${defaultProject.name}" (${defaultProject.id})`);
    }
  }
}
