import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, In, QueryDeepPartialEntity, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderEntity } from '../../domain/entities/acp-provider.entity';
import { AcpProviderRepository } from '../../domain/repositories/acp-provider.repository';

@Injectable()
export class AcpProviderRepositoryAdapter implements AcpProviderRepository {
  constructor(
    @InjectRepository(AcpProviderEntity)
    private readonly repository: Repository<AcpProviderEntity>,
    @InjectPinoLogger(AcpProviderRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAll(): Promise<AcpProviderEntity[]> {
    this.logger.info('Querying all ACP providers');

    const providers = await this.repository.find({ order: { createdAt: 'DESC' } });

    this.logger.info(`Found ${providers.length} ACP providers`);

    return providers;
  }

  async findByIds(ids: UUID[]): Promise<AcpProviderEntity[]> {
    if (ids.length === 0) return [];
    return this.repository.find({ where: { id: In(ids) } });
  }

  async findById(id: UUID): Promise<AcpProviderEntity> {
    this.logger.info(`Querying ACP provider with id ${id}`);

    const provider = await this.repository.findOne({ where: { id } });

    if (!provider) {
      this.logger.info(`ACP provider with id ${id} not found`);
      throw new NotFoundException(`ACP provider with id ${id} not found`);
    }

    this.logger.info(`ACP provider with id ${id} found`);

    return provider;
  }

  async create(data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    this.logger.info('Creating ACP provider; environment values omitted');

    const result = await this.repository.save(data);

    this.logger.info(`ACP provider ${result.id} created`);

    return this.findById(result.id);
  }

  async updateIfUnchanged(id: UUID, expected: AcpProviderEntity, data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    return serializeDataSourceWrite(this.repository.manager.connection, () =>
      this.repository.manager.transaction(async (manager) => {
        const repository = manager.getRepository(AcpProviderEntity);
        const current = await repository.findOneBy({ id });
        const fingerprint = (entry: AcpProviderEntity) =>
          JSON.stringify([entry.name, entry.command, entry.args, entry.envData, entry.registryId, entry.updatedAt]);
        if (!current || fingerprint(current) !== fingerprint(expected))
          throw new ConflictException('ACP configuration changed during validation. Reload before saving.');
        await repository.update(id, data as QueryDeepPartialEntity<AcpProviderEntity>);
        return repository.findOneByOrFail({ id });
      }),
    );
  }

  async update(id: UUID, data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    this.logger.info(`Updating ACP provider with id ${id}`);

    await this.repository.update(id, data as QueryDeepPartialEntity<AcpProviderEntity>);

    this.logger.info(`ACP provider ${id} updated`);

    return this.findById(id);
  }

  async findByRegistryId(registryId: string): Promise<AcpProviderEntity | null> {
    return (await this.repository.findOne({ where: { registryId } })) ?? null;
  }

  async delete(
    id: UUID,
    commitWithInstall?: (provider: AcpProviderEntity, commit: () => Promise<AcpProviderEntity>, removeInstall: boolean) => Promise<AcpProviderEntity>,
  ): Promise<AcpProviderEntity> {
    return serializeDataSourceWrite(this.repository.manager.connection, async () => {
      const runner = this.repository.manager.connection.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        const repo = runner.manager.getRepository(AcpProviderEntity);
        const provider = await repo.findOneBy({ id });
        if (!provider) throw new NotFoundException('Provedor ACP não encontrado.');
        if (runner.connection.hasMetadata(AgentEntity)) {
          const agents = await runner.manager.getRepository(AgentEntity).find({ relations: ['acpProvider'] });
          const blocked = agents.filter(
            (agent) =>
              agent.managedAcpProviderId !== id &&
              (agent.acpProvider?.id === id || agent.executionSequence?.some((entry) => entry.type === 'acp' && entry.id === id)),
          );
          if (blocked.length)
            throw new ConflictException(
              `ACP ainda utilizado por agentes: ${blocked.map((agent) => `${agent.name} (${agent.id})`).join('; ')}. Atualize as referências antes de excluir. Nenhum recurso foi alterado.`,
            );
        }
        if (runner.connection.hasMetadata(ProjectSyncMappingEntity)) {
          const mappings = await runner.manager.getRepository(ProjectSyncMappingEntity).findBy({ entityType: 'acp-provider', localId: id });
          if (mappings.length)
            throw new ConflictException(
              `ACP ainda referenciado pelo Harness dos projetos ${[...new Set(mappings.map((mapping) => mapping.projectId))].join(', ')}. Remova a referência pelo projeto antes de excluir.`,
            );
        }
        const sharesInstall = provider.registryId ? (await repo.findBy({ registryId: provider.registryId })).some((other) => other.id !== id) : false;
        if (runner.connection.hasMetadata(AgentEntity)) {
          await runner.manager.getRepository(AgentEntity).delete({ managedAcpProviderId: id });
        }
        await repo.delete(id);
        const commit = async () => {
          await runner.commitTransaction();
          return provider;
        };
        return commitWithInstall ? await commitWithInstall(provider, commit, !sharesInstall) : await commit();
      } catch (error) {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        throw error;
      } finally {
        await runner.release();
      }
    });
  }
}
