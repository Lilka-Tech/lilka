import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { AccountSignInSection, GoogleSignInButton, validateMockSignIn } from '@/client/lilka/features/account/SignInPanel';
import { FileExplorerLayoutManager } from '@/client/lilka/features/appearance/FileExplorerLayoutManager';
import { OwnershipChip } from '@/client/lilka/features/console/components/OwnershipChip';
import { IconThemeManager, ThemeManager } from '@/client/lilka/features/console/views/AppearanceView/AppearanceView';
import { BackgroundManager } from '@/client/lilka/features/console/views/AppearanceView/BackgroundManager';
import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { isUiLanguage, setUiLanguage, UI_LANGUAGE, type UiLanguage, t as uiText } from '@/client/lilka/i18n';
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

/** Legacy `/settings/:section` URLs redirect into the projects hub. */
export function SettingsPage() {
  const { section } = useParams<{ section?: string }>();
  const resolved = isPersonalSettingsSection(section) ? section : DEFAULT_PERSONAL_SETTINGS_SECTION;
  return <Navigate to={personalSettingsPath(resolved)} replace />;
}

/**
 * Self-contained settings surface with its own section state, for rendering
 * inline (e.g. inside the projects layout) without relying on the route param.
 */
export function SettingsContent({
  section: controlledSection,
  onSectionChange,
  initialSection = DEFAULT_PERSONAL_SETTINGS_SECTION,
  embedded = true,
}: {
  section?: PersonalSettingsSection;
  onSectionChange?: (section: PersonalSettingsSection) => void;
  initialSection?: PersonalSettingsSection;
  /** When true, skips the nested WorkspaceShell so the projects hub sidebar stays interactive. */
  embedded?: boolean;
}) {
  const [internalSection, setInternalSection] = useState<PersonalSettingsSection>(initialSection);
  const section = controlledSection ?? internalSection;

  const handleSelect = (next: PersonalSettingsSection) => {
    onSectionChange?.(next);
    if (!controlledSection) setInternalSection(next);
  };

  const surface = (
    <>
      <ContextNav
        items={PERSONAL_SETTINGS_SECTIONS.map((item) => ({ ...item }))}
        activeId={section}
        onSelect={(next) => handleSelect(next as PersonalSettingsSection)}
        ariaLabel={uiText('settings.personal.settings.50603a')}
      />
      <PersonalSection section={section} />
    </>
  );

  const containerStyle: CSSProperties = embedded
    ? {
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'row',
        overflow: 'hidden',
      }
    : {
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      };

  return (
    <div className={embedded ? 'lk-personal-settings' : undefined} style={containerStyle}>
      {embedded ? surface : <WorkspaceShell>{surface}</WorkspaceShell>}
    </div>
  );
}

function PersonalSection({ section }: { section: PersonalSettingsSection }): ReactNode {
  switch (section) {
    case 'account':
      return <AccountSettings />;
    case 'appearance':
      return <AppearanceSettings />;
    case 'notifications':
      return <NotificationSettings />;
    case 'voice':
      return <VoicePreferenceSettings />;
    case 'memory':
      return <PersonalMemorySettings />;
    case 'hooks':
      return <PersonalHookSettings />;
  }
}

function PersonalContent({
  title,
  description,
  icon,
  children,
  headerActions,
}: {
  title: string;
  description: string;
  icon: string;
  children: ReactNode;
  /** Pass `null` to hide header actions; omit for default ownership chip. */
  headerActions?: ReactNode | null;
}) {
  return (
    <ContentShell
      breadcrumbs={[uiText('settings.personal.settings.50603a'), title]}
      title={title}
      description={description}
      icon={icon}
      headerActions={headerActions !== undefined ? headerActions : <OwnershipChip owner="user" />}
    >
      {children}
    </ContentShell>
  );
}

/**
 * Editable local display name used as the author of your messages and tasks in
 * shared harnesses. When signed in, the account name is authoritative and this
 * field is shown read-only. No avatar/photo is ever collected.
 */
function LocalUsernameField({ signedIn, accountName }: { signedIn: boolean; accountName: string | null }) {
  const utils = trpc.useUtils();
  const query = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => utils.userSettingsRouter.queryUserSettings.invalidate(),
  });
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (query.data) setDraft(query.data.localDisplayName ?? '');
  }, [query.data]);

  if (signedIn) {
    return (
      <FormField label={uiText('settings.username.label')} helperText={uiText('settings.username.account.help')} value={accountName ?? ''} readOnly disabled />
    );
  }

  const save = () => {
    if (!query.data) return;
    const next = draft.trim();
    update.mutate({ id: query.data.id, localDisplayName: next.length ? next : null }, { onSuccess: () => setSaved(true) });
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <FormField
        label={uiText('settings.username.label')}
        helperText={uiText('settings.username.help')}
        value={draft}
        placeholder={uiText('settings.username.placeholder')}
        onChange={(event) => {
          setDraft(event.target.value);
          setSaved(false);
        }}
        maxLength={80}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <Button variant="default" disabled={update.isPending || !query.data} onClick={save}>
          {uiText('settings.username.save')}
        </Button>
        {saved && !update.isPending ? (
          <InlineStatus compact tone="success">
            {uiText('settings.username.saved')}
          </InlineStatus>
        ) : null}
      </div>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </div>
  );
}

