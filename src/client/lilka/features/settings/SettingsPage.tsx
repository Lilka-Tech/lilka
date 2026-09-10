import { GoogleLogin } from '@react-oauth/google';
import { type ReactNode, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { FileExplorerLayoutManager } from '@/client/lilka/features/appearance/FileExplorerLayoutManager';
import { OwnershipChip } from '@/client/lilka/features/console/components/OwnershipChip';
import { AcpRegistryBindingsManager } from '@/client/lilka/features/console/views/AcpView/AcpRegistryBindingsManager';
import { OAuthTab } from '@/client/lilka/features/console/views/AiView/OAuthTab';
import { IconThemeManager, ThemeManager } from '@/client/lilka/features/console/views/AppearanceView/AppearanceView';
import { BackgroundManager } from '@/client/lilka/features/console/views/AppearanceView/BackgroundManager';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ConversationPresentationSettings } from './ConversationPresentationSettings';
import {
  DEFAULT_PERSONAL_SETTINGS_SECTION,
  isPersonalSettingsSection,
  PERSONAL_SETTINGS_SECTIONS,
  type PersonalSettingsSection,
  personalSettingsPath,
} from './settings-navigation';

export function SettingsPage() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  if (!section) return <Navigate to={personalSettingsPath(DEFAULT_PERSONAL_SETTINGS_SECTION)} replace />;
  if (!isPersonalSettingsSection(section)) return <Navigate to={personalSettingsPath(DEFAULT_PERSONAL_SETTINGS_SECTION)} replace />;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <WorkspaceShell>
        <ContextNav
          items={PERSONAL_SETTINGS_SECTIONS.map((item) => ({ ...item }))}
          activeId={section}
          onSelect={(next) => navigate(personalSettingsPath(next as PersonalSettingsSection))}
          ariaLabel={uiText('settings.personal.settings.50603a')}
        />
        <PersonalSection section={section} />
      </WorkspaceShell>
    </div>
  );
}

/**
 * Self-contained settings surface with its own section state, for rendering
 * inline (e.g. inside the projects layout) without relying on the route param.
 */
export function SettingsContent({ initialSection = DEFAULT_PERSONAL_SETTINGS_SECTION }: { initialSection?: PersonalSettingsSection }) {
  const [section, setSection] = useState<PersonalSettingsSection>(initialSection);

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <WorkspaceShell>
        <ContextNav
          items={PERSONAL_SETTINGS_SECTIONS.map((item) => ({ ...item }))}
          activeId={section}
          onSelect={(next) => setSection(next as PersonalSettingsSection)}
          ariaLabel={uiText('settings.personal.settings.50603a')}
        />
        <PersonalSection section={section} />
      </WorkspaceShell>
    </div>
  );
}

function PersonalSection({ section }: { section: PersonalSettingsSection }): ReactNode {
  switch (section) {
    case 'account':
      return <AccountSettings />;
    case 'connections':
      return (
        <PersonalContent
          title={uiText('components.connected.accounts.77f3c4')}
          description={uiText('settings.oauth.connections.belong.to.your.profile.but.tokens.remain.babe1f')}
          icon="Lock"
        >
          <OAuthTab />
          <AcpRegistryBindingsManager />
        </PersonalContent>
      );
    case 'appearance':
      return <AppearanceSettings />;
    case 'notifications':
      return <NotificationSettings />;
    case 'agents':
      return <AgentPreferenceSettings />;
    case 'voice':
      return <VoicePreferenceSettings />;
    case 'memory':
      return <PersonalMemorySettings />;
  }
}

function PersonalContent({ title, description, icon, children }: { title: string; description: string; icon: string; children: ReactNode }) {
  return (
    <ContentShell
      breadcrumbs={[uiText('settings.personal.settings.50603a'), title]}
      title={title}
      description={description}
      icon={icon}
      headerActions={<OwnershipChip owner="user" />}
    >
      {children}
    </ContentShell>
  );
}

