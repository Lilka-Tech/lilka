import type { CSSProperties } from 'react';
import { useCallback, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Dot } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Kbd } from '@/client/lilka/components/atoms/Kbd';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';
import {
  CONSOLE_NAV_ITEMS,
  type ConsoleNavId,
  initialsFromName,
  OPEN_COMMAND_PALETTE_EVENT,
  OPEN_NEW_AGENCY_EVENT,
  OPEN_SETTINGS_EVENT,
  readStoredConsoleNav,
  readStoredSelectedAgencyId,
  writeStoredConsoleNav,
  writeStoredSelectedAgencyId,
} from './ConsoleSidebar.helpers';

export interface ConsoleSidebarProps {
  /** Controlled nav value. When omitted the sidebar is self-managing. */
  value?: ConsoleNavId;
  /** Called whenever the user picks a nav item — receives the next id. */
  onChange?: (next: ConsoleNavId) => void;
  /** Controlled selected-agency id (for the "Suas agências" list). */
  selectedAgencyId?: string | null;
  /** Called with the agency id when the user clicks an agency row. */
  onSelectAgency?: (agencyId: string) => void;
}

const MAX_AGENCIES_VISIBLE = 10;

const sidebarStyle: CSSProperties = {
  width: 224,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '12px 12px 10px',
};

const logoSquareStyle: CSSProperties = {
  width: 26,
  height: 26,
  borderRadius: 8,
  background: 'var(--lk-accent)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#fff',
  flexShrink: 0,
};

const sectionPaddingStyle: CSSProperties = {
  padding: '0 10px 8px',
};

const searchButtonStyle: CSSProperties = {
  width: '100%',
  justifyContent: 'flex-start',
  height: 30,
  background: 'var(--lk-panel)',
};

const navListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '4px 8px',
};

const navItemBaseStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  height: 30,
  padding: '0 8px',
  border: 'none',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left',
};

const navItemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '14px 12px 6px',
};

const sectionLabelStyle: CSSProperties = {
  fontSize: 10.5,
  fontWeight: 600,
  letterSpacing: 0.6,
  textTransform: 'uppercase',
  color: 'var(--lk-fg-4)',
};

const agencyListStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '0 8px 8px',
  display: 'flex',
  flexDirection: 'column',
  gap: 1,
};

const agencyItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  height: 28,
  padding: '0 8px',
  borderRadius: 6,
  background: 'transparent',
  border: 'none',
  width: '100%',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  color: 'var(--lk-fg-2)',
  textAlign: 'left',
};

const agencyNameStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};

const avatarStyle: CSSProperties = {
  width: 24,
  height: 24,
  borderRadius: 999,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 10.5,
  fontWeight: 700,
  flexShrink: 0,
};

const dispatchCustomEvent = (name: string): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name));
};

function capitalize(s: string): string {
  return s.length === 0 ? s : s[0].toUpperCase() + s.slice(1);
}