function InterfaceLanguageField() {
  const utils = trpc.useUtils();
  const query = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: async (settings) => {
      await utils.userSettingsRouter.queryUserSettings.invalidate();
      if (!settings || !isUiLanguage(settings.interfaceLanguage)) return;
      setUiLanguage(settings.interfaceLanguage);
      window.location.reload();
    },
  });
  const selected = query.data?.interfaceLanguage ?? UI_LANGUAGE;
  useEffect(() => {
    const persisted = query.data?.interfaceLanguage;
    if (!persisted || persisted === UI_LANGUAGE || !isUiLanguage(persisted)) return;
    setUiLanguage(persisted);
    window.location.reload();
  }, [query.data?.interfaceLanguage]);

  return (
    <>
      <FormSelect
        label={uiText('settings.language.label')}
        helperText={uiText('settings.language.help')}
        aria-label={uiText('settings.language.label')}
        value={selected}
        disabled={!query.data || update.isPending}
        onChange={(event) => {
          if (!query.data || !isUiLanguage(event.target.value)) return;
          update.mutate({
            id: query.data.id,
            interfaceLanguage: event.target.value as UiLanguage,
          });
        }}
      >
        <option value="en">{uiText('settings.language.en')}</option>
        <option value="pt">{uiText('settings.language.pt')}</option>
        <option value="es">{uiText('settings.language.es')}</option>
      </FormSelect>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </>
  );
}

function profileInitials(displayName: string | null): string {
  const trimmed = displayName?.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  return trimmed.slice(0, 2).toUpperCase();
}

function AccountProfileHero({ name, email, badge }: { name: string | null; email: string | null; badge: string }) {
  const label = name?.trim() || uiText('settings.lilka.profile.c3a837');
  return (
    <div
      className="lk-form-panel"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        padding: '18px 20px',
      }}
    >
      <div
        aria-hidden
        style={{
          width: 52,
          height: 52,
          flexShrink: 0,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          fontSize: 15,
          fontWeight: 700,
          letterSpacing: '0.02em',
          color: 'var(--lk-accent-fg, #fff)',
          background: 'color-mix(in oklab, var(--lk-accent) 88%, #000)',
          border: '1px solid color-mix(in oklab, var(--lk-accent) 40%, var(--lk-border))',
        }}
      >
        {profileInitials(name)}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          style={{
            fontSize: 16,
            fontWeight: 600,
            lineHeight: 1.3,
            color: 'var(--lk-fg)',
          }}
        >
          {label}
        </div>
        {email ? (
          <div
            style={{
              marginTop: 4,
              fontSize: 12.5,
              lineHeight: 1.4,
              color: 'var(--lk-fg-3)',
              wordBreak: 'break-word',
            }}
          >
            {email}
          </div>
        ) : null}
        <div
          style={{
            display: 'inline-block',
            marginTop: 10,
            padding: '3px 8px',
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 600,
            color: 'var(--lk-fg-2)',
            background: 'color-mix(in oklab, var(--lk-fg-3) 12%, transparent)',
            border: '1px solid var(--lk-border)',
          }}
        >
          {badge}
        </div>
      </div>
    </div>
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
  const cloudAccount = auth.isAuthenticated && !auth.isMockAuth;

  const submitMock = () => {
    const validationError = validateMockSignIn({
      name: mockName,
      email: mockEmail,
      password: mockPassword,
    });
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    auth.mockLogin({ name: mockName.trim(), email: mockEmail.trim() });
  };

  const onGoogleCredential = async (credential: string) => {
    try {
      setError(null);
      await auth.completeGoogleLogin(credential);
    } catch (err) {
      setError(err instanceof Error ? err.message : uiText('account.could.not.complete.google.sign.in.9441db'));
    }
  };

  return (
    <PersonalContent
      title={uiText('components.account.4d0751')}
      description={uiText('settings.active.identity.and.private.sync.status.ce865c')}
      icon="User"
      headerActions={
        auth.isAuthenticated ? (
          <Button variant="default" onClick={() => void auth.logout()}>
            {uiText('components.sign.out.3ffa2a')}
          </Button>
        ) : null
      }
    >
      <div className="lk-account-profile-stack">
        {auth.isAuthenticated ? (
          <AccountProfileHero
            name={name}
            email={email}
            badge={
              cloudAccount
                ? uiText('settings.connected.account.private.sync.enabled.f28320')
                : uiText('settings.local.profile.available.offline.on.this.device.758971')
            }
          />
        ) : null}

        <InlineStatus tone={cloudAccount ? 'success' : 'info'}>
          {cloudAccount
            ? uiText('settings.connected.account.preferences.and.private.memory.are.separated.by.5f7803')
            : auth.isAuthEnabled
              ? uiText('account.use.your.google.account.to.access.the.remote.api.c8384d')
              : uiText('settings.local.profile.works.offline.and.is.not.sent.to.f350c1')}
        </InlineStatus>

        {!auth.isAuthenticated ? (
          <div className="lk-form-panel" style={{ display: 'grid', gap: 14, padding: '18px 20px' }}>
            <strong style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('components.sign.in.7573ba')}</strong>
            <AccountSignInSection
              error={error}
              onError={setError}
              mockValues={{
                name: mockName,
                email: mockEmail,
                password: mockPassword,
              }}
              onMockChange={(patch) => {
                if (patch.name !== undefined) setMockName(patch.name);
                if (patch.email !== undefined) setMockEmail(patch.email);
                if (patch.password !== undefined) setMockPassword(patch.password);
              }}
              onMockSubmit={submitMock}
              onGoogleCredential={onGoogleCredential}
            />
          </div>
        ) : null}

        {auth.isAuthEnabled && auth.isAuthenticated && auth.isMockAuth ? (
          <div className="lk-form-panel" style={{ display: 'grid', gap: 12, padding: '18px 20px' }}>
            <strong style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('settings.account.connect.cloud.title.a1b2c3')}</strong>
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                lineHeight: 1.55,
                color: 'var(--lk-fg-2)',
              }}
            >
              {uiText('account.use.your.google.account.to.access.the.remote.api.c8384d')}
            </p>
            <GoogleSignInButton
              width="100%"
              onSuccess={onGoogleCredential}
              onError={() => setError(uiText('account.google.sign.in.was.cancelled.or.is.unavailable.e9d43f'))}
            />
            {error ? (
              <p
                role="alert"
                style={{
                  margin: 0,
                  fontSize: 12,
                  color: 'var(--lk-danger, #c53030)',
                }}
              >
                {error}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="lk-settings-fields">
          <LocalUsernameField signedIn={cloudAccount} accountName={name} />
          <InterfaceLanguageField />
        </div>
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
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          minWidth: 0,
          gap: 18,
        }}
      >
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
  const update = trpc.notificationRouter.updatePreferences.useMutation({
    onSuccess: () => utils.notificationRouter.getPreferences.invalidate(),
  });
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
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                padding: 12,
                border: '1px solid var(--lk-border)',
                borderRadius: 8,
              }}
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