function AccountSettings() {
  const auth = useAuth();
  const name = auth.user?.name ?? null;
  const email = auth.user && 'email' in auth.user ? auth.user.email : null;
  const [mockName, setMockName] = useState('Caleul');
  const [mockEmail, setMockEmail] = useState('caleul@lilka.local');
  const [mockPassword, setMockPassword] = useState('demo1234');
  const [error, setError] = useState<string | null>(null);

  const submitMock = () => {
    setError(null);
    if (!mockName.trim() || !mockEmail.trim()) {
      setError(uiText('account.enter.your.name.and.email.to.continue.d52462'));
      return;
    }
    if (mockPassword.trim().length < 4) {
      setError(uiText('account.use.a.mock.password.with.at.least.4.characters.b0839c'));
      return;
    }
    auth.mockLogin({ name: mockName.trim(), email: mockEmail.trim() });
  };

  return (
    <PersonalContent title={uiText('components.account.4d0751')} description={uiText('settings.active.identity.and.private.sync.status.ce865c')} icon="User">
      <div style={{ display: 'grid', gap: 10, maxWidth: 620 }}>
        <InlineStatus tone={auth.isAuthenticated && !auth.isMockAuth ? 'success' : 'info'}>
          {auth.isAuthenticated && !auth.isMockAuth
            ? uiText('settings.connected.account.preferences.and.private.memory.are.separated.by.5f7803')
            : uiText('settings.local.profile.works.offline.and.is.not.sent.to.f350c1')}
        </InlineStatus>
        {name || email ? (
          <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10 }}>
            <strong>{name ?? uiText('settings.lilka.profile.c3a837')}</strong>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, marginTop: 4 }}>{email}</div>
          </div>
        ) : null}

        {auth.isAuthenticated ? (
          <div>
            <Button variant="ghost" onClick={() => void auth.logout()}>
              {uiText('components.sign.out.3ffa2a')}
            </Button>
          </div>
        ) : auth.isAuthEnabled ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>{uiText('components.sign.in.7573ba')}</strong>
            <div style={{ display: 'flex' }}>
              <GoogleLogin
                onSuccess={async (response) => {
                  setError(null);
                  if (!response.credential) {
                    setError(uiText('account.could.not.obtain.google.credentials.107a25'));
                    return;
                  }
                  try {
                    await auth.completeGoogleLogin(response.credential);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : uiText('account.could.not.complete.google.sign.in.9441db'));
                  }
                }}
                onError={() => setError(uiText('account.google.sign.in.was.cancelled.or.is.unavailable.e9d43f'))}
                useOneTap={false}
                theme="outline"
                size="large"
                text="continue_with"
                shape="rectangular"
              />
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>{uiText('components.sign.in.local.mock.2124e4')}</strong>
            <input
              aria-label={uiText('account.name.13030d')}
              placeholder={uiText('account.name.13030d')}
              value={mockName}
              onChange={(event) => setMockName(event.target.value)}
              autoComplete="name"
              style={{ minHeight: 36, padding: '0 10px' }}
            />
            <input
              aria-label={uiText('components.email.0d01e2')}
              type="email"
              placeholder={uiText('components.email.0d01e2')}
              value={mockEmail}
              onChange={(event) => setMockEmail(event.target.value)}
              autoComplete="email"
              style={{ minHeight: 36, padding: '0 10px' }}
            />
            <input
              aria-label={uiText('account.password.mock.5248f3')}
              type="password"
              placeholder={uiText('account.password.mock.5248f3')}
              value={mockPassword}
              onChange={(event) => setMockPassword(event.target.value)}
              autoComplete="current-password"
              style={{ minHeight: 36, padding: '0 10px' }}
            />
            <div>
              <Button variant="primary" onClick={submitMock}>
                {uiText('account.sign.in.with.email.7889d4')}
              </Button>
            </div>
          </div>
        )}
        {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
      </div>
    </PersonalContent>
  );
}

function AppearanceSettings() {
  return (
    <PersonalContent
      title={uiText('settings.appearance.8ecb9f')}
      description={uiText('settings.the.selection.belongs.to.your.profile.custom.resources.remain.56297b')}
      icon="Settings"
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, gap: 18 }}>
        <ConversationPresentationSettings />
        <ThemeManager />
        <IconThemeManager />
        <FileExplorerLayoutManager />
        <BackgroundManager />
      </div>
    </PersonalContent>
  );
}

const NOTIFICATION_OPTIONS = [
  ['taskCompleted', uiText('inbox.task.completed.99cb53')],
  ['taskFailed', uiText('settings.task.failure.30f09d')],
  ['triggerFailed', uiText('settings.trigger.failure.75975f')],
  ['agentMessage', uiText('settings.agent.message.ec5e4e')],
  ['improvementProposal', uiText('components.improvement.proposal.27fd6a')],
  ['agencyCompleted', uiText('inbox.agency.completed.1a7d81')],
] as const;

function NotificationSettings() {
  const utils = trpc.useUtils();
  const query = trpc.notificationRouter.getPreferences.useQuery();
  const update = trpc.notificationRouter.updatePreferences.useMutation({ onSuccess: () => utils.notificationRouter.getPreferences.invalidate() });
  return (
    <PersonalContent
      title={uiText('inbox.notifications.e9c967')}
      description={uiText('settings.choose.which.events.appear.in.this.local.profile.s.36782a')}
      icon="Bell"
    >
      {!query.data ? (
        <InlineStatus>{query.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}</InlineStatus>
      ) : (
        <div style={{ display: 'grid', gap: 8, maxWidth: 620 }}>
          {NOTIFICATION_OPTIONS.map(([key, label]) => (
            <div
              key={key}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: 12, border: '1px solid var(--lk-border)', borderRadius: 8 }}
            >
              <span>{label}</span>
              <Toggle on={query.data[key]} disabled={update.isPending} ariaLabel={label} onChange={(checked) => update.mutate({ [key]: checked })} />
            </div>
          ))}
        </div>
      )}
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </PersonalContent>
  );
}

