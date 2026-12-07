import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveLocalApiUrl } from '@/client/lilka/config';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

import { queryTranscriptionHealth } from './transcription-health';

const whisperModels = ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'] as const;

export function TranscriptionTab(_props: { includeUserLanguage?: boolean } = {}) {
  const utils = trpc.useUtils();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const [backend, setBackend] = useState<'whisper-local' | 'openai-compatible'>(() => settings.data?.transcriptionBackend ?? 'whisper-local');
  const [providerId, setProviderId] = useState('');
  const [remoteModel, setRemoteModel] = useState('');
  const [credentialId, setCredentialId] = useState('');
  const providers = trpc.providerRouter.queryProviders.useQuery(undefined, { enabled: backend === 'openai-compatible' });
  const savedId = settings.data?.id;
  const savedBackend = settings.data?.transcriptionBackend;
  const savedProvider = settings.data?.transcriptionProviderId;
  const savedModel = settings.data?.transcriptionModel;
  const savedCredential = settings.data?.transcriptionCredentialId;
  useEffect(() => {
    if (!savedId) return;
    setBackend(savedBackend ?? 'whisper-local');
    setProviderId(savedProvider ?? '');
    setRemoteModel(savedModel ?? '');
    setCredentialId(savedCredential ?? '');
  }, [savedId, savedBackend, savedProvider, savedModel, savedCredential]);
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => void utils.userSettingsRouter.queryUserSettings.invalidate(),
  });
  const [health, setHealth] = useState<{
    ffmpeg: boolean;
    whisper: boolean;
  } | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [models, setModels] = useState<
    Array<{ model: string; available: boolean; source: string; downloading: boolean; receivedBytes: number; totalBytes: number | null; error: string | null }>
  >([]);
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelAttempt, setModelAttempt] = useState(0);
  const [pendingModelDownload, setPendingModelDownload] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry/download actions explicitly refresh the model catalog.
  useEffect(() => {
    if (!savedId || backend !== 'whisper-local' || savedBackend === 'openai-compatible') return;
    const controller = new AbortController();
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const response = await fetch(resolveLocalApiUrl('/api/audio-prompts/models'), { signal: controller.signal });
        if (!response.ok) throw new Error(uiText('voice.model.catalogError'));
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error(uiText('voice.model.catalogError'));
        if (active) {
          setModels(data);
          setModelError(null);
        }
      } catch {
        if (active) setModelError(uiText('voice.model.catalogError'));
      } finally {
        if (active) timer = setTimeout(() => void load(), 1500);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [modelAttempt, backend, savedId, savedBackend]);
  const modelAction = async (cancel: boolean) => {
    if (!settings.data) return;
    try {
      const response = await fetch(resolveLocalApiUrl(`/api/audio-prompts/models/${settings.data.transcriptionWhisperModel}/download`), {
        method: cancel ? 'DELETE' : 'POST',
        ...(cancel ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmDownload: true }) }),
      });
      if (!response.ok) throw new Error(uiText('voice.model.catalogError'));
      setModelAttempt((value) => value + 1);
    } catch {
      setModelError(uiText('voice.model.catalogError'));
    }
  };
  const selectedModel = models.find((model) => model.model === settings.data?.transcriptionWhisperModel);
  const [healthAttempt, setHealthAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the retry button explicitly reruns the health check.
  useEffect(() => {
    if (!savedId || backend !== 'whisper-local' || savedBackend === 'openai-compatible') return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    let active = true;
    setHealth(null);
    setHealthError(false);
    void queryTranscriptionHealth(resolveLocalApiUrl('/api/audio-prompts/health'), controller.signal)
      .then((value) => {
        if (active) setHealth(value);
      })
      .catch(() => {
        if (active) setHealthError(true);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [healthAttempt, backend, savedId, savedBackend]);

  if (!settings.data)
    return (
      <InlineStatus compact>
        {settings.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}
      </InlineStatus>
    );

  const providerOptions = (providers.data ?? []).filter(
    (provider) => provider.baseUrl && !['custom-models', 'lilka-free', 'openai-account', 'github-copilot-account'].includes(provider.name),
  );
  const selectedProvider = providerOptions.find((provider) => provider.id === providerId);
  const primaryNeedsSelection = Boolean(
    selectedProvider?.credentials?.length && !selectedProvider.hasApiKey && !selectedProvider.authFields?.some((field) => field.configured),
  );
  const selectedCredentialAvailable =
    (!credentialId && !primaryNeedsSelection) ||
    Boolean(credentialId && selectedProvider?.credentials?.some((credential) => credential.id === credentialId && credential.configured));
  const canSaveRemote = Boolean(selectedProvider && remoteModel.trim() && selectedCredentialAvailable && !update.isPending);
  const inputStyle = {
    minHeight: 36,
    border: '1px solid var(--lk-border)',
    borderRadius: 6,
    background: 'var(--lk-bg-2)',
    color: 'var(--lk-fg)',
    padding: '0 10px',
  };
  return (
    <section style={{ maxWidth: 760, display: 'grid', gap: 12 }}>
      <div
        style={{
          padding: 16,
          border: '1px solid var(--lk-border)',
          borderRadius: 10,
          background: 'var(--lk-panel)',
          display: 'grid',
          gap: 14,
        }}
      >
        <label style={{ display: 'grid', gap: 5 }}>
          <strong>{uiText('voice.backend.label')}</strong>
          <select
            aria-label={uiText('voice.backend.label')}
            value={backend}
            disabled={update.isPending}
            onChange={(event) => {
              const next = event.target.value as typeof backend;
              setBackend(next);
              if (next === 'whisper-local') update.mutate({ id: settings.data.id, transcriptionBackend: next });
            }}
            style={inputStyle}
          >
            <option value="whisper-local">{uiText('voice.backend.local')}</option>
            <option value="openai-compatible">{uiText('voice.backend.provider')}</option>
          </select>
        </label>
        {backend === 'openai-compatible' ? (
          <>
            <p>{uiText('voice.backend.providerHelp')}</p>
            <label style={{ display: 'grid', gap: 5 }}>
              <strong>{uiText('voice.backend.providerLabel')}</strong>
              <select
                aria-label={uiText('voice.backend.providerLabel')}
                value={providerId}
                disabled={update.isPending || providers.isLoading}
                onChange={(event) => {
                  setProviderId(event.target.value);
                  setCredentialId('');
                }}
                style={inputStyle}
              >
                <option value="">{uiText('voice.backend.selectProvider')}</option>
                {providerId && !selectedProvider ? <option value={providerId}>{uiText('voice.backend.providerMissing')}</option> : null}
                {providerOptions.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 5 }}>
              <strong>{uiText('voice.backend.model')}</strong>
              <input
                aria-label={uiText('voice.backend.model')}
                value={remoteModel}
                maxLength={200}
                disabled={update.isPending}
                placeholder={uiText('voice.backend.modelPlaceholder')}
                onChange={(event) => setRemoteModel(event.target.value)}
                style={inputStyle}
              />
            </label>
            <label style={{ display: 'grid', gap: 5 }}>
              <strong>{uiText('agentRuntime.singleModel.credential')}</strong>
              <select
                aria-label={uiText('agentRuntime.singleModel.credential')}
                value={credentialId}
                disabled={update.isPending || !selectedProvider}
                onChange={(event) => setCredentialId(event.target.value)}
                style={inputStyle}
              >
                <option value="" disabled={primaryNeedsSelection}>
                  {uiText('agentRuntime.singleModel.primaryCredential')}
                </option>
                {credentialId && !selectedCredentialAvailable ? (
                  <option value={credentialId}>{uiText('agentRuntime.singleModel.missingCredential')}</option>
                ) : null}
                {(selectedProvider?.credentials ?? [])
                  .filter((credential) => credential.configured)
                  .map((credential) => (
                    <option key={credential.id} value={credential.id}>
                      {credential.name}
                    </option>
                  ))}
              </select>
            </label>
            {providers.isError ? <InlineStatus tone="error">{uiText('voice.backend.providersError')}</InlineStatus> : null}
            <button
              type="button"
              disabled={!canSaveRemote}
              onClick={() =>
                update.mutate({
                  id: settings.data.id,
                  transcriptionBackend: 'openai-compatible',
                  transcriptionProviderId: providerId,
                  transcriptionModel: remoteModel.trim(),
                  transcriptionCredentialId: credentialId || null,
                })
              }
            >
              {uiText('voice.backend.save')}
            </button>
          </>
        ) : (
          <>
            <label style={{ display: 'grid', gap: 5 }}>
              <strong>{uiText('console.local.whisper.model.280c8f')}</strong>
              <span style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>
                {uiText('console.used.for.voice.prompts.transcribe.audio.and.recording.transcription.ba8de7')}
              </span>
              <select
                className="lk-select lk-control-compact"
                aria-label={uiText('console.local.whisper.model.280c8f')}
                value={settings.data.transcriptionWhisperModel}
                disabled={update.isPending}
                onChange={(event) =>
                  update.mutate({
                    id: settings.data.id,
                    transcriptionWhisperModel: event.target.value as (typeof whisperModels)[number],
                  })
                }
                style={inputStyle}
              >
                {whisperModels.map((model) => (
                  <option key={model} value={model}>
                    {model}
                    {model === 'base' ? uiText('console.default.d193f7') : ''}
                  </option>
                ))}
              </select>
            </label>
            <div aria-live="polite">
              <p>{uiText('voice.model.installation')}</p>
              <p>{selectedModel?.available ? uiText('voice.model.available') : uiText('voice.model.missing')}</p>
              {selectedModel ? (
                <>
                  <a href={selectedModel.source} target="_blank" rel="noreferrer">
                    {uiText('voice.model.source')}
                  </a>
                  {selectedModel.downloading ? (
                    <p>
                      {uiText('voice.model.downloading')} {Math.round(selectedModel.receivedBytes / 1048576)} {uiText('units.megabytes')}{' '}
                      {selectedModel.totalBytes ? `/ ${Math.round(selectedModel.totalBytes / 1048576)} ${uiText('units.megabytes')}` : ''}
                    </p>
                  ) : null}
                  {!selectedModel.available || selectedModel.downloading ? (
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => (selectedModel.downloading ? void modelAction(true) : setPendingModelDownload(true))}
                    >
                      {uiText(selectedModel.downloading ? 'voice.model.cancel' : 'voice.model.download')}
                    </button>
                  ) : null}
                  {selectedModel.error ? <InlineStatus tone="error">{uiText('voice.model.downloadError')}</InlineStatus> : null}
                </>
              ) : null}
              {modelError ? <InlineStatus tone="error">{modelError}</InlineStatus> : null}
            </div>
          </>
        )}
        <label style={{ display: 'grid', gap: 5 }}>
          <strong>{uiText('components.language.009433')}</strong>
          <span style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{uiText('console.leave.blank.to.detect.automatically.examples.pt.en.d6d8fc')}</span>
          <input
            aria-label={uiText('console.default.transcription.language.fcdc95')}
            defaultValue={settings.data.transcriptionLanguage ?? ''}
            disabled={update.isPending}
            placeholder={uiText('console.automatic.c9c992')}
            onBlur={(event) => {
              const next = event.target.value.trim() || null;
              if (next !== settings.data.transcriptionLanguage)
                update.mutate({
                  id: settings.data.id,
                  transcriptionLanguage: next,
                });
            }}
            style={inputStyle}
          />
        </label>
      </div>
      {backend === 'whisper-local' ? (
        <>
          <InlineStatus tone={healthError || (health && (!health.ffmpeg || !health.whisper)) ? 'error' : undefined}>
            {healthError
              ? uiText('qa.audio.health.unreachable')
              : health === null
                ? uiText('components.checking.ffmpeg.and.whisper.9be292')
                : health.ffmpeg && health.whisper
                  ? uiText('console.ffmpeg.and.whisper.are.available.on.this.mac.2bb73b')
                  : uiText('console.missing.dependencies.install.them.to.use.local.transcription.bdb072', {
                      value0: [!health.ffmpeg && 'ffmpeg', !health.whisper && 'Whisper'].filter(Boolean).join(', '),
                    })}
          </InlineStatus>
          <button type="button" onClick={() => setHealthAttempt((value) => value + 1)}>
            {uiText('qa.retest')}
          </button>
        </>
      ) : null}
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
      <ConfirmDialog
        isOpen={pendingModelDownload}
        title={uiText('voice.model.download')}
        message={uiText('voice.model.confirm')}
        confirmLabel={uiText('voice.model.download')}
        variant="primary"
        onCancel={() => setPendingModelDownload(false)}
        onConfirm={() => {
          setPendingModelDownload(false);
          void modelAction(false);
        }}
      />
    </section>
  );
}
