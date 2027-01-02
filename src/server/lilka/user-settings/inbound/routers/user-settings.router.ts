import { ConflictException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type AddModelPreferenceInput,
  AddModelPreferenceSchema,
  ModelPreferenceListResponseSchema,
  ModelPreferenceResponseSchema,
  QueryModelPreferencesSchema,
  QueryUserSettingsSchema,
  type RemoveModelPreferenceInput,
  RemoveModelPreferenceResponseSchema,
  RemoveModelPreferenceSchema,
  type SaveRemotePreferencesInput,
  SaveRemotePreferencesSchema,
  type SyncActiveAccountInput,
  SyncActiveAccountSchema,
  toModelPreferenceListResponse,
  toModelPreferenceResponse,
  toUserSettingsResponse,
  type UpdateUserSettingsInput,
  UpdateUserSettingsSchema,
  UserSettingsResponseSchema,
} from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';
import { ModelTierMappingSchema, ModelTierSchema } from '@/server/shared/dotagents/dotagents-user-config.schema';
import { IdentityLinkRepository } from '../../domain/repositories/identity-link.repository';
import type { UserSettingsUpdateData } from '../../domain/repositories/user-settings.repository';
import { ModelTierResolverService } from '../../domain/services/model-tier-resolver.service';
import { UserConfigFileService } from '../../domain/services/user-config-file.service';
import { AddModelPreferenceUseCase } from '../../domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '../../domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from '../../domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from '../../domain/use-cases/query-model-preferences.use-case';
import { RemoveModelPreferenceUseCase } from '../../domain/use-cases/remove-model-preference.use-case';
import { UpdateUserSettingsUseCase } from '../../domain/use-cases/update-user-settings.use-case';

@Router()
export class UserSettingsRouter {
  private accountSyncRevision = 0;
  private accountSyncQueue: Promise<unknown> = Promise.resolve();
  constructor(
    @InjectPinoLogger(UserSettingsRouter.name)
    private readonly logger: PinoLogger,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
    private readonly getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase,
    private readonly updateUserSettingsUseCase: UpdateUserSettingsUseCase,
    private readonly addModelPreferenceUseCase: AddModelPreferenceUseCase,
    private readonly removeModelPreferenceUseCase: RemoveModelPreferenceUseCase,
    private readonly queryModelPreferencesUseCase: QueryModelPreferencesUseCase,
    private readonly identityLinkRepository: IdentityLinkRepository,
    private readonly userConfig: UserConfigFileService,
    private readonly modelTiers: ModelTierResolverService,
  ) {}

  // biome-ignore-start lint/style/useNamingConvention: portable DotAgents YAML keys use snake_case
  @Query({
    output: z.object({
      providers: z.array(
        z.object({
          id: z.string(),
          name: z.string().optional(),
          base_url: z.string().optional(),
          models: z.array(z.string()),
          default_model: z.string().optional(),
          has_api_key: z.boolean(),
        }),
      ),
      tiers: ModelTierMappingSchema,
      envDrift: z.object({ missingInEnv: z.array(z.string()), missingInExample: z.array(z.string()), extraInEnv: z.array(z.string()) }),
    }),
  })
  async readDotAgentsConfig() {
    const config = await this.userConfig.read();
    return {
      providers: config.providers.map(({ api_key, ...provider }) => ({ ...provider, has_api_key: Boolean(api_key) })),
      tiers: config.tiers,
      envDrift: await this.userConfig.envDrift(),
    };
  }
  // biome-ignore-end lint/style/useNamingConvention: end of portable key block

  @Query({
    output: z.array(z.object({ tier: ModelTierSchema, effectiveTier: ModelTierSchema, reference: z.string(), providerId: z.string(), modelName: z.string() })),
  })
  async readDotAgentsTiers() {
    return this.modelTiers.resolveAll();
  }

  @Mutation({
    input: z.object({ tier: ModelTierSchema, value: z.string().trim().min(1).nullable() }),
    output: ModelTierMappingSchema,
  })
  async saveDotAgentsTier(@Input() data: { tier: z.infer<typeof ModelTierSchema>; value: string | null }) {
    return (await this.userConfig.setTier(data.tier, data.value)).tiers;
  }

  @Query({
    input: QueryUserSettingsSchema,
    output: UserSettingsResponseSchema,
  })
  async queryUserSettings(@Input() id?: string) {
    this.logger.info(id ? `Querying user settings with id ${id}` : 'Querying default user settings');

    const settings = id ? await this.getUserSettingsByIdUseCase.execute(id) : await this.getOrCreateDefaultUserSettingsUseCase.execute();

    return toUserSettingsResponse(settings);
  }

