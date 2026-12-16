import type { ChatComposerAttachment, CommandInvocation } from '@/client/lilka/features/chat/components/ChatComposer';

export type HomeOnboardingMode = 'lilka-free' | 'api-key' | 'acp';

export interface HomePendingOnboarding {
  text: string;
  agentId: string;
  mode: HomeOnboardingMode | null;
  selectedProviderId: string;
  isCustomProvider: boolean;
  customProviderName: string;
  customProviderBaseUrl: string;
  acpSearch: string;
  selectedAcpId: string;
  nameSavedValue: string | null;
}

const STORAGE_KEY = 'lilka:home:pending-onboarding';

let inMemoryPending: HomePendingOnboarding | null = null;
let inMemoryAttachments: ChatComposerAttachment[] = [];
let inMemoryCommand: CommandInvocation | undefined;

function isValidMode(value: unknown): value is HomeOnboardingMode {
  return value === 'lilka-free' || value === 'api-key' || value === 'acp';
}

function hasOnboardingProgress(state: HomePendingOnboarding): boolean {
  return Boolean(
    state.text.trim() ||
      inMemoryAttachments.length > 0 ||
      state.mode ||
      state.selectedProviderId ||
      state.isCustomProvider ||
      state.customProviderName.trim() ||
      state.customProviderBaseUrl.trim() ||
      state.acpSearch.trim() ||
      state.selectedAcpId ||
      state.nameSavedValue,
  );
}

function normalizeStored(raw: unknown): HomePendingOnboarding | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const normalized: HomePendingOnboarding = {
    text: typeof record.text === 'string' ? record.text : '',
    agentId: typeof record.agentId === 'string' ? record.agentId : '',
    mode: isValidMode(record.mode) ? record.mode : null,
    selectedProviderId: typeof record.selectedProviderId === 'string' ? record.selectedProviderId : '',
    isCustomProvider: Boolean(record.isCustomProvider),
    customProviderName: typeof record.customProviderName === 'string' ? record.customProviderName : '',
    customProviderBaseUrl: typeof record.customProviderBaseUrl === 'string' ? record.customProviderBaseUrl : '',
    acpSearch: typeof record.acpSearch === 'string' ? record.acpSearch : '',
    selectedAcpId: typeof record.selectedAcpId === 'string' ? record.selectedAcpId : '',
    nameSavedValue: typeof record.nameSavedValue === 'string' && record.nameSavedValue.trim() ? record.nameSavedValue.trim() : null,
  };
  return hasOnboardingProgress(normalized) ? normalized : null;
}

export function createPendingOnboarding(input: { text: string; agentId?: string }): HomePendingOnboarding {
  return {
    text: input.text,
    agentId: input.agentId ?? '',
    mode: null,
    selectedProviderId: '',
    isCustomProvider: false,
    customProviderName: '',
    customProviderBaseUrl: '',
    acpSearch: '',
    selectedAcpId: '',
    nameSavedValue: null,
  };
}

export function createProactiveOnboarding(agentId?: string): HomePendingOnboarding {
  return createPendingOnboarding({ text: '', agentId });
}

export function hasPendingOnboardingMessage(state: HomePendingOnboarding | null | undefined): boolean {
  return Boolean(state && (state.text.trim().length > 0 || inMemoryAttachments.length > 0));
}

export function readHomePendingOnboarding(): HomePendingOnboarding | null {
  if (inMemoryPending) return inMemoryPending;
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = normalizeStored(JSON.parse(raw));
    inMemoryPending = parsed;
    return parsed;
  } catch {
    return null;
  }
}

export function writeHomePendingOnboarding(state: HomePendingOnboarding | null): void {
  inMemoryPending = state;
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (!state) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors; in-memory state still preserves navigation.
  }
}

export function patchHomePendingOnboarding(patch: Partial<HomePendingOnboarding>, fallbackAgentId?: string): HomePendingOnboarding | null {
  const current = readHomePendingOnboarding() ?? createProactiveOnboarding(fallbackAgentId);
  const next: HomePendingOnboarding = { ...current, ...patch };
  writeHomePendingOnboarding(next);
  return next;
}

export function setHomePendingAttachments(attachments: ChatComposerAttachment[], command?: CommandInvocation): void {
  inMemoryAttachments = attachments;
  inMemoryCommand = command;
}

export function readHomePendingAttachments(): { attachments: ChatComposerAttachment[]; command?: CommandInvocation } {
  return { attachments: inMemoryAttachments, command: inMemoryCommand };
}

export function clearHomePendingOnboarding(): void {
  inMemoryAttachments = [];
  inMemoryCommand = undefined;
  writeHomePendingOnboarding(null);
}
