import { Injectable } from '@nestjs/common';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import {
  type AmbientCaptureConfig,
  type AmbientCaptureConfigPatch,
  AmbientCaptureConfigSchema,
  type MeetingPolicy,
  normalizeAmbientCaptureConfig,
} from '@/shared/models/ambient-capture.schema';
import type { CapabilityModelSlot } from '@/shared/models/capability-defaults.schema';
import {
  type AmbientNativePermissions,
  type AppleIntelligenceAvailability,
  loadAmbientNativeAddon,
  type NativeAudioInputDevice,
  type NativeAudioProcessActivity,
} from '../../outbound/ambient-native.loader';

export interface AmbientCapabilitySlotsStatus {
  transcription: string | null;
  audioInput: string | null;
  audioGeneration: string | null;
  transcriptCleanup: string | null;
  imageInput: string | null;
  videoInput: string | null;
  embeddings: string | null;
  decisions: string | null;
  live: string | null;
}

export interface CleanupCapabilitiesReport {
  appleIntelligence: AppleIntelligenceAvailability;
  catalogModelConfigured: boolean;
  catalogModelId: string | null;
  effectiveDefault: 'catalog_model' | 'apple_intelligence' | 'deterministic';
}

const DEFAULT_UNSUPPORTED_PERMISSIONS: AmbientNativePermissions = {
  platform: process.platform,
  accessibility: false,
  screenRecording: false,
  microphone: 'unsupported',
  systemAudioSupported: false,
};

const DEFAULT_UNAVAILABLE_AI: AppleIntelligenceAvailability = {
  available: false,
  code: 'addon_unavailable',
  reason: 'Ambient native module is not loaded on this host.',
};

function resolveTriggerForDictationMode(mode: AmbientCaptureConfig['dictationMode'], currentTrigger: AmbientCaptureConfig['dictationHotkey']) {
  if (mode === 'hold') return 'hold' as const;
  return currentTrigger?.trigger === 'double_tap' ? ('double_tap' as const) : ('tap' as const);
}

function syncDictationHotkeyAndMode(current: AmbientCaptureConfig, patch: Partial<AmbientCaptureConfigPatch>) {
  if (patch.dictationHotkey && patch.dictationMode === undefined) {
    return {
      dictationHotkey: patch.dictationHotkey,
      dictationMode: patch.dictationHotkey.trigger === 'hold' ? ('hold' as const) : ('toggle' as const),
    };
  }
  const dictationHotkey = patch.dictationHotkey !== undefined ? patch.dictationHotkey : current.dictationHotkey;
  const dictationMode = patch.dictationMode ?? current.dictationMode;
  if (patch.dictationMode !== undefined && patch.dictationHotkey === undefined && current.dictationHotkey) {
    return {
      dictationMode,
      dictationHotkey: { ...current.dictationHotkey, trigger: resolveTriggerForDictationMode(dictationMode, current.dictationHotkey) },
    };
  }
  return { dictationHotkey, dictationMode };
}

@Injectable()
export class AmbientSettingsService {
  constructor(
    private readonly getSettings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly updateSettings: UpdateUserSettingsUseCase,
  ) {}

  async getConfig(): Promise<AmbientCaptureConfig> {
    const settings = await this.getSettings.execute();
    return normalizeAmbientCaptureConfig(settings.ambientCaptureConfig);
  }

  async updateConfig(patch: Partial<AmbientCaptureConfigPatch>): Promise<AmbientCaptureConfig> {
    const settings = await this.getSettings.execute();
    const current = normalizeAmbientCaptureConfig(settings.ambientCaptureConfig);
    const { dictationHotkey, dictationMode } = syncDictationHotkeyAndMode(current, patch);
    const merged = AmbientCaptureConfigSchema.parse({
      ...current,
      ...patch,
      dictationMode,
      dictationHotkey,
      meetingAppPolicies: {
        ...current.meetingAppPolicies,
        ...(patch.meetingAppPolicies ?? {}),
      },
      handoff: patch.handoff
        ? {
            ...current.handoff,
            ...patch.handoff,
            slots: {
              ...current.handoff.slots,
              ...(patch.handoff.slots ?? {}),
            },
          }
        : current.handoff,
    });
    await this.updateSettings.execute({
      id: settings.id,
      ambientCaptureConfig: merged,
    });
    return merged;
  }

