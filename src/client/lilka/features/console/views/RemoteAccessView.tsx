import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: 24,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
};

const stackStyle: CSSProperties = {
  display: 'grid',
  gap: 18,
  maxWidth: 920,
};

const sectionStyle: CSSProperties = {
  display: 'grid',
  gap: 12,
  paddingBottom: 18,
  borderBottom: '1px solid var(--lk-border)',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 12,
};

const fieldStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
};

const labelStyle: CSSProperties = {
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  fontWeight: 600,
};

const inputStyle: CSSProperties = {
  width: '100%',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '8px 10px',
  font: 'inherit',
  fontSize: 13,
};

const buttonStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '8px 10px',
  fontSize: 13,
  cursor: 'pointer',
};

type SettingsForm = {
  ngrokBinaryPath: string;
  ngrokAuthToken: string;
  ngrokRegion: string;
  localPort: string;
  mobileAccessToken: string;
  telegramBotToken: string;
  telegramAllowedChatIds: string;
  telegramTargetConversationId: string;
  telegramPollingIntervalMs: string;
  telegramTestChatId: string;
  telegramTestText: string;
};

const defaultForm: SettingsForm = {
  ngrokBinaryPath: 'ngrok',
  ngrokAuthToken: '',
  ngrokRegion: '',
  localPort: '3000',
  mobileAccessToken: '',
  telegramBotToken: '',
  telegramAllowedChatIds: '',
  telegramTargetConversationId: '',
  telegramPollingIntervalMs: '1500',
  telegramTestChatId: '',
  telegramTestText: 'Lilka remoto online.',
};

