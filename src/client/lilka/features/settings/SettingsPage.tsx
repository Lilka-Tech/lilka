import { type ReactNode, useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';
import { AccountSignInSection, GoogleSignInButton, validateMockSignIn } from '@/client/lilka/features/account/SignInPanel';
import { AmbientCaptureSettingsSection } from '@/client/lilka/features/ambient-capture/AmbientCaptureSettingsSection';
import { FileExplorerLayoutManager } from '@/client/lilka/features/appearance/FileExplorerLayoutManager';
import { OwnershipChip } from '@/client/lilka/features/console/components/OwnershipChip';
import { IconThemeManager, ThemeManager } from '@/client/lilka/features/console/views/AppearanceView/AppearanceView';
import { BackgroundManager } from '@/client/lilka/features/console/views/AppearanceView/BackgroundManager';
import { ExecutionRecoveryTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ExecutionRecoveryTab';
import { UpdatesTab } from '@/client/lilka/features/console/views/SettingsView/tabs/UpdatesTab';
import { isUiLanguage, setUiLanguage, UI_LANGUAGE, type UiLanguage, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { LilkagentSettings } from './LilkagentSettings';
import styles from './SettingsPage.module.css';
import {
  DEFAULT_PERSONAL_SETTINGS_SECTION,
  isPersonalSettingsSection,
  legacyVoiceSettingsPath,
  PERSONAL_SETTINGS_SECTIONS,
  type PersonalSettingsSection,
  personalSettingsPath,
} from './settings-navigation';
import { TranscriptionSettingsBody } from './TranscriptionSettings';

function SettingsPanel({
  eyebrow,
  title,
  description,
  flush = false,
  children,
}: {
  eyebrow?: string;
  title?: ReactNode;
  description?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  const hasHeader = Boolean(eyebrow || title || description);
  return (
    <Panel as="section" radius={12} elevated className={styles.panel}>
      {hasHeader ? (
        <header className={styles.panelHeader}>
          <div className={styles.panelHeaderText}>
            {eyebrow ? (
              <Text as="span" size={10} weight={700} tone="subtle" className={styles.eyebrow}>
                {eyebrow}
              </Text>
            ) : null}
            {title ? (
              <div className={styles.panelTitleRow}>
                <Text as="h3" size={14} weight={600} className={styles.panelTitle}>
                  {title}
                </Text>
              </div>
            ) : null}
            {description ? (
              <Text as="p" size={12} tone="secondary" leading={1.5} className={styles.panelDescription}>
                {description}
              </Text>
            ) : null}
          </div>
        </header>
      ) : null}
      <div className={flush ? styles.panelBodyFlush : styles.panelBody}>{children}</div>
    </Panel>
  );
}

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
        ariaLabel={uiText('chat.settings.cfe85a')}
        variant="explorer"
      />
      <PersonalSection section={section} />
    </>
  );

  return (
    <div className={`${embedded ? 'lk-personal-settings' : ''} ${embedded ? styles.containerRow : styles.containerColumn}`.trim()}>
      {embedded ? surface : <WorkspaceShell>{surface}</WorkspaceShell>}
    </div>
  );
}

function PersonalSection({ section }: { section: PersonalSettingsSection }): ReactNode {
  switch (section) {
    case 'account':
      return <AccountSettings />;
    case 'lilkagent':
      return <LilkagentSettings />;
    case 'appearance':
      return <AppearanceSettings />;
    case 'transcription':
      return (
        <PersonalContent title={uiText('console.transcription.cd57aa')} description={uiText('settings.transcription.description')} icon="Mic">
          <TranscriptionSettingsBody />
        </PersonalContent>
      );
    case 'capture':
      return (
        <PersonalContent title={uiText('ambient.settings.title')} description={uiText('ambient.settings.description')} icon="PlayO">
          <AmbientCaptureSettingsSection />
        </PersonalContent>
      );
    case 'execution':
      return (
        <PersonalContent
          title={uiText('console.execution.and.recovery.5a379d')}
          description={uiText('console.resume.behavior.and.limits.applied.by.this.installation.d9371e')}
          icon="Activity"
        >
          <ExecutionRecoveryTab includeUserContextLimit />
        </PersonalContent>
      );
    case 'notifications':
      return <NotificationSettings />;
    case 'updates':
      return (
        <PersonalContent
          title={uiText('console.updates.cfeb11')}
          description={uiText('console.installed.application.version.and.updates.9a0a8b')}
          icon="Download"
          headerActions={<OwnershipChip owner="device" />}
        >
          <UpdatesTab />
        </PersonalContent>
      );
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
      breadcrumbs={[uiText('chat.settings.cfe85a'), title]}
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
    <Grid gap={10}>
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
      <Inline gap={8} wrap>
        <Button variant="primary" size="sm" disabled={update.isPending || !query.data} onClick={save}>
          {uiText('settings.username.save')}
        </Button>
        {saved && !update.isPending ? (
          <InlineStatus compact tone="success">
            {uiText('settings.username.saved')}
          </InlineStatus>
        ) : null}
      </Inline>
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
    </Grid>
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
    <SettingsPanel>
      <Inline align="center" gap={16}>
        <Text aria-hidden as="div" size={15} weight={700} className={styles.avatar}>
          {profileInitials(name)}
        </Text>
        <div className={styles.heroText}>
          <Text as="div" size={15} weight={600} tone="default" leading={1.3}>
            {label}
          </Text>
          {email ? (
            <Text as="div" tone="muted" leading={1.4} size={12} className={styles.breakWord}>
              {email}
            </Text>
          ) : null}
          <div>
            <Chip tone={cloudAccount ? 'ok' : 'default'}>{badge}</Chip>
          </div>
        </div>
      </Inline>
    </SettingsPanel>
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
      <Stack className="lk-account-profile-stack">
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
          <SettingsPanel eyebrow="Autenticação" title={uiText('components.sign.in.7573ba')}>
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
          </SettingsPanel>
        ) : null}

        {auth.isAuthEnabled && auth.isAuthenticated && auth.isMockAuth ? (
          <SettingsPanel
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
              <Text role="alert" as="p" size={12} tone="err" className={styles.noMargin}>
                {error}
              </Text>
            ) : null}
          </SettingsPanel>
        ) : null}

        <SettingsPanel eyebrow="Preferências Locais" title={uiText('settings.identity.title')}>
          <Grid className="lk-settings-fields" gap={16}>
            <LocalUsernameField signedIn={cloudAccount} accountName={name} />
            <hr className={styles.divider} />
            <InterfaceLanguageField />
          </Grid>
        </SettingsPanel>
      </Stack>
    </PersonalContent>
  );
}

