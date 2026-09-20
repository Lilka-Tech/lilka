import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { AgencySnapshotSchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgencyVersionEntity } from '@/server/lilka/agency-versions/domain/entities/agency-version.entity';
import { runSerializedManagerTransaction, runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';

@Injectable()
export class AgencyVersionRepository {
  constructor(
    @InjectRepository(AgencyVersionEntity)
    private readonly repository: Repository<AgencyVersionEntity>,
    @InjectPinoLogger(AgencyVersionRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findVersionsByAgency(agencyId: UUID): Promise<AgencyVersionEntity[]> {
    this.logger.info(`Querying all versions for agency: ${agencyId}`);

    const result = await this.repository.find({
      where: { agencyId },
      order: { version: 'DESC' },
    });

    this.logger.info(`Found ${result.length} versions for agency: ${agencyId}`);

    return result;
  }

  async findVersionById(id: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Querying version by id: ${id}`);

    const result = await this.repository.findOne({ where: { id } });

    if (!result) {
      this.logger.error(`Version with id ${id} not found`);
      throw new NotFoundException(`Version with id ${id} not found`);
    }

    this.logger.info(`Version with id ${id} found`);

    return result;
  }

  async saveVersion(data: DeepPartial<AgencyVersionEntity>): Promise<AgencyVersionEntity> {
    this.logger.info(`Saving version for agency: ${data.agencyId}`);

    const result = await runSerializedRepositoryWrite(this.repository, () => this.repository.save(data));

    this.logger.info(`Version with id ${result.id} saved`);

    return result;
  }

  async markVersionAsCurrent(agencyId: UUID, versionId: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Marking version ${versionId} as current for agency ${agencyId}`);

    return await runSerializedManagerTransaction(this.repository.manager, async (manager) => {
      const agencyVersionRepository = manager.getRepository(AgencyVersionEntity);
      const agencyRepository = manager.getRepository(AgencyEntity);

      const version = await agencyVersionRepository.findOne({ where: { id: versionId, agencyId } });

      if (!version) {
        this.logger.error(`Version with id ${versionId} not found`);
        throw new NotFoundException(`Version with id ${versionId} not found`);
      }

      const { projectId: _projectId, ...snapshot } = AgencySnapshotSchema.parse(version.snapshotJson);
      await agencyVersionRepository.update({ agencyId }, { isCurrent: false });
      await agencyVersionRepository.update({ id: versionId, agencyId }, { isCurrent: true });
      await agencyRepository.update(agencyId, snapshot);
      version.isCurrent = true;

      return version;
    });
  }

  async updateVersion(id: UUID, data: DeepPartial<AgencyVersionEntity>): Promise<AgencyVersionEntity> {
    this.logger.info(`Updating version ${id}`);

    const { id: _id, version: _version, ...updateData } = data;

    await runSerializedRepositoryWrite(this.repository, () => this.repository.update(id, updateData as QueryDeepPartialEntity<AgencyVersionEntity>));

    this.logger.info(`Version ${id} updated`);

    return this.findVersionById(id);
  }

  async getCurrentVersionByAgencyId(agencyId: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Querying current version for agency: ${agencyId}`);

    const result = await this.repository.findOne({
      where: { agencyId, isCurrent: true },
    });

    if (!result) {
      this.logger.error(`Current version with agency id ${agencyId} not found`);
      throw new NotFoundException(`Current version with agency id ${agencyId} not found`);
    }

    this.logger.info(`Current version with agency id ${agencyId} found`);

    return result;
  }
  async saveAsNewVersion(agencyId: UUID): Promise<AgencyVersionEntity> {
    this.logger.info(`Saving as new version for agency: ${agencyId}`);

    return await runSerializedManagerTransaction(this.repository.manager, async (manager) => {
      const agency = await manager.findOne(AgencyEntity, { where: { id: agencyId } });

      if (!agency) {
        throw new NotFoundException(`Agency with id ${agencyId} not found`);
      }

      const currentHighest = await manager.findOne(AgencyVersionEntity, {
        where: { agencyId },
        order: { version: 'DESC' },
      });

      const nextVersion = currentHighest ? currentHighest.version + 1 : 0;

      await manager.update(AgencyVersionEntity, { agencyId }, { isCurrent: false });

      const newVersion = manager.create(AgencyVersionEntity, {
        agencyId,
        version: nextVersion,
        snapshotJson: AgencySnapshotSchema.parse(agency),
        isCurrent: true,
      });

      const savedVersion = await manager.save(AgencyVersionEntity, newVersion);

      return savedVersion;
    });
  }
}