function AgentPreferenceSettings() {
  const utils = trpc.useUtils();
  const query = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({ onSuccess: () => utils.userSettingsRouter.queryUserSettings.invalidate() });
  const [draft, setDraft] = useState({ temperature: '', timeout: '', context: '' });
  useEffect(() => {
    if (query.data)
      setDraft({
        temperature: String(query.data.defaultTemperature ?? 0.7),
        timeout: String(query.data.defaultTimeout),
        context: query.data.contextWindowCapTokens ? String(query.data.contextWindowCapTokens) : '',
      });
  }, [query.data]);
  if (!query.data)
    return (
      <PersonalContent
        title={uiText('components.agents.9930c6')}
        description={uiText('settings.personal.defaults.used.when.an.agent.does.not.define.b4c47c')}
        icon="Agents"
      >
        <InlineStatus>{query.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}</InlineStatus>
      </PersonalContent>
    );
  const save = () =>
    update.mutate({
      id: query.data.id,
      defaultTemperature: Number(draft.temperature),
      defaultTimeout: Number(draft.timeout),
      contextWindowCapTokens: draft.context.trim() ? Number(draft.context) : null,
    });
  return (
    <PersonalContent
      title={uiText('components.agents.9930c6')}
      description={uiText('settings.personal.defaults.used.when.an.agent.does.not.define.b4c47c')}
      icon="Agents"
    >
      <div style={{ display: 'grid', gap: 12, maxWidth: 620 }}>
        {[
          [uiText('components.temperature.df1278'), 'temperature'],
          ['Timeout (ms)', 'timeout'],
          [uiText('components.context.cap.tokens.c545b7'), 'context'],
        ].map(([label, key]) => (
          <label key={key} style={{ display: 'grid', gap: 5, fontSize: 12 }}>
            <strong>{label}</strong>
            <input
              type="number"
              value={draft[key as keyof typeof draft]}
              onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
              style={{ minHeight: 36, padding: '0 10px' }}
            />
          </label>
        ))}
        <Button variant="primary" disabled={update.isPending} onClick={save}>
          {uiText('settings.save.preferences.77d894')}
        </Button>
        {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
      </div>
    </PersonalContent>
  );
}

function VoicePreferenceSettings() {
  const utils = trpc.useUtils();
  const query = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({ onSuccess: () => utils.userSettingsRouter.queryUserSettings.invalidate() });
  if (!query.data)
    return (
      <PersonalContent
        title={uiText('components.voice.0d1c9a')}
        description={uiText('settings.personal.language.for.voice.prompts.and.transcriptions.03be3e')}
        icon="Mic"
      >
        <InlineStatus>{uiText('console.loading.preferences.1c0f4e')}</InlineStatus>
      </PersonalContent>
    );
  return (
    <PersonalContent
      title={uiText('components.voice.0d1c9a')}
      description={uiText('settings.personal.language.for.voice.prompts.and.transcriptions.03be3e')}
      icon="Mic"
    >
      <label style={{ display: 'grid', gap: 6, maxWidth: 420 }}>
        <strong>{uiText('components.preferred.language.9064d0')}</strong>
        <input
          defaultValue={query.data.transcriptionLanguage ?? ''}
          placeholder={uiText('console.automatic.c9c992')}
          onBlur={(event) => update.mutate({ id: query.data.id, transcriptionLanguage: event.target.value.trim() || null })}
          style={{ minHeight: 36, padding: '0 10px' }}
        />
        <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('settings.the.installed.whisper.model.is.a.device.setting.managed.091f40')}</span>
      </label>
    </PersonalContent>
  );
}

function PersonalMemorySettings() {
  const auth = useAuth();
  return (
    <PersonalContent
      title={uiText('console.my.memory.c4baca')}
      description={uiText('settings.profile.and.private.memories.separate.from.any.project.dfee35')}
      icon="Brain"
    >
      <InlineStatus compact tone={auth.isAuthenticated && !auth.isMockAuth ? 'success' : 'info'}>
        {auth.isAuthenticated && !auth.isMockAuth
          ? uiText('settings.connected.account.private.sync.enabled.f28320')
          : uiText('settings.local.profile.available.offline.on.this.device.758971')}
      </InlineStatus>
      <MemoryScopeDetail scopeType={MemoryScopeType.USER} scopeId={null} ready showExplainer showInjectionPreview />
    </PersonalContent>
  );
}
