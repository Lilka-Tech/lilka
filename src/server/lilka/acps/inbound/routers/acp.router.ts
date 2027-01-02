import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { AcpWarmSessionService } from '@/server/lilka/messages/domain/services/acp-warm-session.service';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AcpAccountAuthService } from '../../domain/services/acp-account-auth.service';
import { AcpDelegationReceiptsService } from '../../domain/services/acp-delegation-receipts.service';
import { CreateAcpProviderUseCase } from '../../domain/use-cases/create-acp-provider.use-case';
import { DeleteAcpProviderUseCase } from '../../domain/use-cases/delete-acp-provider.use-case';
import { InstallFromRegistryUseCase } from '../../domain/use-cases/install-from-registry.use-case';
import { LoginAcpProviderUseCase } from '../../domain/use-cases/login-acp-provider.use-case';
import { QueryAcpProviderByIdUseCase } from '../../domain/use-cases/query-acp-provider-by-id.use-case';
import { QueryAcpProvidersUseCase } from '../../domain/use-cases/query-acp-providers.use-case';
import { QueryAcpRegistryUseCase } from '../../domain/use-cases/query-acp-registry.use-case';
import { TestAcpProviderUseCase } from '../../domain/use-cases/test-acp-provider.use-case';
import { UpdateAcpProviderUseCase } from '../../domain/use-cases/update-acp-provider.use-case';
import type {
  AcpAuthStatusResponse,
  AcpDiscoveryResultResponse,
  AcpRegistryCatalogResponse,
  AcpWarmSessionIdInput,
  AcpWarmSessionResponse,
  CheckAcpAuthStatusInput,
  CreateAcpProviderInput,
  DeleteAcpProviderInput,
  DiscoverAcpOptionsInput,
  EnsureAcpWarmSessionInput,
  InstallFromRegistryInput,
  LoginAcpProviderInput,
  LogoutAcpProviderInput,
  QueryAcpProviderByIdInput,
  SetAcpWarmSessionConfigOptionInput,
  TestAcpProviderInput,
  TestAcpProviderResponse,
  UpdateAcpProviderInput,
} from '../dtos/acp-provider.dto';
import {
  AcpAuthStatusResponseSchema,
  AcpDiscoveryResultResponseSchema,
  AcpProviderListResponseSchema,
  type AcpProviderResponse,
  AcpProviderResponseSchema,
  AcpRegistryCatalogResponseSchema,
  AcpWarmSessionIdSchema,
  AcpWarmSessionResponseSchema,
  CheckAcpAuthStatusSchema,
  CreateAcpProviderSchema,
  DeleteAcpProviderSchema,
  DiscoverAcpOptionsSchema,
  EnsureAcpWarmSessionSchema,
  HeartbeatAcpWarmSessionResponseSchema,
  InstallFromRegistrySchema,
  LoginAcpProviderResponseSchema,
  LoginAcpProviderSchema,
  LogoutAcpProviderResponseSchema,
  LogoutAcpProviderSchema,
  QueryAcpProviderByIdSchema,
  ReleaseAcpWarmSessionResponseSchema,
  SetAcpWarmSessionConfigOptionSchema,
  TestAcpProviderResponseSchema,
  TestAcpProviderSchema,
  toAcpProviderResponse,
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
    private readonly loginAcpProviderUseCase: LoginAcpProviderUseCase,
    private readonly accountAuthService: AcpAccountAuthService,
    private readonly testAcpProviderUseCase: TestAcpProviderUseCase,
    private readonly acpStream: AcpStreamAdapter,
    private readonly acpWarmSession: AcpWarmSessionService,
    private readonly receipts: AcpDelegationReceiptsService,
  ) {}

  @Query({
    input: z.object({
      projectId: z.uuid(),
      callerId: z.uuid(),
      limit: z.number().int().min(1).max(50).optional(),
      cursor: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    }),
  })
  queryDelegationReceipts(@Input() input: { projectId: string; callerId: string; limit?: number; cursor?: string }) {
    return this.receipts.list(input);
  }

  @Mutation({
    input: z.object({
      projectId: z.uuid(),
      callerId: z.uuid(),
      id: z.string().regex(/^[a-f0-9]{64}$/),
      expectedCreatedAt: z.string().min(1).max(100),
      confirmation: z.literal('close-unknown-without-reexecution'),
    }),
  })
  closeUnknownDelegationReceipt(
    @Input() input: { projectId: string; callerId: string; id: string; expectedCreatedAt: string; confirmation: 'close-unknown-without-reexecution' },
  ) {
    return this.receipts.closeUnknown(input);
  }

  @Query({
    output: AcpProviderListResponseSchema,
  })
  async queryAcpProviders(): Promise<AcpProviderResponse[]> {
    this.logger.info('Querying ACP providers');

    return (await this.queryAcpProvidersUseCase.execute()).map(toAcpProviderResponse);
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
  async queryAcpProviderById(@Input() data: QueryAcpProviderByIdInput): Promise<AcpProviderResponse> {
    this.logger.info(`Querying ACP provider with id ${data.id}`);

    return toAcpProviderResponse(await this.queryAcpProviderByIdUseCase.execute(data.id));
  }

  @Mutation({
    input: CreateAcpProviderSchema,
    output: AcpProviderResponseSchema,
  })
  async createAcpProvider(@Input() data: CreateAcpProviderInput): Promise<AcpProviderResponse> {
    this.logger.info(`Creating ACP provider with name ${data.name}`);

    try {
      return toAcpProviderResponse(await this.createAcpProviderUseCase.execute(data));
    } catch (error) {
      throwAcpMutationError(error);
    }
  }

  @Mutation({
    input: UpdateAcpProviderSchema,
    output: AcpProviderResponseSchema,
  })
  async updateAcpProvider(@Input() data: UpdateAcpProviderInput): Promise<AcpProviderResponse> {
    this.logger.info(`Updating ACP provider with id ${data.id}`);

    const { id, ...payload } = data;

    try {
      return toAcpProviderResponse(await this.updateAcpProviderUseCase.execute(id, payload));
    } catch (error) {
      throwAcpMutationError(error);
    }
  }

  @Mutation({
    input: DeleteAcpProviderSchema,
    output: AcpProviderResponseSchema,
  })
  async deleteAcpProvider(@Input() data: DeleteAcpProviderInput): Promise<AcpProviderResponse> {
    this.logger.info(`Deleting ACP provider with id ${data.id}`);

    try {
      return toAcpProviderResponse(await this.deleteAcpProviderUseCase.execute(data.id));
    } catch (error) {
      throwAcpMutationError(error);
    }
  }

  @Mutation({
    input: InstallFromRegistrySchema,
    output: AcpProviderResponseSchema,
  })
  async installFromRegistry(@Input() data: InstallFromRegistryInput): Promise<AcpProviderResponse> {
    this.logger.info(`Installing ACP provider from registry id ${data.registryId}`);

    return toAcpProviderResponse(
      await this.installFromRegistryUseCase.execute(data.registryId, {
        createNewInstance: data.createNewInstance,
        instanceName: data.instanceName,
        profileMode: data.profileMode,
        sharedHomeDir: data.sharedHomeDir,
      }),
    );
  }

  @Mutation({
    input: LoginAcpProviderSchema,
    output: LoginAcpProviderResponseSchema,
  })
  async loginAcpProvider(@Input() data: LoginAcpProviderInput): Promise<{ started: true }> {
    this.logger.info(`Starting ACP login for provider ${data.id}`);
    return await this.loginAcpProviderUseCase.execute(data.id, {
      email: data.email,
      authMethod: data.authMethod,
    });
  }

  @Mutation({
    input: LogoutAcpProviderSchema,
    output: LogoutAcpProviderResponseSchema,
  })
  async logoutAcpProvider(@Input() data: LogoutAcpProviderInput): Promise<{ loggedOut: true }> {
    this.logger.info(`Starting ACP logout for provider ${data.id}`);
    return await this.accountAuthService.logout(data.id);
  }

  @Query({
    input: CheckAcpAuthStatusSchema,
    output: AcpAuthStatusResponseSchema,
  })
  async checkAcpAuthStatus(@Input() data: CheckAcpAuthStatusInput): Promise<AcpAuthStatusResponse> {
    this.logger.info(`Checking ACP auth status for provider ${data.id}`);
    return await this.accountAuthService.checkAuthStatus(data.id);
  }

  @Mutation({
    input: TestAcpProviderSchema,
    output: TestAcpProviderResponseSchema,
  })
  async testAcpProvider(@Input() data: TestAcpProviderInput): Promise<TestAcpProviderResponse> {
    this.logger.info(`Testing ACP provider with id ${data.id}`);

    const result = await this.testAcpProviderUseCase.execute(data.id);
    const provider = toAcpProviderResponse(result.provider);
    return { ...result, error: result.ok ? null : (provider.lastTestError ?? 'ACP connection check failed'), provider } as unknown as TestAcpProviderResponse;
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

  @Mutation({
    input: EnsureAcpWarmSessionSchema,
    output: AcpWarmSessionResponseSchema,
  })
  async ensureWarmSession(@Input() data: EnsureAcpWarmSessionInput): Promise<AcpWarmSessionResponse> {
    this.logger.info(`Ensuring ACP warm session: ${JSON.stringify({ projectId: data.projectId, conversationId: data.conversationId, agentId: data.agentId })}`);
    return this.acpWarmSession.ensure(data);
  }

  @Mutation({
    input: AcpWarmSessionIdSchema,
    output: ReleaseAcpWarmSessionResponseSchema,
  })
  async releaseWarmSession(@Input() data: AcpWarmSessionIdInput): Promise<{ ok: boolean }> {
    this.logger.info(`Releasing ACP warm session warmSessionId="${data.warmSessionId}"`);
    await this.acpWarmSession.release(data.warmSessionId);
    return { ok: true };
  }

  @Mutation({
    input: AcpWarmSessionIdSchema,
    output: HeartbeatAcpWarmSessionResponseSchema,
  })
  async heartbeatWarmSession(@Input() data: AcpWarmSessionIdInput): Promise<{ ok: boolean; snapshot: AcpWarmSessionResponse | null }> {
    const ok = this.acpWarmSession.heartbeat(data.warmSessionId);
    return { ok, snapshot: ok ? this.acpWarmSession.getSnapshot(data.warmSessionId) : null };
  }

  @Mutation({
    input: SetAcpWarmSessionConfigOptionSchema,
    output: AcpWarmSessionResponseSchema,
  })
  async setWarmSessionConfigOption(@Input() data: SetAcpWarmSessionConfigOptionInput): Promise<AcpWarmSessionResponse> {
    this.logger.info(`Setting ACP warm session config option warmSessionId="${data.warmSessionId}" optionId="${data.optionId}" kind="${data.kind}"`);
    return this.acpWarmSession.applyConfigOption(data.warmSessionId, { optionId: data.optionId, value: data.value, kind: data.kind });
  }
}

function throwAcpMutationError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