function WorkPanelGitTabSettings() {
  const { preferences, updatePreferences } = useWorkspacePreferences();
  const label = uiText('appearance.showGitTab.label');
  return (
    <div className={`lk-form-panel ${styles.toggleRow}`}>
      <div className={styles.toggleRowText}>
        <Text as="span" size={13} tone="default">
          {label}
        </Text>
        <Text as="span" size={12} tone="secondary" leading={1.45}>
          {uiText('appearance.showGitTab.description')}
        </Text>
      </div>
      <Toggle on={preferences.workShowGitTab} ariaLabel={label} onChange={(checked) => updatePreferences({ workShowGitTab: checked })} />
    </div>
  );
}

function AppearanceSettings() {
  return (
    <PersonalContent
      title={uiText('settings.appearance.8ecb9f')}
      description={uiText('settings.the.selection.belongs.to.your.profile.custom.resources.remain.56297b')}
      icon="Settings"
    >
      <Stack className={styles.stackGap18}>
        <WorkPanelGitTabSettings />
        <ThemeManager />
        <IconThemeManager />
        <FileExplorerLayoutManager />
        <BackgroundManager />
      </Stack>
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
      <Stack className={styles.stackMax680}>
        {!query.data ? (
          <InlineStatus>{query.isError ? uiText('console.failed.to.load.preferences.28b52e') : uiText('console.loading.preferences.1c0f4e')}</InlineStatus>
        ) : (
          <SettingsPanel eyebrow="Inbox Local" title={uiText('settings.notifications.title')} flush>
            <div className={styles.rowList}>
              {NOTIFICATION_OPTIONS.map(([key, label]) => (
                <div key={key} className={styles.rowItem}>
                  <Text as="span" size={13} weight={600} className={styles.rowItemTitle}>
                    {label}
                  </Text>
                  <Toggle on={query.data[key]} disabled={update.isPending} ariaLabel={label} onChange={(checked) => update.mutate({ [key]: checked })} />
                </div>
              ))}
            </div>
          </SettingsPanel>
        )}
        {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
      </Stack>
    </PersonalContent>
  );
}
