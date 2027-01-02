import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type QueryDeepPartialEntity, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { referencedModelIds } from '@/server/lilka/models/outbound/adapters/model-reference-guard';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { runSerializedManagerTransaction, runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProviderEntity } from '../../domain/entities/provider.entity';
import { ProviderCreateData, ProvidersRepository, ProviderUpdatePayload } from '../../domain/repositories/providers.repository';
import { sanitizeProviderForLog } from '../../domain/services/provider-log-sanitizer.service';

@Injectable()
export class ProvidersRepositoryAdapter implements ProvidersRepository {
  constructor(
    @InjectPinoLogger(ProvidersRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ProviderEntity)
    private readonly repo: Repository<ProviderEntity>,
  ) {}

  async findAll(): Promise<ProviderEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find();
    this.logger.debug('completed');
    return result;
  }

  async findById(id: string): Promise<ProviderEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string } });
    this.logger.debug('completed');
    return result;
  }

  async create(data: ProviderCreateData): Promise<ProviderEntity> {
    this.logger.debug(`input=${JSON.stringify(sanitizeProviderForLog(data))}`);
    const result = await runSerializedRepositoryWrite(this.repo, () => this.repo.save(this.repo.create(data)));
    this.logger.debug('completed');
    return result;
  }

  async updateIfUnchanged(id: string, expected: ProviderEntity, data: ProviderUpdatePayload): Promise<void> {
    await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
      const repository = manager.getRepository(ProviderEntity);
      const current = await repository.findOneBy({ id });
      const fingerprint = (provider: ProviderEntity) =>
        JSON.stringify([
          provider.name,
          provider.baseUrl,
          provider.apiKey,
          provider.credentials,
          provider.authFields,
          provider.configurationRequired,
          provider.billingMode,
        ]);
      if (!current || fingerprint(current) !== fingerprint(expected))
        throw new ConflictException('Provider configuration changed during validation. Reload before saving.');
      await this.assertCredentialRemovalAllowed(manager, current, data);
      await repository.update(id, data as QueryDeepPartialEntity<ProviderEntity>);
    });
  }

  async update(id: string, data: ProviderUpdatePayload): Promise<void> {
    this.logger.debug(`input=${JSON.stringify(sanitizeProviderForLog({ id, ...data }))}`);
    if (data.credentials !== undefined) {
      await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
        const current = await manager.getRepository(ProviderEntity).findOneBy({ id });
        if (current) await this.assertCredentialRemovalAllowed(manager, current, data);
        await manager.getRepository(ProviderEntity).update(id, data as QueryDeepPartialEntity<ProviderEntity>);
      });
    } else await runSerializedRepositoryWrite(this.repo, () => this.repo.update(id as string, data as QueryDeepPartialEntity<ProviderEntity>));
    this.logger.debug('completed');
  }

  private async assertCredentialRemovalAllowed(manager: import('typeorm').EntityManager, current: ProviderEntity, data: ProviderUpdatePayload): Promise<void> {
    if (data.credentials === undefined) return;
    const remaining = new Set(data.credentials.map((credential) => credential.id));
    const removed = new Set((current.credentials ?? []).filter((credential) => !remaining.has(credential.id)).map((credential) => credential.id));
    if (!removed.size) return;
    const models = await manager.getRepository(ModelEntity).find({ select: { id: true, name: true, executionSequence: true } });
    const owners = models
      .filter((model) => model.executionSequence?.some((entry) => entry.credentialId && removed.has(entry.credentialId)))
      .map((model) => model.name);
    if (manager.connection.hasMetadata(AgentEntity)) {
      const agents = await manager.getRepository(AgentEntity).find({ select: { id: true, name: true, executionSequence: true } });
      owners.push(
        ...agents.filter((agent) => agent.executionSequence?.some((entry) => entry.credentialId && removed.has(entry.credentialId))).map((agent) => agent.name),
      );
    }
    if (owners.length)
      throw new ConflictException(`Não é possível remover uma chave utilizada por: ${owners.join(', ')}. Altere essas seleções antes de remover a chave.`);
  }

  async delete(id: string): Promise<void> {
    this.logger.debug(`input=${id}`);
    await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
      const models = await manager.getRepository(ModelEntity).find({ where: { provider: { id } }, select: { id: true, name: true } });
      const referenced = await referencedModelIds(
        manager,
        models.map((model) => model.id),
        false,
      );
      const blocked = models.filter((model) => referenced.has(model.id));
      if (blocked.length)
        throw new ConflictException(
          `Não é possível excluir o provider: modelos ainda utilizados por agentes, preferências, Harness ou execução ativa: ${blocked.map((model) => `${model.name} (${model.id})`).join('; ')}. Atualize essas referências antes de excluir. Nenhum recurso foi alterado.`,
        );
      if (manager.connection.hasMetadata(ProjectSyncMappingEntity)) {
        const mappings = await manager.getRepository(ProjectSyncMappingEntity).findBy({ entityType: 'provider', localId: id });
        if (mappings.length)
          throw new ConflictException(
            `Não é possível excluir o provider: referenciado pelo Harness dos projetos ${[...new Set(mappings.map((mapping) => mapping.projectId))].join(', ')}. Remova a referência pelo projeto antes de excluir.`,
          );
      }
      await manager.getRepository(ProviderEntity).delete(id);
    });
    this.logger.debug('completed');
  }
}
