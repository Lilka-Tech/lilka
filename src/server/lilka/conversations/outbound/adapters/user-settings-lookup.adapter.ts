import { Inject, Injectable } from '@nestjs/common';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { UserSettingsLookupContract } from '../../domain/contracts/user-settings-lookup.contract';
import type { UserSettingsDefaults } from '../../domain/types/user-settings-defaults.type';

@Injectable()
export class UserSettingsLookupAdapter extends UserSettingsLookupContract {
  constructor(
    @Inject(GetOrCreateDefaultUserSettingsUseCase)
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
  ) {
    super();
  }

  async getOrCreateDefault(): Promise<UserSettingsDefaults> {
    const settings = await this.getOrCreateDefaultUserSettingsUseCase.execute();
    return {
      defaultTemperature: settings.defaultTemperature,
      defaultMaxTokens: settings.defaultMaxTokens,
      defaultTopP: settings.defaultTopP,
      defaultPresencePenalty: settings.defaultPresencePenalty,
      defaultFrequencyPenalty: settings.defaultFrequencyPenalty,
      defaultTimeout: settings.defaultTimeout,
    };
  }
}
