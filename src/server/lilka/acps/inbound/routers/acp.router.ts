import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import type { AcpProviderEntity } from '../../domain/entities/acp-provider.entity';
import { CreateAcpProviderUseCase } from '../../domain/use-cases/create-acp-provider.use-case';
import { DeleteAcpProviderUseCase } from '../../domain/use-cases/delete-acp-provider.use-case';
import { InstallFromRegistryUseCase } from '../../domain/use-cases/install-from-registry.use-case';
import { QueryAcpProviderByIdUseCase } from '../../domain/use-cases/query-acp-provider-by-id.use-case';
import { QueryAcpProvidersUseCase } from '../../domain/use-cases/query-acp-providers.use-case';
import { QueryAcpRegistryUseCase } from '../../domain/use-cases/query-acp-registry.use-case';
import { TestAcpProviderUseCase } from '../../domain/use-cases/test-acp-provider.use-case';
import { UpdateAcpProviderUseCase } from '../../domain/use-cases/update-acp-provider.use-case';
import type {
  AcpDiscoveryResultResponse,
  AcpRegistryCatalogResponse,
  CreateAcpProviderInput,
  DeleteAcpProviderInput,
  DiscoverAcpOptionsInput,
  InstallFromRegistryInput,
  QueryAcpProviderByIdInput,
  TestAcpProviderInput,
  TestAcpProviderResponse,
  UpdateAcpProviderInput,
} from '../dtos/acp-provider.dto';
import {
  AcpDiscoveryResultResponseSchema,
  AcpProviderListResponseSchema,
  AcpProviderResponseSchema,
  AcpRegistryCatalogResponseSchema,
  CreateAcpProviderSchema,
  DeleteAcpProviderSchema,
  DiscoverAcpOptionsSchema,
  InstallFromRegistrySchema,
  QueryAcpProviderByIdSchema,
  TestAcpProviderResponseSchema,
  TestAcpProviderSchema,
  UpdateAcpProviderSchema,
} from '../dtos/acp-provider.dto';

@Router()
export class AcpRouter {
  constructor(
    @InjectPinoLogger(AcpRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryAcpProvidersUseCase: QueryAcpProvidersUseCase,
    private readonly queryAcpProviderByIdUseCase: QueryAcpProviderByIdUseCase,
    private readonly queryAcpRegistryUseCase: QueryAcpRegistryUseCase,
    private readonly createAcpProviderUseCase: CreateAcpProviderUseCase,
    private readonly updateAcpProviderUseCase: UpdateAcpProviderUseCase,
    private readonly deleteAcpProviderUseCase: DeleteAcpProviderUseCase,
    private readonly installFromRegistryUseCase: InstallFromRegistryUseCase,
    private readonly testAcpProviderUseCase: TestAcpProviderUseCase,
    private readonly acpStream: AcpStreamAdapter,
  ) {}

  @Query({
    output: AcpProviderListResponseSchema,
  })
  async queryAcpProviders(): Promise<AcpProviderEntity[]> {
    this.logger.info('Querying ACP providers');

    return await this.queryAcpProvidersUseCase.execute();
  }

  @Query({
    output: AcpRegistryCatalogResponseSchema,
  })
  async queryAcpRegistry(): Promise<AcpRegistryCatalogResponse> {
    this.logger.info('Querying ACP registry catalog');

    return await this.queryAcpRegistryUseCase.execute();
  }

  @Query({
    input: QueryAcpProviderByIdSchema,
    output: AcpProviderResponseSchema,
  })
  async queryAcpProviderById(@Input() data: QueryAcpProviderByIdInput): Promise<AcpProviderEntity> {
    this.logger.info(`Querying ACP provider with id ${data.id}`);

    return await this.queryAcpProviderByIdUseCase.execute(data.id);
  }

  @Mutation({
    input: CreateAcpProviderSchema,
    output: AcpProviderResponseSchema,
  })
  async createAcpProvider(@Input() data: CreateAcpProviderInput): Promise<AcpProviderEntity> {
    this.logger.info(`Creating ACP provider with name ${data.name}`);

    return await this.createAcpProviderUseCase.execute(data);
  }

  @Mutation({
    input: UpdateAcpProviderSchema,
    output: AcpProviderResponseSchema,
  })
  async updateAcpProvider(@Input() data: UpdateAcpProviderInput): Promise<AcpProviderEntity> {
    this.logger.info(`Updating ACP provider with id ${data.id}`);

    const { id, ...payload } = data;

    return await this.updateAcpProviderUseCase.execute(id, payload);
  }

  @Mutation({
    input: DeleteAcpProviderSchema,
    output: AcpProviderResponseSchema,
  })
  async deleteAcpProvider(@Input() data: DeleteAcpProviderInput): Promise<AcpProviderEntity> {
    this.logger.info(`Deleting ACP provider with id ${data.id}`);

    return await this.deleteAcpProviderUseCase.execute(data.id);
  }

  @Mutation({
    input: InstallFromRegistrySchema,
    output: AcpProviderResponseSchema,
  })
  async installFromRegistry(@Input() data: InstallFromRegistryInput): Promise<AcpProviderEntity> {
    this.logger.info(`Installing ACP provider from registry id ${data.registryId}`);

    return await this.installFromRegistryUseCase.execute(data.registryId);
  }

  @Mutation({
    input: TestAcpProviderSchema,
    output: TestAcpProviderResponseSchema,
  })
  async testAcpProvider(@Input() data: TestAcpProviderInput): Promise<TestAcpProviderResponse> {
    this.logger.info(`Testing ACP provider with id ${data.id}`);

    return await this.testAcpProviderUseCase.execute(data.id);
  }

  @Mutation({
    input: DiscoverAcpOptionsSchema,
    output: AcpDiscoveryResultResponseSchema,
  })
  async discoverOptions(@Input() data: DiscoverAcpOptionsInput): Promise<AcpDiscoveryResultResponse> {
    this.logger.info(`Discovering ACP options for command "${data.acpCommand}"`);

    const result = await this.acpStream.discoverOptions(data);

    this.logger.info(
      `Discovered ACP options: ${JSON.stringify({ ok: result.ok, configOptions: result.configOptions.length, hasModes: Boolean(result.modes) })}`,
    );

    return result;
  }
}
