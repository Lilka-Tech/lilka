import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { trpc } from '@/client/lilka/service';

const sectionStyle: React.CSSProperties = {
  padding: '16px 20px',
  borderBottom: '1px solid var(--lk-border)',
};

const sectionTitleStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--lk-fg-1)',
  marginBottom: 12,
};

const fieldRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  marginBottom: 10,
};

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-2)',
  minWidth: 180,
};

const selectStyle: React.CSSProperties = {
  fontSize: 12,
  padding: '4px 8px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-1)',
};

const inputStyle: React.CSSProperties = {
  fontSize: 12,
  padding: '4px 8px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-1)',
  width: 60,
};

const hintStyle: React.CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  marginTop: 2,
  marginBottom: 10,
};

const triggerOptions = [
  { value: 1, label: '1ª mensagem' },
  { value: 2, label: '2ª mensagem' },
  { value: 3, label: '3ª mensagem' },
  { value: 4, label: '4ª mensagem' },
  { value: 5, label: '5ª mensagem' },
  { value: 6, label: '6ª mensagem' },
  { value: 7, label: '7ª mensagem' },
  { value: 8, label: '8ª mensagem' },
  { value: 9, label: '9ª mensagem' },
  { value: 10, label: '10ª mensagem' },
];

interface TitleSettings {
  enabled: boolean;
  triggerMessage: number;
  regenerateEvery: number | null;
}

function TitleSection({
  title,
  description,
  settings,
  onChange,
}: {
  title: string;
  description: string;
  settings: TitleSettings;
  onChange: (next: TitleSettings) => void;
}) {
  const fieldId = useId();
  const enabledId = `${fieldId}-enabled`;
  const triggerId = `${fieldId}-trigger`;
  const regenerateId = `${fieldId}-regenerate`;
  return (
    <section style={sectionStyle}>
      <div style={sectionTitleStyle}>{title}</div>
      <div style={hintStyle}>{description}</div>

      <div style={fieldRowStyle}>
        <label htmlFor={enabledId} style={labelStyle}>
          Gerar título automaticamente
        </label>
        <input
          id={enabledId}
          type="checkbox"
          checked={settings.enabled}
          onChange={(e) => onChange({ ...settings, enabled: e.target.checked })}
          aria-label={`Habilitar geração de título para ${title.toLowerCase()}`}
        />
      </div>

      <div style={fieldRowStyle}>
        <label htmlFor={triggerId} style={labelStyle}>
          Gerar na mensagem
        </label>
        <select
          id={triggerId}
          style={selectStyle}
          value={settings.triggerMessage}
          disabled={!settings.enabled}
          onChange={(e) => onChange({ ...settings, triggerMessage: Number(e.target.value) })}
          aria-label="Mensagem que dispara geração do título"
        >
          {triggerOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div style={fieldRowStyle}>
        <label htmlFor={regenerateId} style={labelStyle}>
          Regenerar a cada (mensagens)
        </label>
        <input
          id={regenerateId}
          type="number"
          style={inputStyle}
          min={2}
          max={100}
          value={settings.regenerateEvery ?? ''}
          disabled={!settings.enabled}
          placeholder="—"
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : null;
            onChange({ ...settings, regenerateEvery: val && val >= 2 ? val : null });
          }}
          aria-label="Intervalo de regeneração do título"
        />
      </div>
      <div style={hintStyle}>
        {settings.regenerateEvery
          ? `O título será regenerado a cada ${settings.regenerateEvery} mensagens após a geração inicial.`
          : 'Deixe vazio para gerar apenas uma vez.'}
      </div>
    </section>
  );
}

export function BehaviorTab() {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const updateMutation = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => utils.userSettingsRouter.queryUserSettings.invalidate(),
  });

  const [chatSettings, setChatSettings] = useState<TitleSettings>({
    enabled: true,
    triggerMessage: 1,
    regenerateEvery: null,
  });
  const [taskSettings, setTaskSettings] = useState<TitleSettings>({
    enabled: true,
    triggerMessage: 1,
    regenerateEvery: null,
  });

  useEffect(() => {
    if (settingsQuery.data) {
      const data = settingsQuery.data as typeof settingsQuery.data & {
        chatTitleEnabled?: boolean;
        chatTitleTriggerMessage?: number;
        chatTitleRegenerateEvery?: number | null;
        taskTitleEnabled?: boolean;
        taskTitleTriggerMessage?: number;
        taskTitleRegenerateEvery?: number | null;
      };
      setChatSettings({
        enabled: data.chatTitleEnabled ?? true,
        triggerMessage: data.chatTitleTriggerMessage ?? 1,
        regenerateEvery: data.chatTitleRegenerateEvery ?? null,
      });
      setTaskSettings({
        enabled: data.taskTitleEnabled ?? true,
        triggerMessage: data.taskTitleTriggerMessage ?? 1,
        regenerateEvery: data.taskTitleRegenerateEvery ?? null,
      });
    }
  }, [settingsQuery.data]);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(
    (chat: TitleSettings, task: TitleSettings) => {
      const id = settingsQuery.data?.id;
      if (!id) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        updateMutation.mutate({
          id,
          chatTitleEnabled: chat.enabled,
          chatTitleTriggerMessage: chat.triggerMessage,
          chatTitleRegenerateEvery: chat.regenerateEvery,
          taskTitleEnabled: task.enabled,
          taskTitleTriggerMessage: task.triggerMessage,
          taskTitleRegenerateEvery: task.regenerateEvery,
        });
      }, 500);
    },
    [settingsQuery.data, updateMutation],
  );

  const handleChatChange = useCallback(
    (next: TitleSettings) => {
      setChatSettings(next);
      save(next, taskSettings);
    },
    [save, taskSettings],
  );

  const handleTaskChange = useCallback(
    (next: TitleSettings) => {
      setTaskSettings(next);
      save(chatSettings, next);
    },
    [save, chatSettings],
  );

  if (settingsQuery.isLoading) {
    return <div style={{ padding: 20, fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando...</div>;
  }

  return (
    <div>
      <TitleSection
        title="Título de Chat"
        description="Controla a geração automática de títulos para conversas de chat."
        settings={chatSettings}
        onChange={handleChatChange}
      />
      <TitleSection
        title="Título de Task"
        description="Controla a geração automática de títulos para execuções de agências (tasks)."
        settings={taskSettings}
        onChange={handleTaskChange}
      />
    </div>
  );
}
