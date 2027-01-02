import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IpcMainInvokeEvent, WebContents } from 'electron';
import { parse as parseYaml } from 'yaml';
import { resolveDotAgentsUserRoot } from '../../../server/shared/helpers/dotagents-home.helper';
import { generateStrongPassword } from '../../../shared/vault-providers/password-generator';
import { VaultProviderRegistry } from '../../../shared/vault-providers/vault-provider.registry';
import type {
  PasswordRecipe,
  VaultProviderAdapter,
  VaultProviderHealthStatus,
  VaultSummary,
  WebLoginAutofillProviderCapability,
  WebLoginCandidate,
} from '../../../shared/vault-providers/vault-provider.types';
import { VaultProvidersUserConfigSchema } from '../../../shared/vault-providers/vault-provider-config.schema';
import { filterAndRankLoginCandidates } from '../../../shared/vault-providers/vault-reference';
import { resolveWorkBrowserWebContents } from './work-browser-tab-registry';

const AUTOFILL_CACHE_TTL_MS = 5 * 60_000;

const WORK_BROWSER_AUTOFILL_IPC_CHANNELS = [
  'work-browser-autofill-status',
  'work-browser-autofill-list-for-url',
  'work-browser-autofill-unlock',
  'work-browser-autofill-lock',
  'work-browser-autofill-list-vaults',
  'work-browser-autofill-generate-password',
  'work-browser-autofill-fill',
  'work-browser-autofill-copy-totp',
  'work-browser-autofill-create-and-fill',
] as const;

export interface AutofillStatusResponse {
  enabled: boolean;
  configured: boolean;
  unlocked: boolean;
  providerId: string | null;
  providerLabel: string | null;
  defaultVault: string | null;
  healthStatus: VaultProviderHealthStatus | 'unconfigured';
}

export interface AutofillListResponse {
  unlocked: boolean;
  candidates: WebLoginCandidate[];
}

export interface AutofillUnlockResponse {
  unlocked: boolean;
  candidates: WebLoginCandidate[];
  vaults: VaultSummary[];
}

export interface AutofillFillInput {
  projectId: string;
  tabId: string;
  expectedOrigin: string;
  fieldToken: string;
  itemId: string;
  vaultId?: string;
}

export interface AutofillCreateAndFillInput {
  projectId: string;
  tabId: string;
  expectedOrigin: string;
  fieldToken: string;
  title: string;
  url: string;
  username: string;
  password: string;
  vaultId?: string;
}

function assertTrustedWindowSender(event: IpcMainInvokeEvent): void {
  if (event?.sender && typeof event.sender.getType === 'function' && event.sender.getType() === 'webview') {
    throw new Error('Work Browser autofill IPC cannot be called from a guest webview');
  }
}

export function verifyExpectedOrigin(currentUrl: string, expectedOrigin: string): boolean {
  try {
    const expected = new URL(expectedOrigin).origin;
    const current = new URL(currentUrl).origin;
    return expected !== 'null' && current === expected;
  } catch {
    return false;
  }
}

interface MetadataCache {
  providerId: string;
  entries: WebLoginCandidate[];
  vaults: VaultSummary[];
  loadedAt: number;
}

interface AutofillControllerDeps {
  loadRegistry: () => VaultProviderRegistry;
  isProjectAutofillEnabled: (projectId: string) => boolean;
  resolveWebContents: (projectId: string, tabId: string) => Pick<WebContents, 'getURL' | 'send' | 'isDestroyed'> | null;
  copyToClipboard: (value: string) => void;
  now?: () => number;
}

export interface WorkBrowserAutofillController {
  getStatus(projectId: string): AutofillStatusResponse;
  listForUrl(projectId: string, url: string, query?: string): AutofillListResponse;
  unlock(projectId: string, url: string): Promise<AutofillUnlockResponse>;
  lock(): { unlocked: false };
  listVaults(): Promise<VaultSummary[]>;
  generatePassword(recipe?: PasswordRecipe): { password: string };
  fill(input: AutofillFillInput): Promise<{ ok: true; hasTotp: boolean }>;
  copyTotp(input: { itemId: string; vaultId?: string }): Promise<{ ok: boolean }>;
  createAndFill(input: AutofillCreateAndFillInput): Promise<{ ok: true; item: WebLoginCandidate }>;
  clearCache(): void;
}

function loadDefaultRegistry(): VaultProviderRegistry {
  try {
    const configPath = join(resolveDotAgentsUserRoot(), 'config.yaml');
    const source = readFileSync(configPath, 'utf8');
    const parsed = parseYaml(source);
    const rawVaultProviders = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).vault_providers : undefined;
    const result = VaultProvidersUserConfigSchema.safeParse(rawVaultProviders);
    return new VaultProviderRegistry(result.success ? result.data : undefined);
  } catch {
    return new VaultProviderRegistry();
  }
}

