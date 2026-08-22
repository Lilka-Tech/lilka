import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryVersionsByAgencyUseCase } from '@/server/lilka/agency-versions/domain/use-cases/query-versions-by-agency.use-case';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AgencyVersionQueryContract } from '../../domain/contracts/agency-version-query.contract';
import type { AgencyVersionRecord } from '../../domain/types/task.types';

@Injectable()
export class AgencyVersionQueryAdapter implements AgencyVersionQueryContract {
  constructor(
    @InjectPinoLogger(AgencyVersionQueryAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryVersionsByAgencyUseCase: QueryVersionsByAgencyUseCase,
  ) {}

  async queryByAgency(agencyId: string): Promise<AgencyVersionRecord[]> {
    this.logger.debug(`input=${JSON.stringify({ agencyId })}`);
    const versions = await this.queryVersionsByAgencyUseCase.execute(UuidSchema.parse(agencyId));
    const result = versions.map((version) => ({
      id: version.id,
      versionLabel: `v${version.version}`,
      isCurrent: version.isCurrent,
    }));
    this.logger.debug(`completed count=${result.length}`);
    return result;
  }
}
