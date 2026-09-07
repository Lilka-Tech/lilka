import { Injectable } from '@nestjs/common';
import { DeepPartial } from 'typeorm';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { CreateVersionUseCase } from '@/server/lilka/agency-versions/domain/use-cases/create-version.use-case';
import { GetCurrentVersionUseCase } from '@/server/lilka/agency-versions/domain/use-cases/get-current-version.use-case';
import { UpdateVersionUseCase } from '@/server/lilka/agency-versions/domain/use-cases/update-version.use-case';
import { AgencySnapshotSchema } from '../../domain/dtos/agency.dto';
import { AgencyVersionContract } from '../../domain/contracts/agency-version.contract';
import { AgencyEntity } from '../../domain/entities/agency.entity';

@Injectable()
export class AgencyVersionAdapter implements AgencyVersionContract {
  constructor(
    private readonly createVersionUseCase: CreateVersionUseCase,
    private readonly updateVersionUseCase: UpdateVersionUseCase,
    private readonly getCurrentVersionUseCase: GetCurrentVersionUseCase,
  ) {}

  async createVersion(data: AgencyEntity): Promise<void> {
    const input: DeepPartial<AgencyVersionEntity> = {
      agencyId: data.id,
      snapshotJson: AgencySnapshotSchema.parse(data),
      isCurrent: true,
      version: 0,
    };

    await this.createVersionUseCase.execute(input);
  }

  async updateVersion(data: AgencyEntity): Promise<void> {
    const currentVersion = await this.getCurrentVersionUseCase.execute(data.id);

    const input: DeepPartial<AgencyVersionEntity> = {
      id: data.id,
      snapshotJson: AgencySnapshotSchema.parse(data),
    };

    await this.updateVersionUseCase.execute(currentVersion.id, input);
  }
}