export function RemoteAccessView() {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.remoteAccessRouter.getSettings.useQuery();
  const statusQuery = trpc.remoteAccessRouter.getStatus.useQuery(undefined, { staleTime: Infinity });
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({});
  const [form, setForm] = useState<SettingsForm>(defaultForm);
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');

  useEffect(() => {
    const handleVisibilityChange = () => setPageVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  trpc.remoteAccessRouter.subscribeStatus.useSubscription(undefined, {
    enabled: pageVisible,
    onData: (status: unknown) => {
      utils.remoteAccessRouter.getStatus.setData(undefined, status as NonNullable<typeof statusQuery.data>);
    },
  });

  useEffect(() => {
    const settings = settingsQuery.data;
    if (!settings) return;
    setForm((current) => ({
      ...current,
      ngrokBinaryPath: settings.ngrokBinaryPath,
      ngrokAuthToken: settings.ngrokAuthToken ?? '',
      ngrokRegion: settings.ngrokRegion ?? '',
      localPort: String(settings.localPort),
      mobileAccessToken: settings.mobileAccessToken ?? '',
      telegramBotToken: settings.telegramBotToken ?? '',
      telegramAllowedChatIds: settings.telegramAllowedChatIds.join(', '),
      telegramTargetConversationId: settings.telegramTargetConversationId ?? '',
      telegramPollingIntervalMs: String(settings.telegramPollingIntervalMs),
    }));
  }, [settingsQuery.data]);

  const invalidateSettings = () => {
    void utils.remoteAccessRouter.getSettings.invalidate();
  };

  const updateSettings = trpc.remoteAccessRouter.updateSettings.useMutation({ onSuccess: invalidateSettings });
  const startTunnel = trpc.remoteAccessRouter.startTunnel.useMutation();
  const stopTunnel = trpc.remoteAccessRouter.stopTunnel.useMutation();
  const startTelegram = trpc.remoteAccessRouter.startTelegramBot.useMutation();
  const stopTelegram = trpc.remoteAccessRouter.stopTelegramBot.useMutation();
  const sendTelegramTest = trpc.remoteAccessRouter.sendTelegramTestMessage.useMutation();

  const tunnel = statusQuery.data?.tunnel;
  const telegram = statusQuery.data?.telegram;
  const mobileUrl = tunnel?.publicUrl ? `${tunnel.publicUrl.replace(/\/$/, '')}/mobile` : null;
  const conversations = useMemo(() => conversationsQuery.data ?? [], [conversationsQuery.data]);

  const setField = (key: keyof SettingsForm, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const saveSettings = () => {
    updateSettings.mutate({
      ngrokBinaryPath: form.ngrokBinaryPath.trim() || 'ngrok',
      ngrokAuthToken: nullable(form.ngrokAuthToken),
      ngrokRegion: nullable(form.ngrokRegion),
      localPort: Number(form.localPort || 3000),
      mobileAccessToken: nullable(form.mobileAccessToken),
      telegramBotToken: nullable(form.telegramBotToken),
      telegramAllowedChatIds: form.telegramAllowedChatIds
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
      telegramTargetConversationId: nullable(form.telegramTargetConversationId),
      telegramPollingIntervalMs: Number(form.telegramPollingIntervalMs || 1500),
    });
  };

  return (
    <section style={rootStyle}>
      <div style={stackStyle}>
        <header>
          <h1 style={{ margin: 0, fontSize: 22 }}>Acesso remoto</h1>
        </header>

        <section style={sectionStyle}>
          <h2 style={{ margin: 0, fontSize: 15 }}>ngrok</h2>
          <div style={gridStyle}>
            <Field label="Binário">
              <input style={inputStyle} value={form.ngrokBinaryPath} onChange={(event) => setField('ngrokBinaryPath', event.target.value)} />
            </Field>
            <Field label="Token">
              <input style={inputStyle} type="password" value={form.ngrokAuthToken} onChange={(event) => setField('ngrokAuthToken', event.target.value)} />
            </Field>
            <Field label="Porta local">
              <input style={inputStyle} inputMode="numeric" value={form.localPort} onChange={(event) => setField('localPort', event.target.value)} />
            </Field>
            <Field label="Região">
              <input style={inputStyle} value={form.ngrokRegion} onChange={(event) => setField('ngrokRegion', event.target.value)} />
            </Field>
          </div>
          <ActionRow>
            <button type="button" style={buttonStyle} onClick={saveSettings}>
              Salvar
            </button>
            <button type="button" style={buttonStyle} onClick={() => startTunnel.mutate()}>
              Iniciar túnel
            </button>
            <button type="button" style={buttonStyle} onClick={() => stopTunnel.mutate()}>
              Parar túnel
            </button>
          </ActionRow>
          <StatusLine label="Status" value={tunnel?.running ? 'online' : 'offline'} />
          {mobileUrl && (
            <a href={mobileUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--lk-accent)', fontSize: 13 }}>
              {mobileUrl}
            </a>
          )}
          {tunnel?.lastError && <ErrorLine text={tunnel.lastError} />}
        </section>

        <section style={sectionStyle}>
          <h2 style={{ margin: 0, fontSize: 15 }}>Telegram</h2>
          <div style={gridStyle}>
            <Field label="Bot token">
              <input style={inputStyle} type="password" value={form.telegramBotToken} onChange={(event) => setField('telegramBotToken', event.target.value)} />
            </Field>
            <Field label="Chats permitidos">
              <input style={inputStyle} value={form.telegramAllowedChatIds} onChange={(event) => setField('telegramAllowedChatIds', event.target.value)} />
            </Field>
            <Field label="Conversa alvo">
              <select
                style={inputStyle}
                value={form.telegramTargetConversationId}
                onChange={(event) => setField('telegramTargetConversationId', event.target.value)}
              >
                <option value="">Nenhuma</option>
                {conversations.map((conversation) => (
                  <option key={conversation.id} value={conversation.id}>
                    {conversation.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Polling">
              <input
                style={inputStyle}
                inputMode="numeric"
                value={form.telegramPollingIntervalMs}
                onChange={(event) => setField('telegramPollingIntervalMs', event.target.value)}
              />
            </Field>
          </div>
          <ActionRow>
            <button type="button" style={buttonStyle} onClick={saveSettings}>
              Salvar
            </button>
            <button type="button" style={buttonStyle} onClick={() => startTelegram.mutate()}>
              Iniciar bot
            </button>
            <button type="button" style={buttonStyle} onClick={() => stopTelegram.mutate()}>
              Parar bot
            </button>
          </ActionRow>
          <div style={gridStyle}>
            <Field label="Chat de teste">
              <input style={inputStyle} value={form.telegramTestChatId} onChange={(event) => setField('telegramTestChatId', event.target.value)} />
            </Field>
            <Field label="Mensagem">
              <input style={inputStyle} value={form.telegramTestText} onChange={(event) => setField('telegramTestText', event.target.value)} />
            </Field>
          </div>
          <ActionRow>
            <button
              type="button"
              style={buttonStyle}
              onClick={() => sendTelegramTest.mutate({ chatId: form.telegramTestChatId.trim(), text: form.telegramTestText.trim() })}
            >
              Enviar teste
            </button>
          </ActionRow>
          <StatusLine label="Status" value={telegram?.running ? 'online' : 'offline'} />
          {telegram?.lastError && <ErrorLine text={telegram.lastError} />}
        </section>
      </div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={fieldStyle}>
      <span style={labelStyle}>{label}</span>
      {children}
    </div>
  );
}

function ActionRow({ children }: { children: React.ReactNode }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{children}</div>;
}

function StatusLine({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ color: 'var(--lk-fg-3)', fontSize: 13 }}>
      {label}: <span style={{ color: 'var(--lk-fg)' }}>{value}</span>
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return <div style={{ color: 'var(--destructive)', fontSize: 13 }}>{text}</div>;
}

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}