  @Mutation({
    input: UpdateUserSettingsSchema,
    output: UserSettingsResponseSchema.nullable(),
  })
  async updateUserSettings(@Input() data: UpdateUserSettingsInput) {
    this.logger.info(`Updating user settings with id ${data.id}`);

    const settings = await this.updateUserSettingsUseCase.execute(data);

    return settings ? toUserSettingsResponse(settings) : null;
  }

  @Mutation({
    input: AddModelPreferenceSchema,
    output: ModelPreferenceResponseSchema,
  })
  async addModelPreference(@Input() data: AddModelPreferenceInput) {
    this.logger.info(`Adding model preference to settings ${data.settingsId}`);

    const preference = await this.addModelPreferenceUseCase.execute(data);

    return toModelPreferenceResponse(preference, data.settingsId);
  }

  @Mutation({
    input: RemoveModelPreferenceSchema,
    output: RemoveModelPreferenceResponseSchema,
  })
  async removeModelPreference(@Input() data: RemoveModelPreferenceInput) {
    this.logger.info(`Removing model preference ${data.preferenceId}`);

    return this.removeModelPreferenceUseCase.execute(data);
  }

  @Query({
    input: QueryModelPreferencesSchema,
    output: ModelPreferenceListResponseSchema,
  })
  async queryModelPreferences(@Input() settingsId: string) {
    this.logger.info(`Querying model preferences for settings ${settingsId}`);

    const preferences = await this.queryModelPreferencesUseCase.execute(settingsId);

    return toModelPreferenceListResponse(preferences, settingsId);
  }

  @Mutation({
    input: SaveRemotePreferencesSchema,
    output: UserSettingsResponseSchema,
  })
  async saveRemotePreferences(@Input() data: SaveRemotePreferencesInput) {
    this.logger.info('Saving remote preferences locally');

    const settings = await this.getOrCreateDefaultUserSettingsUseCase.execute();
    const payload: UserSettingsUpdateData = { id: settings.id };
    if (data.defaultTemperature !== undefined) payload.defaultTemperature = data.defaultTemperature;
    if (data.defaultTopP != null) payload.defaultTopP = data.defaultTopP;
    if (data.defaultPresencePenalty != null) payload.defaultPresencePenalty = data.defaultPresencePenalty;
    if (data.defaultFrequencyPenalty != null) payload.defaultFrequencyPenalty = data.defaultFrequencyPenalty;
    if (data.defaultTimeout != null) payload.defaultTimeout = data.defaultTimeout;
    const updated = await this.updateUserSettingsUseCase.execute(payload);

    return toUserSettingsResponse(updated ?? settings);
  }

  @Mutation({ input: SyncActiveAccountSchema, output: UserSettingsResponseSchema })
  async syncActiveAccount(@Input() data: SyncActiveAccountInput) {
    const revision = data.clientRevision;
    const stale = () => new ConflictException('Active account synchronization is stale; refresh before changing identity');
    // Older clients remain compatible until ordered identity sync is first used.
    // Once enabled, an unversioned request cannot overwrite a newer account.
    if (revision === undefined ? this.accountSyncRevision > 0 : !Number.isSafeInteger(revision) || revision <= this.accountSyncRevision) throw stale();
    if (revision !== undefined) this.accountSyncRevision = revision;
    const assertLatest = () => {
      if (revision === undefined ? this.accountSyncRevision > 0 : revision !== this.accountSyncRevision) throw stale();
    };
    const operation = this.accountSyncQueue
      .catch(() => undefined)
      .then(async () => {
        assertLatest();
        const settings = await this.getOrCreateDefaultUserSettingsUseCase.execute();
        assertLatest();
        const displayName = data.displayName?.trim() || null;
        await this.updateUserSettingsUseCase.execute({
          id: settings.id,
          activeAccountId: data.userId,
          activeAccountName: data.userId ? displayName : null,
        });
        assertLatest();
        if (data.userId) await this.identityLinkRepository.link(settings.id, data.userId, displayName);
        assertLatest();
        return toUserSettingsResponse({ ...settings, activeAccountId: data.userId, activeAccountName: data.userId ? displayName : null });
      });
    this.accountSyncQueue = operation;
    return operation;
  }
}
