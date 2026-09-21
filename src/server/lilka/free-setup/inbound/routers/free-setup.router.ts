import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { UUID } from '@/server/shared/types/uuid';
import { FreeSetupOrchestrator } from '../../domain/services/free-setup-orchestrator.service';
import {
  type ApplyFreeApiKeyInput,
  ApplyFreeApiKeyResponseSchema,
  ApplyFreeApiKeySchema,
  CompleteFreeOAuthResponseSchema,
  type FreeOAuthProviderInput,
  FreeOAuthProviderSchema,
  FreeSetupDescriptionSchema,
  InitFreeOAuthResponseSchema,
  type InstallFreeAcpInput,
  InstallFreeAcpResponseSchema,
  InstallFreeAcpSchema,
  LoginAllResponseSchema,
  type LoginFreeAcpInput,
  LoginFreeAcpResponseSchema,
  LoginFreeAcpSchema,
} from '../dtos/free-setup.dto';

/** tRPC surface for the "Configurar Lilka Free" wizard (maximum-automation onboarding). */
@Router()
export class FreeSetupRouter {
  constructor(
    @InjectPinoLogger(FreeSetupRouter.name)
    private readonly logger: PinoLogger,
    private readonly orchestrator: FreeSetupOrchestrator,
  ) {}

  @Query({ output: FreeSetupDescriptionSchema })
  async describeFreeSetup() {
    return this.orchestrator.describe();
  }

  @Mutation({ input: ApplyFreeApiKeySchema, output: ApplyFreeApiKeyResponseSchema })
  async applyFreeApiKey(@Input() data: ApplyFreeApiKeyInput) {
    this.logger.info(`Applying free-tier API key for ${data.provider}`);
    try {
      return await this.orchestrator.applyApiKey(data.provider, data.apiKey);
    } catch (error) {
      throw toTrpcError(error);
    }
  }

  @Mutation({ input: FreeOAuthProviderSchema, output: InitFreeOAuthResponseSchema })
  async initFreeOAuth(@Input() data: FreeOAuthProviderInput) {
    this.logger.info(`Initiating free OAuth flow for ${data.provider}`);
    try {
      return await this.orchestrator.initiateOAuth(data.provider);
    } catch (error) {
      throw toTrpcError(error);
    }
  }

  @Mutation({ input: FreeOAuthProviderSchema, output: CompleteFreeOAuthResponseSchema })
  async completeFreeOAuth(@Input() data: FreeOAuthProviderInput) {
    this.logger.info(`Completing free OAuth flow for ${data.provider}`);
    try {
      const result = await this.orchestrator.completeOAuth(data.provider);
      return { email: result.email ?? null, models: result.models };
    } catch (error) {
      throw toTrpcError(error);
    }
  }

  @Mutation({ input: InstallFreeAcpSchema, output: InstallFreeAcpResponseSchema })
  async installFreeAcp(@Input() data: InstallFreeAcpInput) {
    this.logger.info(`Installing free ACP agent ${data.registryId}`);
    try {
      const result = await this.orchestrator.installAcp(data.registryId);
      return { id: result.id, healthy: result.healthy, error: result.error ?? null };
    } catch (error) {
      throw toTrpcError(error);
    }
  }

  @Mutation({ input: LoginFreeAcpSchema, output: LoginFreeAcpResponseSchema })
  async loginFreeAcp(@Input() data: LoginFreeAcpInput) {
    this.logger.info(`Starting Console login for ACP provider ${data.id}`);
    try {
      return await this.orchestrator.loginAcp(data.id as UUID);
    } catch (error) {
      throw toTrpcError(error);
    }
  }

  @Mutation({ output: LoginAllResponseSchema })
  async loginAllFree() {
    this.logger.info('Running one-click login-all: install every ACP, start logins, report key sites + Copilot OAuth');
    try {
      return await this.orchestrator.loginAll();
    } catch (error) {
      throw toTrpcError(error);
    }
  }
}

function toTrpcError(error: unknown): TRPCError {
  const message = error instanceof Error ? error.message : String(error);
  return new TRPCError({ code: 'BAD_REQUEST', message, cause: error instanceof Error ? error : undefined });
}
