import { UserSettingsRepository } from '../../domain/repositories/user-settings.repository';
import { Injectable } from '@nestjs/common';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { GetOrCreateDefaultUserSettingsUseCase } from '../../domain/use-cases/get-or-create-default-user-settings.use-case';

export interface DesktopContextData extends Record<string, unknown> {
  userId: string | null;
}

/** Resolves identity from trusted installation state, never request input. */
@Injectable()
export class DesktopTrpcContext implements TRPCContext {
  constructor(private readonly repository: UserSettingsRepository, private readonly settings: GetOrCreateDefaultUserSettingsUseCase) {}

  async create(_opts: ContextOptions): Promise<DesktopContextData> {
    const settings = (await this.repository.findFirstWithPreferences()) ?? (await this.settings.execute());
    return { userId: settings?.activeAccountId ?? settings?.id ?? null };
  }
}
