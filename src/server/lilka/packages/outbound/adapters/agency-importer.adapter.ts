import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyImporterContract } from '../../domain/contracts/agency-importer.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';
import type { PackageAgency } from '../../domain/types/package.types';

@Injectable()
export class AgencyImporterAdapter extends AgencyImporterContract {
  constructor(private readonly logger: PinoLogger) {
    super();
  }

  async importAgency(agency: PackageAgency, ctx: TransactionContext): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: agency.name, steps: agency.steps.length })}`);
    const agencyRepo = ctx.getRepository(AgencyEntity);
    const saved = await agencyRepo.save(
      agencyRepo.create({
        name: agency.name,
        description: agency.description,
        outputFormat: agency.outputFormat,
        enableDirectChat: agency.enableDirectChat,
      }),
    );
    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }
}
