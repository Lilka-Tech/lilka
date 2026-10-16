import { type CSSProperties, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS,
  defaultBaseUrlForProvider,
  type ProjectSystemOneSettings,
} from '@/server/shared/hooks/project-system-one-settings.schema';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

const fieldGroupStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  width: '100%',
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 600,
  lineHeight: '20px',
  color: 'var(--lk-fg-2)',
};

const helperStyle: CSSProperties = {
  margin: 0,
  fontSize: 11.5,
  lineHeight: '20px',
  color: 'var(--lk-fg-3)',
};

const inputStyle: CSSProperties = {
  minHeight: 34,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  padding: '0 10px',
  fontSize: 12.5,
  color: 'var(--lk-fg)',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const AUTO_SAVE_DELAY_MS = 800;

function normalizeSettings(raw: ProjectSystemOneSettings | null | undefined): ProjectSystemOneSettings {
  if (!raw) return { ...DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS };
  return {
    ...DEFAULT_PROJECT_SYSTEM_ONE_SETTINGS,
    ...raw,
    version: 1,
  };
}

export function HarnessSystemOneContent() {
  const fieldPrefix = `system-one-${useId().replace(/:/g, '')}`;
  const { projectId, project, refetch } = useActiveProject();
  const [settings, setSettings] = useState<ProjectSystemOneSettings>(() => normalizeSettings(null));
  const [hydrated, setHydrated] = useState(false);
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const secretsQuery = trpc.localSecretRouter.listUserProjectSecrets.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) });

  useEffect(() => {
    if (!project) {
      setHydrated(false);
      return;
    }
    setSettings(normalizeSettings(project.systemOneSettings));
    setHydrated(true);
  }, [project]);

  const persisted = useMemo(() => normalizeSettings(project?.systemOneSettings), [project?.systemOneSettings]);
  const isDirty = hydrated && JSON.stringify(settings) !== JSON.stringify(persisted);

  const updateMutation = trpc.projectRouter.updateProject.useMutation({
    onSuccess: async () => {
      await refetch();
    },
  });

  const testMutation = trpc.projectRouter.testProjectSystemOneConnection.useMutation({
    onSuccess: (result) => {
      setTestMessage(
        result.ok
          ? { ok: true, text: uiText('projects.harness.systemOne.test.ok') }
          : { ok: false, text: uiText('projects.harness.systemOne.test.failed', { value0: result.message ?? '' }) },
      );
    },
    onError: (error) => {
      setTestMessage({ ok: false, text: uiText('projects.harness.systemOne.test.failed', { value0: error.message }) });
    },
  });

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushSave = useCallback(() => {
    if (!projectId || !isDirty || updateMutation.isPending) return;
    updateMutation.mutate({ id: projectId, systemOneSettings: settings });
  }, [projectId, isDirty, settings, updateMutation]);

  useEffect(() => {
    if (!isDirty) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(flushSave, AUTO_SAVE_DELAY_MS);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [isDirty, flushSave]);

  if (!projectId || !project) {
    return <div data-harness-system-one-loading style={{ padding: 20 }} />;
  }

  const patch = (next: Partial<ProjectSystemOneSettings>) => setSettings((current) => ({ ...current, ...next }));

  return (
    <div data-harness-system-one style={{ display: 'grid', gap: 16, padding: 20, maxWidth: 720 }}>
      <p style={helperStyle}>{uiText('projects.harness.systemOne.description')}</p>
      <section style={cardStyle}>
        <Toggle on={settings.enabled} onChange={(enabled) => patch({ enabled })} label={uiText('projects.harness.systemOne.enabled')} />
        <div style={fieldGroupStyle}>
          <label style={labelStyle} htmlFor={`${fieldPrefix}-provider`}>
            {uiText('projects.harness.systemOne.provider')}
          </label>
          <select
            id={`${fieldPrefix}-provider`}
            style={inputStyle}
            value={settings.provider}
            onChange={(event) => {
              const provider = event.currentTarget.value as ProjectSystemOneSettings['provider'];
              patch({ provider, baseUrl: defaultBaseUrlForProvider(provider) });
            }}
          >
            <option value="openai-compat">{uiText('projects.harness.systemOne.provider.openaiCompat')}</option>
            <option value="openai-decisions">{uiText('projects.harness.systemOne.provider.openaiDecisions')}</option>
            <option value="typesafe-systemone">{uiText('projects.harness.systemOne.provider.typesafe')}</option>
          </select>
        </div>
        <div style={fieldGroupStyle}>
          <label style={labelStyle} htmlFor={`${fieldPrefix}-base-url`}>
            {uiText('projects.harness.systemOne.baseUrl')}
          </label>
          <input
            id={`${fieldPrefix}-base-url`}
            style={inputStyle}
            value={settings.baseUrl ?? defaultBaseUrlForProvider(settings.provider)}
            onChange={(event) => patch({ baseUrl: event.currentTarget.value })}
          />
        </div>
        <div style={fieldGroupStyle}>
          <label style={labelStyle} htmlFor={`${fieldPrefix}-model`}>
            {uiText('projects.harness.systemOne.model')}
          </label>
          <input id={`${fieldPrefix}-model`} style={inputStyle} value={settings.model} onChange={(event) => patch({ model: event.currentTarget.value })} />
        </div>
        <div style={fieldGroupStyle}>
          <label style={labelStyle} htmlFor={`${fieldPrefix}-secret`}>
            {uiText('projects.harness.systemOne.secretName')}
          </label>
          <select
            id={`${fieldPrefix}-secret`}
            style={inputStyle}
            value={settings.secretName}
            onChange={(event) => patch({ secretName: event.currentTarget.value })}
          >
            {(secretsQuery.data ?? []).map((secret) => (
              <option key={secret.id} value={secret.name}>
                {secret.name}
              </option>
            ))}
            {!secretsQuery.data?.some((secret) => secret.name === settings.secretName) ? (
              <option value={settings.secretName}>{settings.secretName}</option>
            ) : null}
          </select>
          <p style={helperStyle}>
            <Link to={`/projects/${projectId}/harness/resources/secrets`}>{uiText('projects.harness.systemOne.manageSecrets')}</Link>
          </p>
        </div>
        <div style={fieldGroupStyle}>
          <label style={labelStyle} htmlFor={`${fieldPrefix}-timeout`}>
            {uiText('projects.harness.systemOne.timeoutMs')}
          </label>
          <input
            id={`${fieldPrefix}-timeout`}
            style={inputStyle}
            type="number"
            min={500}
            max={120_000}
            step={500}
            value={settings.timeoutMs}
            onChange={(event) => patch({ timeoutMs: Number(event.currentTarget.value) })}
          />
        </div>
        <div style={fieldGroupStyle}>
          <label style={labelStyle} htmlFor={`${fieldPrefix}-on-error`}>
            {uiText('projects.harness.systemOne.onProviderError')}
          </label>
          <select
            id={`${fieldPrefix}-on-error`}
            style={inputStyle}
            value={settings.onProviderError}
            onChange={(event) => patch({ onProviderError: event.currentTarget.value as ProjectSystemOneSettings['onProviderError'] })}
          >
            <option value="failOpen">{uiText('projects.harness.systemOne.onProviderError.failOpen')}</option>
            <option value="failClosed">{uiText('projects.harness.systemOne.onProviderError.failClosed')}</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={testMutation.isPending}
            onClick={() => {
              setTestMessage(null);
              testMutation.mutate({ projectId, settings });
            }}
          >
            {uiText('projects.harness.systemOne.testConnection')}
          </Button>
          {updateMutation.isPending ? <InlineStatus tone="info">{uiText('common.saving')}</InlineStatus> : null}
          {isDirty && !updateMutation.isPending ? <InlineStatus tone="info">{uiText('console.save.changes.3bbd53')}</InlineStatus> : null}
          {testMessage ? <InlineStatus tone={testMessage.ok ? 'success' : 'error'}>{testMessage.text}</InlineStatus> : null}
        </div>
      </section>
    </div>
  );
}
