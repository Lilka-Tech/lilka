import { Injectable } from '@nestjs/common';
import { TypeSafeQuestionCodec } from '@/server/lilka/messages/outbound/adapters/typesafe-question.codec';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import {
  DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS,
  type ProjectSystemOneSettings,
  ProjectSystemOneSettingsSchema,
  resolveSystemOneEndpoint,
} from '@/server/shared/hooks/project-system-one-settings.schema';

const testCodec = new TypeSafeQuestionCodec();

export type ProjectSystemOneConnectionResult = { ok: boolean; message?: string };

@Injectable()
export class ProjectSystemOneConnectionService {
  constructor(private readonly secrets: LocalSecretVaultService) {}

  async test(projectId: string, settingsInput?: ProjectSystemOneSettings): Promise<ProjectSystemOneConnectionResult> {
    const settings = ProjectSystemOneSettingsSchema.parse(settingsInput ?? DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS);
    const principalId = await this.secrets.resolvePrincipalId();
    const apiKey = await this.secrets.resolveUserProjectByName(principalId, projectId, settings.secretName);
    if (!apiKey?.trim()) {
      return { ok: false, message: 'SYSTEM_ONE_SECRET_NOT_FOUND' };
    }
    const url = resolveSystemOneEndpoint(settings);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`,
        },
        body: JSON.stringify(
          settings.provider === 'openai-decisions'
            ? {
                model: settings.model,
                input: 'connection-test',
                questions: [{ type: 'predicate', name: 'ready', instructions: 'Ready for hook decisions?' }],
              }
            : testCodec.encode(
                'connection-test',
                { kind: 'noul', id: 'ready', prompt: 'Ready for hook decisions?' },
                settings.model,
              ),
        ),
        signal: controller.signal,
      });
      if (response.ok) return { ok: true };
      if (response.status === 400 || response.status === 422) return { ok: true, message: 'SYSTEM_ONE_REACHABLE' };
      return { ok: false, message: `HTTP_${response.status}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('abort')) return { ok: false, message: 'SYSTEM_ONE_TIMEOUT' };
      return { ok: false, message: 'SYSTEM_ONE_UNREACHABLE' };
    } finally {
      clearTimeout(timeout);
    }
  }
}