export function ConsoleSidebar({ value, onChange, selectedAgencyId, onSelectAgency }: ConsoleSidebarProps = {}) {
  const [internalNav, setInternalNav] = useState<ConsoleNavId>(readStoredConsoleNav);
  const activeNav = value ?? internalNav;

  const [internalAgencyId, setInternalAgencyId] = useState<string | null>(readStoredSelectedAgencyId);
  const activeAgencyId = selectedAgencyId !== undefined ? selectedAgencyId : internalAgencyId;

  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const { data: profile } = trpc.userProfileRouter.queryProfile.useQuery();
  const { data: planQuota } = trpc.userProfileRouter.queryPlanQuota.useQuery(undefined, { refetchInterval: 60_000 });

  const handleSelectNav = useCallback(
    (id: ConsoleNavId) => {
      if (value === undefined) setInternalNav(id);
      writeStoredConsoleNav(id);
      onChange?.(id);
    },
    [onChange, value],
  );

  const handleSelectAgency = useCallback(
    (id: string) => {
      if (selectedAgencyId === undefined) setInternalAgencyId(id);
      writeStoredSelectedAgencyId(id);
      onSelectAgency?.(id);
      // If the user is on a non-agencies view, pivot to agencies so the click
      // actually takes them to the agency editor.
      if (activeNav !== 'agencies') {
        if (value === undefined) setInternalNav('agencies');
        writeStoredConsoleNav('agencies');
        onChange?.('agencies');
      }
    },
    [activeNav, onChange, onSelectAgency, selectedAgencyId, value],
  );

  const handleOpenCommandPalette = useCallback(() => {
    dispatchCustomEvent(OPEN_COMMAND_PALETTE_EVENT);
  }, []);

  const handleOpenSettings = useCallback(() => {
    dispatchCustomEvent(OPEN_SETTINGS_EVENT);
  }, []);

  const visibleAgencies = (agencies ?? []).slice(0, MAX_AGENCIES_VISIBLE);
  const profileName = profile?.name ?? null;
  const initials = initialsFromName(profileName);
  const displayName = profileName ?? 'Você';

  return (
    <aside style={sidebarStyle} aria-label="Navegação do Console">
      <div style={headerStyle}>
        <span style={logoSquareStyle}>
          <Icon name="Logo" size="sm" />
        </span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>lilka</span>
        <Chip tone="accent">beta</Chip>
      </div>

      <div style={sectionPaddingStyle}>
        <button type="button" className={cn('lk-btn', 'lk-ghost')} style={searchButtonStyle} onClick={handleOpenCommandPalette}>
          <Icon name="Search" size="sm" />
          <span className="lk-muted" style={{ flex: 1, textAlign: 'left' }}>
            Buscar...
          </span>
          <Kbd>{'\u2318K'}</Kbd>
        </button>
      </div>

      <nav style={navListStyle} aria-label="Seções principais">
        {CONSOLE_NAV_ITEMS.map((item) => {
          const isActive = item.id === activeNav;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              aria-current={isActive ? 'page' : undefined}
              style={{
                ...navItemBaseStyle,
                ...(isActive ? navItemActiveStyle : null),
              }}
            >
              <Icon name={item.icon} size="sm" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div style={sectionHeaderStyle}>
        <span style={sectionLabelStyle}>Suas agências</span>
        <button
          type="button"
          className={cn('lk-btn', 'lk-icon', 'lk-sm', 'lk-ghost')}
          aria-label="Nova agência"
          onClick={() => dispatchCustomEvent(OPEN_NEW_AGENCY_EVENT)}
        >
          <Icon name="Plus" size="sm" />
        </button>
      </div>

      <div style={agencyListStyle}>
        {visibleAgencies.length === 0 && (
          <div className="lk-muted" style={{ padding: '6px 8px', fontSize: 12 }}>
            Nenhuma agência ainda.
          </div>
        )}
        {visibleAgencies.map((agency) => {
          const stepCount = agency.steps?.length ?? 0;
          const isActive = agency.id === activeAgencyId;
          return (
            <button
              key={agency.id}
              type="button"
              onClick={() => handleSelectAgency(agency.id)}
              aria-current={isActive ? 'page' : undefined}
              style={{
                ...agencyItemStyle,
                ...(isActive ? { background: 'var(--lk-accent-soft)', color: 'var(--lk-accent)' } : null),
              }}
            >
              <Dot status="ok" />
              <span style={agencyNameStyle} title={agency.name}>
                {agency.name}
              </span>
              <Chip className="lk-mono">{stepCount}</Chip>
            </button>
          );
        })}
      </div>

      <div style={footerStyle}>
        <span style={avatarStyle}>{initials}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {displayName}
          </div>
          <div
            className="lk-muted"
            style={{ fontSize: 11 }}
            title={
              planQuota
                ? `execuções: ${planQuota.usage.executions}/${planQuota.limits.executionsPerMonth}\ntokens: ${planQuota.usage.tokensTotal.toLocaleString()}/${planQuota.limits.tokensPerMonth.toLocaleString()}\ncusto: $${planQuota.usage.costUsdTotal.toFixed(2)}/$${planQuota.limits.costUsdPerMonth}`
                : undefined
            }
          >
            {planQuota
              ? `${capitalize(planQuota.plan)} · ${Math.max(planQuota.percentages.executions, planQuota.percentages.tokens, planQuota.percentages.costUsd)}% do quota`
              : '—'}
          </div>
        </div>
        <button type="button" className={cn('lk-btn', 'lk-icon', 'lk-sm', 'lk-ghost')} aria-label="Abrir configurações" onClick={handleOpenSettings}>
          <Icon name="Settings" size="sm" />
        </button>
      </div>
    </aside>
  );
}
