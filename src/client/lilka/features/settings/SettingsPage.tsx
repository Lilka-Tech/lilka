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
import { OAuthTab } from '@/client/lilka/features/console/views/AiView/OAuthTab';
import { IconThemeManager, ThemeManager } from '@/client/lilka/features/console/views/AppearanceView/AppearanceView';
import { BackgroundManager } from '@/client/lilka/features/console/views/AppearanceView/BackgroundManager';
import { ConversationReadabilityManager } from '@/client/lilka/features/console/views/AppearanceView/ConversationReadabilityManager';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ConversationPresentationSettings } from './ConversationPresentationSettings';
import {
  accountTabForSection,
  DEFAULT_PERSONAL_SETTINGS_SECTION,
  isPersonalSettingsSection,
  PERSONAL_SETTINGS_SECTIONS,
  type PersonalSettingsSection,
  PROFILE_TAB_SECTIONS,
  personalSettingsPath,
  SETTINGS_TAB_SECTIONS,
} from './settings-navigation';

export function SettingsPage() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  if (!section) return <Navigate to={personalSettingsPath(DEFAULT_PERSONAL_SETTINGS_SECTION)} replace />;
  if (!isPersonalSettingsSection(section)) return <Navigate to={personalSettingsPath(DEFAULT_PERSONAL_SETTINGS_SECTION)} replace />;

  const activeTab = accountTabForSection(section);
  const tabSectionIds = activeTab === 'perfil' ? PROFILE_TAB_SECTIONS : SETTINGS_TAB_SECTIONS;
  const navItems = PERSONAL_SETTINGS_SECTIONS.filter((item) => tabSectionIds.includes(item.id));

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <WorkspaceShell>
        <ContextNav
          items={navItems.map((item) => ({ ...item }))}
          activeId={section}
          onSelect={(next) => navigate(personalSettingsPath(next as PersonalSettingsSection))}
          ariaLabel={activeTab === 'perfil' ? 'Perfil' : 'Configurações'}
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
          title="Contas conectadas"
          description="Conexões OAuth pertencem ao seu perfil, mas os tokens permanecem somente neste dispositivo."
          icon="Lock"
        >
          <OAuthTab />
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
      breadcrumbs={['Configurações pessoais', title]}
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
      setError('Informe nome e e-mail para continuar.');
      return;
    }
    if (mockPassword.trim().length < 4) {
      setError('Use uma senha mock com pelo menos 4 caracteres.');
      return;
    }
    auth.mockLogin({ name: mockName.trim(), email: mockEmail.trim() });
  };

  return (
    <PersonalContent title="Conta" description="Identidade ativa e estado da sincronização privada." icon="User">
      <div style={{ display: 'grid', gap: 10, maxWidth: 620 }}>
        <InlineStatus tone={auth.isAuthenticated && !auth.isMockAuth ? 'success' : 'info'}>
          {auth.isAuthenticated && !auth.isMockAuth
            ? 'Conta conectada · preferências e memória privada particionadas por conta.'
            : 'Perfil local · funciona offline e não é enviado ao Harness.'}
        </InlineStatus>
        {name || email ? (
          <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10 }}>
            <strong>{name ?? 'Perfil Lilka'}</strong>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, marginTop: 4 }}>{email}</div>
          </div>
        ) : null}

        {auth.isAuthenticated ? (
          <div>
            <Button variant="ghost" onClick={() => void auth.logout()}>
              Sair
            </Button>
          </div>
        ) : auth.isAuthEnabled ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>Entrar</strong>
            <div style={{ display: 'flex' }}>
              <GoogleLogin
                onSuccess={async (response) => {
                  setError(null);
                  if (!response.credential) {
                    setError('Não foi possível obter credencial do Google.');
                    return;
                  }
                  try {
                    await auth.completeGoogleLogin(response.credential);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Falha ao concluir login com Google.');
                  }
                }}
                onError={() => setError('Login com Google cancelado ou indisponível.')}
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
            <strong style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>Entrar (mock local)</strong>
            <input
              aria-label="Nome"
              placeholder="Nome"
              value={mockName}
              onChange={(event) => setMockName(event.target.value)}
              autoComplete="name"
              style={{ minHeight: 36, padding: '0 10px' }}
            />
            <input
              aria-label="E-mail"
              type="email"
              placeholder="E-mail"
              value={mockEmail}
              onChange={(event) => setMockEmail(event.target.value)}
              autoComplete="email"
              style={{ minHeight: 36, padding: '0 10px' }}
            />
            <input
              aria-label="Senha (mock)"
              type="password"
              placeholder="Senha (mock)"
              value={mockPassword}
              onChange={(event) => setMockPassword(event.target.value)}
              autoComplete="current-password"
              style={{ minHeight: 36, padding: '0 10px' }}
            />
            <div>
              <Button variant="primary" onClick={submitMock}>
                Entrar com e-mail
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
      title="Aparência"
      description="A seleção pertence ao seu perfil; recursos customizados continuam instalados somente neste dispositivo."
      icon="Settings"
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, gap: 18 }}>
        <ConversationPresentationSettings />
        <section aria-label="Leitura e movimento" style={{ display: 'grid', gap: 12, minWidth: 0 }}>
          <h2>Leitura e movimento</h2>
          <ConversationReadabilityManager />
        </section>
        <ThemeManager />
        <IconThemeManager />
        <FileExplorerLayoutManager />
        <BackgroundManager />
      </div>
    </PersonalContent>
  );
}