  async setMeetingPolicy(providerKey: string, policy: MeetingPolicy | null): Promise<AmbientCaptureConfig> {
    const settings = await this.getSettings.execute();
    const current = normalizeAmbientCaptureConfig(settings.ambientCaptureConfig);
    const nextPolicies: Record<string, MeetingPolicy> = { ...current.meetingAppPolicies };
    if (policy === null) {
      delete nextPolicies[providerKey];
    } else {
      nextPolicies[providerKey] = policy;
    }
    const merged = AmbientCaptureConfigSchema.parse({
      ...current,
      meetingAppPolicies: nextPolicies,
    });
    await this.updateSettings.execute({
      id: settings.id,
      ambientCaptureConfig: merged,
    });
    return merged;
  }

  async rememberLastMeetingProject(projectId: string): Promise<void> {
    await this.updateConfig({ lastMeetingProjectId: projectId });
  }

  async getGlobalModelSlots(): Promise<AmbientCapabilitySlotsStatus> {
    const settings = await this.getSettings.execute();
    const map = settings.defaultCapabilityModels ?? {};
    const slotModel = (slot: CapabilityModelSlot): string | null => map[slot]?.modelId ?? null;
    return {
      transcription: slotModel('transcription') ?? settings.transcriptionModelId ?? null,
      audioInput: slotModel('audioInput'),
      audioGeneration: slotModel('audioGeneration'),
      transcriptCleanup: slotModel('transcriptCleanup'),
      imageInput: slotModel('imageInput'),
      videoInput: slotModel('videoInput'),
      embeddings: slotModel('embeddings') ?? settings.embeddingModelId ?? null,
      decisions: slotModel('decisions'),
      live: slotModel('live'),
    };
  }

  async getTranscriptionLanguage(): Promise<string | null> {
    const settings = await this.getSettings.execute();
    return settings.transcriptionLanguage?.trim() || null;
  }

  getPermissions(): AmbientNativePermissions {
    const addon = loadAmbientNativeAddon();
    if (!addon) return DEFAULT_UNSUPPORTED_PERMISSIONS;
    try {
      return JSON.parse(addon.checkPermissionsJson()) as AmbientNativePermissions;
    } catch {
      return DEFAULT_UNSUPPORTED_PERMISSIONS;
    }
  }

  openSystemSettingsPane(kind: 'accessibility' | 'screen_recording' | 'microphone' | 'system_audio'): boolean {
    const addon = loadAmbientNativeAddon();
    if (!addon) return false;
    try {
      return addon.openSystemSettingsPane(kind);
    } catch {
      return false;
    }
  }

  requestScreenCaptureAccess(): boolean {
    const addon = loadAmbientNativeAddon();
    if (!addon) return false;
    try {
      return addon.requestScreenCaptureAccess();
    } catch {
      return false;
    }
  }

  listAudioInputs(): NativeAudioInputDevice[] {
    const addon = loadAmbientNativeAddon();
    if (!addon) return [];
    try {
      return JSON.parse(addon.listAudioInputsJson()) as NativeAudioInputDevice[];
    } catch {
      return [];
    }
  }

  listAudioProcesses(): NativeAudioProcessActivity[] {
    const addon = loadAmbientNativeAddon();
    if (!addon) return [];
    try {
      return JSON.parse(addon.listAudioProcessesJson()) as NativeAudioProcessActivity[];
    } catch {
      return [];
    }
  }

  getAppleIntelligenceAvailability(): AppleIntelligenceAvailability {
    const addon = loadAmbientNativeAddon();
    if (!addon) return DEFAULT_UNAVAILABLE_AI;
    try {
      return JSON.parse(addon.appleIntelligenceAvailabilityJson()) as AppleIntelligenceAvailability;
    } catch {
      return DEFAULT_UNAVAILABLE_AI;
    }
  }

  async getCleanupCapabilities(): Promise<CleanupCapabilitiesReport> {
    const [ai, slots] = await Promise.all([Promise.resolve(this.getAppleIntelligenceAvailability()), this.getGlobalModelSlots()]);
    const catalogModelId = slots.transcriptCleanup;
    const effectiveDefault = catalogModelId ? 'catalog_model' : ai.available ? 'apple_intelligence' : 'deterministic';
    return {
      appleIntelligence: ai,
      catalogModelConfigured: Boolean(catalogModelId),
      catalogModelId,
      effectiveDefault,
    };
  }
}
