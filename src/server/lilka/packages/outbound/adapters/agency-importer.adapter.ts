import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { PackageAgency } from '@/server/lilka/packages/domain/types/package.types';
import { AgencyImporterContract } from '../../domain/contracts/agency-importer.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';

@Injectable()
export class AgencyImporterAdapter implements AgencyImporterContract {
  constructor(
    @InjectPinoLogger(AgencyImporterAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async importAgency(agency: PackageAgency, ctx: TransactionContext): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: agency.name, steps: agency.steps.length })}`);
    const agencyRepo = ctx.getRepository(AgencyEntity);
    const draft = agencyRepo.create({
      name: agency.name,
      description: agency.description,
      outputFormat: agency.outputFormat,
    } as DeepPartial<AgencyEntity>);
    const saved = await agencyRepo.save(draft);
    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }
}
