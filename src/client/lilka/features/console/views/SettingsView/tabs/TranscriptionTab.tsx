import { useEffect, useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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

  if (!settings.data) return <InlineStatus compact>{settings.isError ? 'Falha ao carregar preferências.' : 'Carregando preferências…'}</InlineStatus>;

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
            <strong>Modelo local do Whisper</strong>
            <span style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>
              Usado por prompts de voz, transcribe_audio e transcrição de gravações quando a chamada não escolhe outro modelo.
            </span>
            <select
              aria-label="Modelo local do Whisper"
              value={settings.data.transcriptionWhisperModel}
              disabled={update.isPending}
              onChange={(event) => update.mutate({ id: settings.data.id, transcriptionWhisperModel: event.target.value as (typeof whisperModels)[number] })}
              style={inputStyle}
            >
              {whisperModels.map((model) => (
                <option key={model} value={model}>
                  {model}
                  {model === 'base' ? ' (padrão)' : ''}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label style={{ display: 'grid', gap: 5 }}>
          <strong>Idioma</strong>
          <span style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Deixe vazio para detectar automaticamente. Exemplos: pt, en.</span>
          <input
            aria-label="Idioma padrão da transcrição"
            defaultValue={settings.data.transcriptionLanguage ?? ''}
            disabled={update.isPending}
            placeholder="Automático"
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
          ? 'Verificando ffmpeg e Whisper…'
          : health.ffmpeg && health.whisper
            ? 'ffmpeg e Whisper disponíveis neste Mac.'
            : `Dependências ausentes: ${[!health.ffmpeg && 'ffmpeg', !health.whisper && 'Whisper'].filter(Boolean).join(', ')}. Instale-as para usar transcrição local.`}
      </InlineStatus>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </section>
  );
}