export function createAutofillController(deps: AutofillControllerDeps): WorkBrowserAutofillController {
  const now = deps.now ?? Date.now;
  let cache: MetadataCache | null = null;

  const isCacheValid = (providerId: string): boolean => Boolean(cache && cache.providerId === providerId && now() - cache.loadedAt < AUTOFILL_CACHE_TTL_MS);

  const requireProvider = (): {
    provider: VaultProviderAdapter & WebLoginAutofillProviderCapability;
    defaultVault: string | null;
  } => {
    const registry = deps.loadRegistry();
    const config = registry.getBrowserProviderConfig();
    if (!config || !config.enabled) {
      throw new Error('No vault provider is enabled for Work Browser autofill.');
    }
    const provider = registry.getBrowserAutofillProvider(config.id);
    if (!provider) {
      throw new Error('Configured vault provider does not support Web Login autofill.');
    }
    return { provider, defaultVault: config.default_vault ?? null };
  };

  const resolveTrustedGuest = (projectId: string, tabId: string, expectedOrigin: string) => {
    const wc = deps.resolveWebContents(projectId, tabId);
    if (!wc || wc.isDestroyed()) {
      throw new Error('Target Work Browser tab is no longer available.');
    }
    const currentUrl = wc.getURL();
    if (!verifyExpectedOrigin(currentUrl, expectedOrigin)) {
      throw new Error('Autofill aborted because the page origin changed.');
    }
    return wc;
  };

  return {
    getStatus(projectId: string): AutofillStatusResponse {
      const enabled = deps.isProjectAutofillEnabled(projectId);
      const registry = deps.loadRegistry();
      const config = registry.getBrowserProviderConfig();
      if (!config || !config.enabled) {
        return {
          enabled,
          configured: false,
          unlocked: false,
          providerId: null,
          providerLabel: null,
          defaultVault: null,
          healthStatus: 'unconfigured',
        };
      }
      const unlocked = isCacheValid(config.id);
      return {
        enabled,
        configured: true,
        unlocked,
        providerId: config.id,
        providerLabel: config.label ?? config.id,
        defaultVault: config.default_vault ?? null,
        healthStatus: unlocked ? 'ready' : 'locked',
      };
    },

    listForUrl(_projectId: string, url: string, query?: string): AutofillListResponse {
      const registry = deps.loadRegistry();
      const config = registry.getBrowserProviderConfig();
      if (!config || !config.enabled || !isCacheValid(config.id) || !cache) {
        return { unlocked: false, candidates: [] };
      }
      return {
        unlocked: true,
        candidates: filterAndRankLoginCandidates(url, cache.entries, query),
      };
    },

    async unlock(_projectId: string, url: string): Promise<AutofillUnlockResponse> {
      const { provider, defaultVault } = requireProvider();
      // Metadata-only cache (no passwords). Single Touch ID prompt populates candidates and vaults.
      const entries = await provider.listLoginMetadata(defaultVault ?? undefined);
      const vaults = await provider.listVaults().catch(() => [] as VaultSummary[]);
      cache = {
        providerId: provider.id,
        entries,
        vaults,
        loadedAt: now(),
      };
      return {
        unlocked: true,
        candidates: filterAndRankLoginCandidates(url, entries),
        vaults,
      };
    },

    lock(): { unlocked: false } {
      cache = null;
      return { unlocked: false };
    },

    async listVaults(): Promise<VaultSummary[]> {
      const { provider } = requireProvider();
      if (isCacheValid(provider.id) && cache && cache.vaults.length > 0) {
        return cache.vaults;
      }
      const vaults = await provider.listVaults();
      if (cache && cache.providerId === provider.id) {
        cache = { ...cache, vaults };
      }
      return vaults;
    },

    generatePassword(recipe?: PasswordRecipe): { password: string } {
      return { password: generateStrongPassword(recipe) };
    },

    async fill(input: AutofillFillInput): Promise<{ ok: true; hasTotp: boolean }> {
      if (!deps.isProjectAutofillEnabled(input.projectId)) {
        throw new Error('Autofill is disabled for this project profile.');
      }
      const { provider } = requireProvider();
      // Check origin before reading secrets and again immediately before sending to guest.
      resolveTrustedGuest(input.projectId, input.tabId, input.expectedOrigin);
      const creds = await provider.getLoginCredentials(input.itemId, input.vaultId);
      const guest = resolveTrustedGuest(input.projectId, input.tabId, input.expectedOrigin);
      guest.send('work-browser-autofill-apply', {
        fieldToken: input.fieldToken,
        username: creds.username,
        password: creds.password,
        fillConfirm: false,
      });
      return { ok: true, hasTotp: Boolean(creds.totp) };
    },

    async copyTotp(input: { itemId: string; vaultId?: string }): Promise<{ ok: boolean }> {
      const { provider } = requireProvider();
      const creds = await provider.getLoginCredentials(input.itemId, input.vaultId);
      if (!creds.totp) return { ok: false };
      deps.copyToClipboard(creds.totp);
      return { ok: true };
    },

    async createAndFill(input: AutofillCreateAndFillInput): Promise<{ ok: true; item: WebLoginCandidate }> {
      if (!deps.isProjectAutofillEnabled(input.projectId)) {
        throw new Error('Autofill is disabled for this project profile.');
      }
      const { provider, defaultVault } = requireProvider();
      resolveTrustedGuest(input.projectId, input.tabId, input.expectedOrigin);
      const created = await provider.createLogin({
        title: input.title,
        url: input.url,
        username: input.username,
        password: input.password,
        vaultId: input.vaultId || defaultVault || undefined,
      });
      if (cache && cache.providerId === provider.id) {
        cache = { ...cache, entries: [created, ...cache.entries] };
      }
      const guest = resolveTrustedGuest(input.projectId, input.tabId, input.expectedOrigin);
      guest.send('work-browser-autofill-apply', {
        fieldToken: input.fieldToken,
        username: input.username,
        password: input.password,
        fillConfirm: true,
      });
      return { ok: true, item: created };
    },

    clearCache(): void {
      cache = null;
    },
  };
}

