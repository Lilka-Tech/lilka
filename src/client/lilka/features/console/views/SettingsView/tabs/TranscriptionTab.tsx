import { useEffect, useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveLocalApiUrl } from '@/client/lilka/config';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

import { queryTranscriptionHealth } from './transcription-health';

const whisperModels = ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'] as const;

export function TranscriptionTab(_props: { includeUserLanguage?: boolean } = {}) {
  const utils = trpc.useUtils();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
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
  useEffect(() => {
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
  }, [modelAttempt]);
  const modelAction = async (cancel: boolean) => {
    if (!settings.data) return;
    if (!cancel && !window.confirm(uiText('voice.model.confirm'))) return;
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

  useEffect(() => {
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
  }, [healthAttempt]);

  if (!settings.data)
    return (
      <InlineStatus compact>
        {settings.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}
      </InlineStatus>
    );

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
        {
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
        }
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
                <button type="button" disabled={update.isPending} onClick={() => void modelAction(selectedModel.downloading)}>
                  {uiText(selectedModel.downloading ? 'voice.model.cancel' : 'voice.model.download')}
                </button>
              ) : null}
              {selectedModel.error ? <InlineStatus tone="error">{uiText('voice.model.downloadError')}</InlineStatus> : null}
            </>
          ) : null}
          {modelError ? <InlineStatus tone="error">{modelError}</InlineStatus> : null}
        </div>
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
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </section>
  );
}
