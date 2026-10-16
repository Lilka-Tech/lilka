import type { HookCondition } from '@/server/shared/hooks';
import type { ProjectSystemOneSettings } from '@/server/shared/hooks/project-system-one-settings.schema';
import { mutate, query } from './hook-ui-fixture';

export const LAYA_HEALTH_URL = 'http://127.0.0.1:1235/health';

export const SYSTEM_ONE_QUESTION_ID = 'run_gate';

export function localLayaSystemOneSettings(): ProjectSystemOneSettings {
  return {
    version: 1,
    enabled: true,
    provider: 'openai-compat',
    baseUrl: 'http://127.0.0.1:1235/v1',
    model: 'laya-typed-decisions',
    secretName: 'SYSTEM_ONE_API_KEY',
    timeoutMs: 15_000,
    onProviderError: 'failOpen',
  };
}

export async function layaSidecarHealthy(timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(LAYA_HEALTH_URL, { signal: AbortSignal.timeout(1_500) });
      if (response.ok) return true;
    } catch {
      // Playwright webServer may still be starting the stub.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

/** Conversation trigger gate AND a System One noul probability threshold on `decision.<id>.probability`. */
export function conversationAndNoulGateCondition(questionId: string, threshold = 0.7): HookCondition {
  return {
    op: 'all',
    conditions: [
      { op: 'eq', path: 'trigger.kind', value: 'conversation' },
      { op: 'gte', path: `decision.${questionId}.probability`, value: threshold },
    ],
  };
}

export async function ensureProjectSystemOne(projectId: string, secretValue = 'e2e-dummy-system-one-key'): Promise<void> {
  const settings = localLayaSystemOneSettings();
  try {
    await mutate('localSecretRouter.createUserProjectSecret', {
      projectId,
      name: settings.secretName,
      value: secretValue,
    });
  } catch {
    // Secret may already exist from a prior run in a reused dev server.
  }
  await mutate('projectRouter.updateProject', { id: projectId, systemOneSettings: settings });
  const updated = await query<{ systemOneSettings: ProjectSystemOneSettings | null }>('projectRouter.queryProjectById', { id: projectId });
  expectSettings(updated.systemOneSettings);
}

function expectSettings(settings: ProjectSystemOneSettings | null | undefined) {
  if (!settings?.enabled) throw new Error('Project System One settings were not persisted as enabled');
  if (settings.model !== 'laya-typed-decisions') throw new Error('Unexpected System One model');
  if ((settings.baseUrl ?? '').replace(/\/+$/, '') !== 'http://127.0.0.1:1235/v1') {
    throw new Error(`Unexpected System One baseUrl: ${settings.baseUrl ?? '(default)'}`);
  }
}

// Playwright-less assertion helper for fixture import sites that already use expect.
export function assertProjectSystemOneSettings(settings: ProjectSystemOneSettings | null | undefined): void {
  expectSettings(settings);
}