let activeController: WorkBrowserAutofillController | null = null;
let lockScreenListener: (() => void) | null = null;

export function registerWorkBrowserAutofillIpcHandlers(options: { isProjectAutofillEnabled: (projectId: string) => boolean }): void {
  const { clipboard, ipcMain, powerMonitor } = require('electron') as typeof import('electron');
  const controller = createAutofillController({
    loadRegistry: loadDefaultRegistry,
    isProjectAutofillEnabled: options.isProjectAutofillEnabled,
    resolveWebContents: (projectId, tabId) => resolveWorkBrowserWebContents(projectId, tabId),
    copyToClipboard: (value) => clipboard.writeText(value),
  });
  activeController = controller;

  if (typeof powerMonitor?.on === 'function') {
    lockScreenListener = () => controller.clearCache();
    powerMonitor.on('lock-screen', lockScreenListener);
  }

  ipcMain.handle('work-browser-autofill-status', (event, projectId: string) => {
    assertTrustedWindowSender(event);
    return controller.getStatus(String(projectId ?? '').trim());
  });

  ipcMain.handle('work-browser-autofill-list-for-url', (event, payload: { projectId: string; url: string; query?: string }) => {
    assertTrustedWindowSender(event);
    return controller.listForUrl(String(payload?.projectId ?? '').trim(), String(payload?.url ?? ''), payload?.query);
  });

  ipcMain.handle('work-browser-autofill-unlock', (event, payload: { projectId: string; url: string }) => {
    assertTrustedWindowSender(event);
    return controller.unlock(String(payload?.projectId ?? '').trim(), String(payload?.url ?? ''));
  });

  ipcMain.handle('work-browser-autofill-lock', (event) => {
    assertTrustedWindowSender(event);
    return controller.lock();
  });

  ipcMain.handle('work-browser-autofill-list-vaults', (event) => {
    assertTrustedWindowSender(event);
    return controller.listVaults();
  });

  ipcMain.handle('work-browser-autofill-generate-password', (event, recipe?: PasswordRecipe) => {
    assertTrustedWindowSender(event);
    return controller.generatePassword(recipe);
  });

  ipcMain.handle('work-browser-autofill-fill', (event, payload: AutofillFillInput) => {
    assertTrustedWindowSender(event);
    return controller.fill(payload);
  });

  ipcMain.handle('work-browser-autofill-copy-totp', (event, payload: { itemId: string; vaultId?: string }) => {
    assertTrustedWindowSender(event);
    return controller.copyTotp(payload);
  });

  ipcMain.handle('work-browser-autofill-create-and-fill', (event, payload: AutofillCreateAndFillInput) => {
    assertTrustedWindowSender(event);
    return controller.createAndFill(payload);
  });
}

export function unregisterWorkBrowserAutofillIpcHandlers(): void {
  const { ipcMain, powerMonitor } = require('electron') as typeof import('electron');
  activeController?.clearCache();
  activeController = null;
  if (lockScreenListener && typeof powerMonitor?.removeListener === 'function') {
    powerMonitor.removeListener('lock-screen', lockScreenListener);
  }
  lockScreenListener = null;
  for (const channel of WORK_BROWSER_AUTOFILL_IPC_CHANNELS) {
    ipcMain.removeHandler(channel);
  }
}
