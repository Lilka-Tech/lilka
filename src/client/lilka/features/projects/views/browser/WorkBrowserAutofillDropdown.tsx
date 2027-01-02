import { type CSSProperties, type FormEvent, type KeyboardEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { SelectionRect } from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';
import { t as uiText } from '@/client/lilka/i18n';
import type { VaultSummary, WebLoginCandidate } from '@/shared/vault-providers/vault-provider.types';
import styles from './WorkBrowserAutofillDropdown.module.css';

export interface WorkBrowserAutofillAnchor {
  tabId: string;
  fieldToken: string;
  fieldKind: 'username' | 'password' | 'new-password';
  rect: SelectionRect;
  url: string;
  origin: string;
  title: string;
  hasUsernameField: boolean;
  hasPasswordField: boolean;
  hasConfirmPasswordField: boolean;
  currentUsername: string;
}

type AutofillApi = NonNullable<NonNullable<typeof window.electronAPI>['workBrowserAutofill']>;

function defaultTitleForAnchor(anchor: WorkBrowserAutofillAnchor): string {
  try {
    return new URL(anchor.url).hostname.replace(/^www\./, '');
  } catch {
    return anchor.title || 'Login';
  }
}

function computePositionStyle(rect: SelectionRect, mode: 'select' | 'create'): CSSProperties {
  const estimatedHeight = mode === 'create' ? 320 : 250;
  const width = 308;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 900;
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const placeAbove = rect.bottom + estimatedHeight + 12 > viewportHeight && rect.top > estimatedHeight;
  const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
  return placeAbove ? { left, bottom: Math.max(8, viewportHeight - rect.top + 6) } : { left, top: Math.max(8, rect.bottom + 6) };
}

function nextCandidateIndex(key: string, current: number, total: number): number | null {
  if (key === 'ArrowDown') return (current + 1) % total;
  if (key === 'ArrowUp') return (current - 1 + total) % total;
  return null;
}

function AutofillHeader({ title, unlocked, onLock, onClose }: { title: string; unlocked: boolean; onLock: () => void; onClose: () => void }) {
  return (
    <div className={styles.header}>
      <div className={styles.headerTitle}>
        <Icon name="Lock" className={styles.iconSmall} />
        <span>{title}</span>
      </div>
      <div style={{ display: 'flex', gap: 2 }}>
        {unlocked ? (
          <button
            type="button"
            className={styles.iconBtn}
            title={uiText('browser.autofill.lock')}
            aria-label={uiText('browser.autofill.lock')}
            onClick={onLock}
          >
            <Icon name="EyeOff" className={styles.iconSmall} />
          </button>
        ) : null}
        <button
          type="button"
          className={styles.iconBtn}
          title={uiText('browser.autofill.close')}
          aria-label={uiText('browser.autofill.close')}
          onClick={onClose}
        >
          <Icon name="X" className={styles.iconSmall} />
        </button>
      </div>
    </div>
  );
}

function AutofillLockedView({
  providerLabel,
  isNewPassword,
  busy,
  error,
  onUnlock,
}: {
  providerLabel: string;
  isNewPassword: boolean;
  busy: boolean;
  error: string | null;
  onUnlock: () => void;
}) {
  return (
    <div className={styles.body}>
      {isNewPassword ? <span className={styles.newPasswordBanner}>{uiText('browser.autofill.newPasswordHint')}</span> : null}
      <Button type="button" variant="primary" size="sm" disabled={busy} onClick={onUnlock}>
        <Icon name="Lock" className={styles.iconSmall} />
        {busy ? uiText('browser.autofill.unlocking') : uiText('browser.autofill.unlock', { provider: providerLabel })}
      </Button>
      {error ? <p className={styles.errorText}>{error}</p> : null}
    </div>
  );
}

function PasswordFieldControls({
  id,
  password,
  showPassword,
  onPasswordChange,
  onToggleShowPassword,
  onRegenerate,
}: {
  id: string;
  password: string;
  showPassword: boolean;
  onPasswordChange: (value: string) => void;
  onToggleShowPassword: () => void;
  onRegenerate: () => void;
}) {
  const toggleLabel = showPassword ? uiText('browser.autofill.hidePassword') : uiText('browser.autofill.showPassword');
  return (
    <div className={styles.passwordRow}>
      <input
        id={id}
        type={showPassword ? 'text' : 'password'}
        className={`${styles.fieldInput} ${styles.mono}`}
        value={password}
        onChange={(event) => onPasswordChange(event.target.value)}
        required
      />
      <button type="button" className={styles.iconBtn} aria-label={toggleLabel} onClick={onToggleShowPassword}>
        <Icon name={showPassword ? 'EyeOff' : 'Eye'} className={styles.iconSmall} />
      </button>
      <button type="button" className={styles.iconBtn} aria-label={uiText('browser.autofill.regenerate')} onClick={onRegenerate}>
        <Icon name="Refresh" className={styles.iconSmall} />
      </button>
      <button
        type="button"
        className={styles.iconBtn}
        aria-label={uiText('browser.autofill.copyPassword')}
        onClick={() => void navigator.clipboard?.writeText(password)}
      >
        <Icon name="Copy" className={styles.iconSmall} />
      </button>
    </div>
  );
}

function AutofillSelectView({
  candidates,
  searchQuery,
  selectedIndex,
  otpCopiedId,
  busy,
  error,
  isNewPassword,
  onSearchChange,
  onHoverIndex,
  onSelect,
  onCopyOtp,
  onCreateNew,
}: {
  candidates: WebLoginCandidate[];
  searchQuery: string;
  selectedIndex: number;
  otpCopiedId: string | null;
  busy: boolean;
  error: string | null;
  isNewPassword: boolean;
  onSearchChange: (value: string) => void;
  onHoverIndex: (index: number) => void;
  onSelect: (candidate: WebLoginCandidate) => void;
  onCopyOtp: (candidate: WebLoginCandidate) => void;
  onCreateNew: () => void;
}) {
  return (
    <>
      <div className={styles.body}>
        <input
          type="search"
          className={styles.searchInput}
          placeholder={uiText('browser.autofill.searchPlaceholder')}
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
        />
        {candidates.length === 0 ? (
          <p className={styles.emptyText}>{uiText('browser.autofill.noMatches')}</p>
        ) : (
          <div className={styles.candidateList} role="listbox">
            {candidates.map((candidate, index) => (
              <div key={candidate.id} className={styles.candidateRow} role="option" aria-selected={index === selectedIndex} tabIndex={-1}>
                <button
                  type="button"
                  disabled={busy}
                  className={`${styles.candidateBtn}${index === selectedIndex ? ` ${styles.candidateBtnActive}` : ''}`}
                  onMouseEnter={() => onHoverIndex(index)}
                  onClick={() => onSelect(candidate)}
                >
                  <span className={styles.candidateTitle}>{candidate.title}</span>
                  <span className={styles.candidateMeta}>
                    <span>{candidate.username || '—'}</span>
                    {candidate.vaultName ? <span className={styles.vaultBadge}>{candidate.vaultName}</span> : null}
                  </span>
                </button>
                <Button type="button" size="sm" variant="ghost" title={uiText('browser.autofill.copyOtp')} onClick={() => onCopyOtp(candidate)}>
                  {otpCopiedId === candidate.id ? uiText('browser.autofill.otpCopied') : uiText('browser.autofill.copyOtp')}
                </Button>
              </div>
            ))}
          </div>
        )}
        {error ? <p className={styles.errorText}>{error}</p> : null}
      </div>
      <div className={styles.footer}>
        <Button type="button" size="sm" variant={isNewPassword ? 'primary' : 'ghost'} className={styles.primaryAction} onClick={onCreateNew}>
          <Icon name="Plus" className={styles.iconSmall} />
          {uiText('browser.autofill.createNew')}
        </Button>
      </div>
    </>
  );
}

function VaultOptionSelect({ vaults, value, onChange }: { vaults: VaultSummary[]; value: string; onChange: (value: string) => void }) {
  if (vaults.length === 0) return null;
  return (
    <label className={styles.fieldLabel}>
      <span>{uiText('browser.autofill.fieldVault')}</span>
      <select className={styles.fieldSelect} value={value} onChange={(event) => onChange(event.target.value)}>
        {vaults.map((vault) => (
          <option key={vault.id} value={vault.id}>
            {vault.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function AutofillCreateView({
  title,
  username,
  password,
  vaultId,
  vaults,
  showPassword,
  busy,
  error,
  onTitleChange,
  onUsernameChange,
  onPasswordChange,
  onVaultChange,
  onToggleShowPassword,
  onRegenerate,
  onBack,
  onSubmit,
}: {
  title: string;
  username: string;
  password: string;
  vaultId: string;
  vaults: VaultSummary[];
  showPassword: boolean;
  busy: boolean;
  error: string | null;
  onTitleChange: (value: string) => void;
  onUsernameChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onVaultChange: (value: string) => void;
  onToggleShowPassword: () => void;
  onRegenerate: () => void;
  onBack: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <form onSubmit={onSubmit}>
      <div className={styles.body}>
        <label className={styles.fieldLabel}>
          <span>{uiText('browser.autofill.fieldTitle')}</span>
          <input className={styles.fieldInput} value={title} onChange={(event) => onTitleChange(event.target.value)} required />
        </label>
        <label className={styles.fieldLabel}>
          <span>{uiText('browser.autofill.fieldUsername')}</span>
          <input className={styles.fieldInput} value={username} onChange={(event) => onUsernameChange(event.target.value)} autoComplete="off" />
        </label>
        <VaultOptionSelect vaults={vaults} value={vaultId} onChange={onVaultChange} />
        <label className={styles.fieldLabel} htmlFor="autofill-new-password-input">
          <span>{uiText('browser.autofill.fieldPassword')}</span>
          <PasswordFieldControls
            id="autofill-new-password-input"
            password={password}
            showPassword={showPassword}
            onPasswordChange={onPasswordChange}
            onToggleShowPassword={onToggleShowPassword}
            onRegenerate={onRegenerate}
          />
        </label>
        {error ? <p className={styles.errorText}>{error}</p> : null}
      </div>
      <div className={styles.footer}>
        <Button type="button" size="sm" variant="ghost" onClick={onBack}>
          {uiText('browser.autofill.back')}
        </Button>
        <Button type="submit" size="sm" variant="primary" disabled={busy || !password}>
          <Icon name="Sparkles" className={styles.iconSmall} />
          {busy ? uiText('browser.autofill.saving') : uiText('browser.autofill.saveAndFill')}
        </Button>
      </div>
    </form>
  );
}

function useAutofillDropdownSession(api: AutofillApi | undefined, projectId: string, anchorUrl: string, searchQuery: string, mode: 'select' | 'create') {
  const [statusLoading, setStatusLoading] = useState(true);
  const [visible, setVisible] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [providerLabel, setProviderLabel] = useState('1Password');
  const [defaultVault, setDefaultVault] = useState('');
  const [candidates, setCandidates] = useState<WebLoginCandidate[]>([]);
  const [vaults, setVaults] = useState<VaultSummary[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (!api) {
      setStatusLoading(false);
      setVisible(false);
      return;
    }
    let cancelled = false;
    setStatusLoading(true);
    void api
      .getStatus(projectId)
      .then(async (status) => {
        if (cancelled) return;
        if (!status.enabled || !status.configured) {
          setVisible(false);
          return;
        }
        setVisible(true);
        setProviderLabel(status.providerLabel ?? '1Password');
        setDefaultVault(status.defaultVault ?? '');
        setUnlocked(status.unlocked);
        if (!status.unlocked) return;
        const [listed, vaultList] = await Promise.all([api.listForUrl({ projectId, url: anchorUrl }), api.listVaults().catch(() => [] as VaultSummary[])]);
        if (cancelled) return;
        setCandidates(listed.candidates);
        setVaults(vaultList);
      })
      .catch(() => {
        if (!cancelled) setVisible(false);
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [anchorUrl, api, projectId]);

  useEffect(() => {
    if (!visible || !unlocked || mode !== 'select' || !api) return;
    let cancelled = false;
    void api
      .listForUrl({ projectId, url: anchorUrl, query: searchQuery || undefined })
      .then((result) => {
        if (cancelled) return;
        setCandidates(result.candidates);
        setSelectedIndex(0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [anchorUrl, api, mode, projectId, searchQuery, unlocked, visible]);

  return {
    statusLoading,
    visible,
    unlocked,
    setUnlocked,
    providerLabel,
    defaultVault,
    candidates,
    setCandidates,
    vaults,
    setVaults,
    selectedIndex,
    setSelectedIndex,
  };
}

function useAutofillDropdownActions(
  api: AutofillApi | undefined,
  projectId: string,
  anchor: WorkBrowserAutofillAnchor,
  session: ReturnType<typeof useAutofillDropdownSession>,
  createVaultId: string,
  onSetCreateVaultId: (vaultId: string) => void,
  onSetMode: (mode: 'select' | 'create') => void,
  onDismiss: () => void,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otpCopiedId, setOtpCopiedId] = useState<string | null>(null);

  const runAction = async (fallback: string, action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = (openCreateAfter = false) =>
    void runAction('Unlock failed', async () => {
      if (!api) return;
      const result = await api.unlock({ projectId, url: anchor.url });
      session.setUnlocked(result.unlocked);
      session.setCandidates(result.candidates);
      session.setVaults(result.vaults);
      const fallbackVault = session.defaultVault || result.vaults[0]?.id || '';
      if (!createVaultId && fallbackVault) onSetCreateVaultId(fallbackVault);
      if (openCreateAfter) onSetMode('create');
    });

  const handleLock = () =>
    void (async () => {
      if (!api) return;
      await api.lock();
      session.setUnlocked(false);
      session.setCandidates([]);
      onSetMode('select');
    })();

  const handleSelectCandidate = (candidate: WebLoginCandidate) =>
    void runAction('Autofill failed', async () => {
      if (!api) return;
      const result = await api.fill({
        projectId,
        tabId: anchor.tabId,
        expectedOrigin: anchor.origin,
        fieldToken: anchor.fieldToken,
        itemId: candidate.id,
        vaultId: candidate.vaultId || undefined,
      });
      if (result.hasTotp) setOtpCopiedId(candidate.id);
      else onDismiss();
    });

  const handleCopyOtp = (candidate: WebLoginCandidate) =>
    void runAction('OTP copy failed', async () => {
      if (!api) return;
      const result = await api.copyTotp({ itemId: candidate.id, vaultId: candidate.vaultId || undefined });
      if (!result.ok) return;
      setOtpCopiedId(candidate.id);
      setTimeout(onDismiss, 600);
    });

  const handleCreate = (title: string, username: string, password: string) =>
    void runAction('Failed to save login', async () => {
      if (!api || !password) return;
      await api.createAndFill({
        projectId,
        tabId: anchor.tabId,
        expectedOrigin: anchor.origin,
        fieldToken: anchor.fieldToken,
        title: title.trim() || defaultTitleForAnchor(anchor),
        url: anchor.url,
        username: username.trim(),
        password,
        vaultId: createVaultId || session.defaultVault || undefined,
      });
      onDismiss();
    });

  return { busy, error, setError, otpCopiedId, handleUnlock, handleLock, handleSelectCandidate, handleCopyOtp, handleCreate };
}

function handleSelectKeyDown(
  event: KeyboardEvent<HTMLDivElement>,
  candidates: WebLoginCandidate[],
  selectedIndex: number,
  onSelectIndex: (index: number) => void,
  onSelectCandidate: (candidate: WebLoginCandidate) => void,
): void {
  const nextIdx = nextCandidateIndex(event.key, selectedIndex, candidates.length);
  if (nextIdx !== null) {
    event.preventDefault();
    onSelectIndex(nextIdx);
    return;
  }
  const active = candidates[selectedIndex];
  if (event.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON' && active) {
    event.preventDefault();
    onSelectCandidate(active);
  }
}

function useAutofillCreateDraft(api: AutofillApi | undefined, anchor: WorkBrowserAutofillAnchor) {
  const [mode, setMode] = useState<'select' | 'create'>(anchor.fieldKind === 'new-password' ? 'create' : 'select');
  const [createTitle, setCreateTitle] = useState(() => defaultTitleForAnchor(anchor));
  const [createUsername, setCreateUsername] = useState(anchor.currentUsername);
  const [createPassword, setCreatePassword] = useState('');
  const [createVaultId, setCreateVaultId] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const regeneratePassword = useCallback(async () => {
    if (!api) return;
    const result = await api.generatePassword({ length: 24, uppercase: true, lowercase: true, digits: true, symbols: true }).catch(() => null);
    if (result) setCreatePassword(result.password);
  }, [api]);

  const resetForAnchor = useCallback((nextAnchor: WorkBrowserAutofillAnchor) => {
    setCreateTitle(defaultTitleForAnchor(nextAnchor));
    setCreateUsername(nextAnchor.currentUsername);
    setMode(nextAnchor.fieldKind === 'new-password' ? 'create' : 'select');
  }, []);

  const toggleShowPassword = useCallback(() => {
    setShowPassword((current) => !current);
  }, []);

  return {
    mode,
    setMode,
    createTitle,
    setCreateTitle,
    createUsername,
    setCreateUsername,
    createPassword,
    setCreatePassword,
    createVaultId,
    setCreateVaultId,
    showPassword,
    toggleShowPassword,
    regeneratePassword,
    resetForAnchor,
  };
}

function AutofillDropdownBody({
  isNewPassword,
  searchQuery,
  onSearchChange,
  draft,
  session,
  actions,
}: {
  isNewPassword: boolean;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  draft: ReturnType<typeof useAutofillCreateDraft>;
  session: ReturnType<typeof useAutofillDropdownSession>;
  actions: ReturnType<typeof useAutofillDropdownActions>;
}) {
  if (!session.unlocked) {
    return (
      <AutofillLockedView
        providerLabel={session.providerLabel}
        isNewPassword={isNewPassword}
        busy={actions.busy}
        error={actions.error}
        onUnlock={() => actions.handleUnlock(isNewPassword)}
      />
    );
  }
  if (draft.mode === 'select') {
    return (
      <AutofillSelectView
        candidates={session.candidates}
        searchQuery={searchQuery}
        selectedIndex={session.selectedIndex}
        otpCopiedId={actions.otpCopiedId}
        busy={actions.busy}
        error={actions.error}
        isNewPassword={isNewPassword}
        onSearchChange={onSearchChange}
        onHoverIndex={session.setSelectedIndex}
        onSelect={actions.handleSelectCandidate}
        onCopyOtp={actions.handleCopyOtp}
        onCreateNew={() => draft.setMode('create')}
      />
    );
  }
  return (
    <AutofillCreateView
      title={draft.createTitle}
      username={draft.createUsername}
      password={draft.createPassword}
      vaultId={draft.createVaultId}
      vaults={session.vaults}
      showPassword={draft.showPassword}
      busy={actions.busy}
      error={actions.error}
      onTitleChange={draft.setCreateTitle}
      onUsernameChange={draft.setCreateUsername}
      onPasswordChange={draft.setCreatePassword}
      onVaultChange={draft.setCreateVaultId}
      onToggleShowPassword={draft.toggleShowPassword}
      onRegenerate={() => void draft.regeneratePassword()}
      onBack={() => draft.setMode('select')}
      onSubmit={(event) => {
        event.preventDefault();
        actions.handleCreate(draft.createTitle, draft.createUsername, draft.createPassword);
      }}
    />
  );
}

export function WorkBrowserAutofillDropdown({ projectId, anchor, onDismiss }: { projectId: string; anchor: WorkBrowserAutofillAnchor; onDismiss: () => void }) {
  const api = window.electronAPI?.workBrowserAutofill;
  const [searchQuery, setSearchQuery] = useState('');
  const draft = useAutofillCreateDraft(api, anchor);
  const session = useAutofillDropdownSession(api, projectId, anchor.url, searchQuery, draft.mode);
  const actions = useAutofillDropdownActions(api, projectId, anchor, session, draft.createVaultId, draft.setCreateVaultId, draft.setMode, onDismiss);

  useEffect(() => {
    draft.resetForAnchor(anchor);
    setSearchQuery('');
    session.setSelectedIndex(0);
    actions.setError(null);
  }, [anchor, actions.setError, draft.resetForAnchor, session.setSelectedIndex]);

  useEffect(() => {
    if (!draft.createVaultId && session.defaultVault) draft.setCreateVaultId(session.defaultVault);
  }, [draft.createVaultId, draft.setCreateVaultId, session.defaultVault]);

  useEffect(() => {
    if (session.visible && draft.mode === 'create' && !draft.createPassword) void draft.regeneratePassword();
  }, [draft.createPassword, draft.mode, draft.regeneratePassword, session.visible]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onDismiss();
      return;
    }
    if (draft.mode === 'select' && session.unlocked && session.candidates.length > 0) {
      handleSelectKeyDown(event, session.candidates, session.selectedIndex, session.setSelectedIndex, actions.handleSelectCandidate);
    }
  };

  const positionStyle = useMemo(() => computePositionStyle(anchor.rect, draft.mode), [anchor.rect, draft.mode]);
  if (session.statusLoading || !session.visible || !api) return null;

  const isNewPassword = anchor.fieldKind === 'new-password';
  const headerTitle = draft.mode === 'create' ? uiText('browser.autofill.createTitle') : session.providerLabel;

  return (
    <div
      role="dialog"
      aria-label={session.providerLabel}
      data-testid="work-browser-autofill-dropdown"
      className={styles.dropdown}
      style={positionStyle}
      onKeyDown={handleKeyDown}
    >
      <AutofillHeader title={headerTitle} unlocked={session.unlocked} onLock={actions.handleLock} onClose={onDismiss} />
      <AutofillDropdownBody
        isNewPassword={isNewPassword}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        draft={draft}
        session={session}
        actions={actions}
      />
    </div>
  );
}
