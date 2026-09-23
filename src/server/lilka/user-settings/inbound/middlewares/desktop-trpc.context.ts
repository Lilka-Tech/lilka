import { Injectable } from '@nestjs/common';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { UserSettingsRepository } from '../../domain/repositories/user-settings.repository';

export interface DesktopContextData extends Record<string, unknown> {
  userId: string | null;
}

/** Resolves identity from trusted installation state, never request input. */
@Injectable()
export class DesktopTrpcContext implements TRPCContext {
  constructor(private readonly settings: UserSettingsRepository) {}

  async create(_opts: ContextOptions): Promise<DesktopContextData> {
    const settings = await this.settings.findFirstWithPreferences();
    return { userId: settings?.activeAccountId ?? settings?.id ?? null };
  }
}
