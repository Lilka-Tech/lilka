import { Injectable } from '@nestjs/common';
import type { UsageCollectorSettingsEntity } from '../entities/usage-collector-settings.entity';
import { EXTERNAL_USAGE_SOURCES, LIVE_QUOTA_PROVIDERS } from '../enums/usage-source-kind.enum';
import { UsageStoreRepository } from '../repositories/usage-store.repository';
import { resolveTimezone } from '../services/usage-time-bucket.helper';

export type UsageCollectorSettingsView = {
  id: string;
  externalSyncEnabled: boolean;
  enabledSources: Record<string, boolean>;
  liveQuotasEnabled: boolean;
  enabledQuotaProbes: Record<string, boolean>;
  timezone: string | null;
  effectiveTimezone: string;
  updatedAt: string;
};

export type UpdateUsageCollectorSettingsInput = {
  externalSyncEnabled?: boolean;
  enabledSources?: Record<string, boolean | undefined>;
  liveQuotasEnabled?: boolean;
  enabledQuotaProbes?: Record<string, boolean | undefined>;
  timezone?: string | null;
};

const DEFAULT_SETTINGS_ID = 'default';

export function isExternalUsageDisabledByEnv(): boolean {
  return process.env.LILKA_DISABLE_EXTERNAL_USAGE_COLLECTORS === 'true' || Boolean(process.env.LILKA_E2E_PORT);
}

function shouldDisableExternalByDefault(): boolean {
  return process.env.NODE_ENV === 'test' || isExternalUsageDisabledByEnv();
}

function buildDefaultBooleanMap(keys: readonly string[]): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const key of keys) {
    map[key] = true;
  }
  return map;
}

function pickAllowedBooleans(
  allowedKeys: readonly string[],
  base: Readonly<Record<string, boolean>>,
  overrides?: Record<string, boolean | undefined> | null,
): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  const hasOverrides = overrides != null && typeof overrides === 'object';
  for (const key of allowedKeys) {
    const candidate = hasOverrides ? overrides[key] : undefined;
    result[key] = typeof candidate === 'boolean' ? candidate : (base[key] ?? true);
  }
  return result;
}

function resolveNextTimezone(inputTimezone: string | null | undefined, currentTimezone: string | null): string | null {
  if (inputTimezone === undefined) return currentTimezone;
  const trimmed = inputTimezone?.trim() ?? '';
  return trimmed ? resolveTimezone(trimmed) : null;
}

function toView(entity: UsageCollectorSettingsEntity): UsageCollectorSettingsView {
  const timezone = entity.timezone?.trim() || null;
  const defaultSources = buildDefaultBooleanMap(EXTERNAL_USAGE_SOURCES);
  const defaultProbes = buildDefaultBooleanMap(LIVE_QUOTA_PROVIDERS);
  return {
    id: entity.id,
    externalSyncEnabled: entity.externalSyncEnabled,
    enabledSources: pickAllowedBooleans(EXTERNAL_USAGE_SOURCES, defaultSources, entity.enabledSources),
    liveQuotasEnabled: entity.liveQuotasEnabled,
    enabledQuotaProbes: pickAllowedBooleans(LIVE_QUOTA_PROVIDERS, defaultProbes, entity.enabledQuotaProbes),
    timezone,
    effectiveTimezone: resolveTimezone(timezone),
    updatedAt: (entity.updatedAt instanceof Date ? entity.updatedAt : new Date()).toISOString(),
  };
}

@Injectable()
export class ManageUsageCollectorSettingsUseCase {
  constructor(private readonly store: UsageStoreRepository) {}

  async get(): Promise<UsageCollectorSettingsView> {
    let entity = await this.store.findCollectorSettings(DEFAULT_SETTINGS_ID);
    if (!entity) {
      const disabledByDefault = shouldDisableExternalByDefault();
      entity = await this.store.saveCollectorSettings({
        id: DEFAULT_SETTINGS_ID,
        externalSyncEnabled: !disabledByDefault,
        enabledSources: buildDefaultBooleanMap(EXTERNAL_USAGE_SOURCES),
        liveQuotasEnabled: !disabledByDefault,
        enabledQuotaProbes: buildDefaultBooleanMap(LIVE_QUOTA_PROVIDERS),
        timezone: null,
      });
    }
    return toView(entity);
  }

  async update(input: UpdateUsageCollectorSettingsInput): Promise<UsageCollectorSettingsView> {
    const current = await this.get();
    const existing = await this.store.findCollectorSettings(DEFAULT_SETTINGS_ID);
    const saved = await this.store.saveCollectorSettings({
      ...(existing ?? {}),
      id: DEFAULT_SETTINGS_ID,
      externalSyncEnabled: input.externalSyncEnabled ?? current.externalSyncEnabled,
      enabledSources: pickAllowedBooleans(EXTERNAL_USAGE_SOURCES, current.enabledSources, input.enabledSources),
      liveQuotasEnabled: input.liveQuotasEnabled ?? current.liveQuotasEnabled,
      enabledQuotaProbes: pickAllowedBooleans(LIVE_QUOTA_PROVIDERS, current.enabledQuotaProbes, input.enabledQuotaProbes),
      timezone: resolveNextTimezone(input.timezone, current.timezone),
    });
    return toView(saved);
  }
}
