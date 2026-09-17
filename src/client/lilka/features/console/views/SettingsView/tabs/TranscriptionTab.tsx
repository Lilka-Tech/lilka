import { useEffect, useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

const whisperModels = ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'] as const;

export function TranscriptionTab({ includeUserLanguage = false }: { includeUserLanguage?: boolean } = {}) {
  const utils = trpc.useUtils();
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({ onSuccess: () => void utils.userSettingsRouter.queryUserSettings.invalidate() });
  const [health, setHealth] = useState<{ ffmpeg: boolean; whisper: boolean } | null>(null);

  useEffect(() => {
    void fetch('/api/audio-prompts/health')
      .then((response) => response.json())
      .then((value) => setHealth(value as { ffmpeg: boolean; whisper: boolean }))
      .catch(() => setHealth({ ffmpeg: false, whisper: false }));
  }, []);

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
      <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, background: 'var(--lk-panel)', display: 'grid', gap: 14 }}>
        {includeUserLanguage ? (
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
              onChange={(event) => update.mutate({ id: settings.data.id, transcriptionWhisperModel: event.target.value as (typeof whisperModels)[number] })}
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
        ) : null}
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
              if (next !== settings.data.transcriptionLanguage) update.mutate({ id: settings.data.id, transcriptionLanguage: next });
            }}
            style={inputStyle}
          />
        </label>
      </div>
      <InlineStatus tone={health && (!health.ffmpeg || !health.whisper) ? 'error' : undefined}>
        {health === null
          ? uiText('components.checking.ffmpeg.and.whisper.9be292')
          : health.ffmpeg && health.whisper
            ? uiText('console.ffmpeg.and.whisper.are.available.on.this.mac.2bb73b')
            : uiText('console.missing.dependencies.install.them.to.use.local.transcription.bdb072', {
                value0: [!health.ffmpeg && 'ffmpeg', !health.whisper && 'Whisper'].filter(Boolean).join(', '),
              })}
      </InlineStatus>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </section>
  );
}