function VoicePreferenceSettings() {
  const utils = trpc.useUtils();
  const query = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const update = trpc.userSettingsRouter.updateUserSettings.useMutation({
    onSuccess: () => utils.userSettingsRouter.queryUserSettings.invalidate(),
  });
  if (!query.data)
    return (
      <PersonalContent
        title={uiText('components.voice.0d1c9a')}
        description={uiText('settings.personal.language.for.voice.prompts.and.transcriptions.03be3e')}
        icon="Mic"
      >
        <InlineStatus tone={query.isError ? 'error' : 'info'}>
          {query.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}
        </InlineStatus>
        {query.isError && (
          <button type="button" onClick={() => void query.refetch()}>
            {uiText('harness.implementation.ui.01')}
          </button>
        )}
      </PersonalContent>
    );
  return (
    <PersonalContent
      title={uiText('components.voice.0d1c9a')}
      description={uiText('settings.personal.language.for.voice.prompts.and.transcriptions.03be3e')}
      icon="Mic"
    >
      <FormField
        label={uiText('components.preferred.language.9064d0')}
        helperText={uiText('settings.the.installed.whisper.model.is.a.device.setting.managed.091f40')}
        defaultValue={query.data.transcriptionLanguage ?? ''}
        placeholder={uiText('console.automatic.c9c992')}
        disabled={update.isPending}
        onBlur={(event) => {
          const value = event.target.value.trim() || null;
          if (value !== (query.data.transcriptionLanguage ?? null)) update.mutate({ id: query.data.id, transcriptionLanguage: value });
        }}
      />
      <div role="status" aria-live="polite">
        {update.isPending ? (
          uiText('harness.implementation.ui.02')
        ) : update.isError ? (
          <span role="alert">{update.error.message}</span>
        ) : update.isSuccess ? (
          uiText('harness.implementation.ui.03')
        ) : null}
      </div>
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

function PersonalHookSettings() {
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  return (
    <PersonalContent title={uiText('settings.hooks.title')} description={uiText('hooks.scope.personalSettingsHelp')} icon="Bolt">
      {settings.data?.id ? (
        <ScopedHookConfiguration
          owner={{
            type: 'user',
            id: settings.data.activeAccountId ?? settings.data.id,
          }}
        />
      ) : null}
    </PersonalContent>
  );
}