const NOTIFICATION_OPTIONS = [
  ['taskCompleted', 'Task concluída'],
  ['taskFailed', 'Falha em task'],
  ['triggerFailed', 'Falha em trigger'],
  ['agentMessage', 'Mensagem de agente'],
  ['improvementProposal', 'Proposta de melhoria'],
  ['agencyCompleted', 'Agência concluída'],
] as const;

function NotificationSettings() {
  const utils = trpc.useUtils();
  const query = trpc.notificationRouter.getPreferences.useQuery();
  const update = trpc.notificationRouter.updatePreferences.useMutation({ onSuccess: () => utils.notificationRouter.getPreferences.invalidate() });
  return (
    <PersonalContent title="Notificações" description="Escolha quais eventos aparecem no Inbox deste perfil local." icon="Bell">
      {!query.data ? (
        <InlineStatus>{query.isError ? 'Falha ao carregar preferências.' : 'Carregando preferências…'}</InlineStatus>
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
      <PersonalContent title="Agentes" description="Defaults pessoais usados quando um agente não define um valor próprio." icon="Agents">
        <InlineStatus>{query.isError ? 'Falha ao carregar preferências.' : 'Carregando preferências…'}</InlineStatus>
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
    <PersonalContent title="Agentes" description="Defaults pessoais usados quando um agente não define um valor próprio." icon="Agents">
      <div style={{ display: 'grid', gap: 12, maxWidth: 620 }}>
        {[
          ['Temperatura', 'temperature'],
          ['Timeout (ms)', 'timeout'],
          ['Teto de contexto (tokens)', 'context'],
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
          Salvar preferências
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
      <PersonalContent title="Voz" description="Idioma pessoal para prompts de voz e transcrições." icon="Mic">
        <InlineStatus>Carregando preferências…</InlineStatus>
      </PersonalContent>
    );
  return (
    <PersonalContent title="Voz" description="Idioma pessoal para prompts de voz e transcrições." icon="Mic">
      <label style={{ display: 'grid', gap: 6, maxWidth: 420 }}>
        <strong>Idioma preferido</strong>
        <input
          defaultValue={query.data.transcriptionLanguage ?? ''}
          placeholder="Automático"
          onBlur={(event) => update.mutate({ id: query.data.id, transcriptionLanguage: event.target.value.trim() || null })}
          style={{ minHeight: 36, padding: '0 10px' }}
        />
        <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>O modelo Whisper instalado é uma configuração do dispositivo e fica no Console.</span>
      </label>
    </PersonalContent>
  );
}

function PersonalMemorySettings() {
  const auth = useAuth();
  return (
    <PersonalContent title="Minha memória" description="Perfil e lembranças privadas, separados de qualquer projeto." icon="Brain">
      <InlineStatus compact tone={auth.isAuthenticated && !auth.isMockAuth ? 'success' : 'info'}>
        {auth.isAuthenticated && !auth.isMockAuth ? 'Conta conectada · sincronização privada ativa.' : 'Perfil local · disponível offline neste dispositivo.'}
      </InlineStatus>
      <MemoryScopeDetail scopeType={MemoryScopeType.USER} scopeId={null} ready showExplainer showInjectionPreview />
    </PersonalContent>
  );
}
