import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EditorialBadge, EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { AccountSignInSection, GoogleSignInButton, validateMockSignIn } from '@/client/lilka/features/account/SignInPanel';
import { FileExplorerLayoutManager } from '@/client/lilka/features/appearance/FileExplorerLayoutManager';
import { OwnershipChip } from '@/client/lilka/features/console/components/OwnershipChip';
import { IconThemeManager, ThemeManager } from '@/client/lilka/features/console/views/AppearanceView/AppearanceView';
import { BackgroundManager } from '@/client/lilka/features/console/views/AppearanceView/BackgroundManager';
import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { NativeMemoryWorkspace } from '@/client/lilka/features/memories/components/NativeMemoryWorkspace';
import { isUiLanguage, setUiLanguage, UI_LANGUAGE, type UiLanguage, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ConversationPresentationSettings } from './ConversationPresentationSettings';
import {
  DEFAULT_PERSONAL_SETTINGS_SECTION,
  isPersonalSettingsSection,
  legacyVoiceSettingsPath,
  PERSONAL_SETTINGS_SECTIONS,
  type PersonalSettingsSection,
  personalSettingsPath,
} from './settings-navigation';

/** Legacy `/settings/:section` URLs redirect into the projects hub. */
export function SettingsPage() {
  const { section } = useParams<{ section?: string }>();
  const resolved = isPersonalSettingsSection(section) ? section : DEFAULT_PERSONAL_SETTINGS_SECTION;
  return <Navigate to={legacyVoiceSettingsPath(section) ?? personalSettingsPath(resolved)} replace />;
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
      <div className={editorialStyles.inlineActions}>
        <Button variant="primary" size="sm" disabled={update.isPending || !query.data} onClick={save}>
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

function AccountProfileHero({ name, email, badge, cloudAccount }: { name: string | null; email: string | null; badge: string; cloudAccount: boolean }) {
  const label = name?.trim() || uiText('settings.lilka.profile.c3a837');
  return (
    <EditorialPanel>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div
          aria-hidden
          style={{
            width: 48,
            height: 48,
            flexShrink: 0,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            fontSize: 15,
            fontWeight: 700,
            letterSpacing: '0.02em',
            color: 'var(--lk-accent-fg, #fff)',
            background: 'var(--lk-accent)',
          }}
        >
          {profileInitials(name)}
        </div>
        <div style={{ minWidth: 0, flex: 1, display: 'grid', gap: 4 }}>
          <div style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.3, color: 'var(--lk-fg)' }}>{label}</div>
          {email ? <div style={{ fontSize: 12.5, lineHeight: 1.4, color: 'var(--lk-fg-3)', wordBreak: 'break-word' }}>{email}</div> : null}
          <div>
            <EditorialBadge tone={cloudAccount ? 'ok' : 'neutral'}>{badge}</EditorialBadge>
          </div>
        </div>
      </div>
    </EditorialPanel>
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
          <Button variant="default" size="sm" onClick={() => void auth.logout()}>
            {uiText('components.sign.out.3ffa2a')}
          </Button>
        ) : null
      }
    >
      <div className={`lk-account-profile-stack ${editorialStyles.stack}`}>
        {auth.isAuthenticated ? (
          <AccountProfileHero
            name={name}
            email={email}
            cloudAccount={cloudAccount}
            badge={
              cloudAccount
                ? uiText('settings.connected.account.private.sync.enabled.f28320')
                : uiText('settings.local.profile.available.offline.on.this.device.758971')
            }
          />
        ) : null}

        <InlineStatus tone={cloudAccount ? 'success' : 'info'}>
          {cloudAccount ? uiText('settings.connected.account.preferences.and.private.memory.are.separated.by.5f7803') : uiText('account.localWithoutAccount')}
        </InlineStatus>

        {!auth.isAuthenticated ? (
          <EditorialPanel eyebrow="Autenticação" title={uiText('components.sign.in.7573ba')}>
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
          </EditorialPanel>
        ) : null}

        {auth.isAuthEnabled && auth.isAuthenticated && auth.isMockAuth ? (
          <EditorialPanel
            eyebrow="Nuvem"
            title={uiText('settings.account.connect.cloud.title.a1b2c3')}
            description={uiText('account.use.your.google.account.to.access.the.remote.api.c8384d')}
          >
            <GoogleSignInButton
              width="100%"
              onSuccess={onGoogleCredential}
              onError={() => setError(uiText('account.google.sign.in.was.cancelled.or.is.unavailable.e9d43f'))}
            />
            {error ? (
              <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--lk-err)' }}>
                {error}
              </p>
            ) : null}
          </EditorialPanel>
        ) : null}

        <EditorialPanel eyebrow="Preferências Locais" title={uiText('settings.identity.title')}>
          <div className="lk-settings-fields" style={{ display: 'grid', gap: 16 }}>
            <LocalUsernameField signedIn={cloudAccount} accountName={name} />
            <hr className={editorialStyles.divider} />
            <InterfaceLanguageField />
          </div>
        </EditorialPanel>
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
      <div className={editorialStyles.stack} style={{ gap: 18 }}>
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
      <div className={editorialStyles.stack} style={{ maxWidth: 680 }}>
        {!query.data ? (
          <InlineStatus>{query.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}</InlineStatus>
        ) : (
          <EditorialPanel eyebrow="Inbox Local" title={uiText('settings.notifications.title')} flush>
            <div className={editorialStyles.rowList}>
              {NOTIFICATION_OPTIONS.map(([key, label]) => (
                <div key={key} className={editorialStyles.rowItem}>
                  <span className={editorialStyles.rowItemTitle}>{label}</span>
                  <Toggle on={query.data[key]} disabled={update.isPending} ariaLabel={label} onChange={(checked) => update.mutate({ [key]: checked })} />
                </div>
              ))}
            </div>
          </EditorialPanel>
        )}
        {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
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
      <div className={editorialStyles.stack}>
        <InlineStatus compact tone={auth.isAuthenticated && !auth.isMockAuth ? 'success' : 'info'}>
          {auth.isAuthenticated && !auth.isMockAuth
            ? uiText('settings.connected.account.private.sync.enabled.f28320')
            : uiText('settings.local.profile.available.offline.on.this.device.758971')}
        </InlineStatus>
        <NativeMemoryWorkspace mode="user" />
      </div>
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
