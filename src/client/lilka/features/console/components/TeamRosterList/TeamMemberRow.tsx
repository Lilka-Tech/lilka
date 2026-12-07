import type { CSSProperties } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { pickAgentAvatar, pickAgentColor } from '../../utils/agency-ui.helpers';

export interface TeamMemberRowProps {
  id: string;
  name: string;
  description?: string | null;
  agentId?: string | null;
  subAgencyId?: string | null;
  kind: 'agent' | 'subagency' | 'parallel';
  allowedNextStepNames?: string[];
  active?: boolean;
  onClick: () => void;
}

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 12px',
  borderRadius: 8,
  cursor: 'pointer',
  width: '100%',
  minWidth: 0,
  minHeight: 48,
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  transition: 'background 0.12s, border-color 0.12s, box-shadow 0.12s',
  border: '1px solid transparent',
};

const avatarStyle: CSSProperties = {
  flexShrink: 0,
  width: 32,
  height: 32,
  borderRadius: 8,
  display: 'grid',
  placeItems: 'center',
  fontSize: 16,
  fontWeight: 600,
  lineHeight: 1,
  color: 'var(--lk-on-accent)',
  border: '1px solid color-mix(in oklab, var(--lk-fg) 5%, transparent)',
};

const contentStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 1,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const nameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.4,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const stepIdStyle: CSSProperties = {
  fontSize: 10,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg-4)',
  background: 'var(--lk-bg-3)',
  padding: '1px 5px',
  borderRadius: 4,
  fontWeight: 500,
};

const subtitleStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.4,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const routesStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-accent)',
  fontWeight: 500,
  marginTop: 2,
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export function TeamMemberRow({ id, name, description, agentId, subAgencyId, kind, allowedNextStepNames, active = false, onClick }: TeamMemberRowProps) {
  const avatarText = pickAgentAvatar(name);
  const color = pickAgentColor(agentId ?? subAgencyId ?? id);

  const getIcon = (): IconName | null => {
    if (kind === 'subagency') return 'Layers';
    if (kind === 'parallel') return 'Branch';
    return null;
  };

  const icon = getIcon();

  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        ...rowStyle,
        background: active ? 'var(--lk-accent-soft)' : 'transparent', // Lilac Wash
        borderColor: active ? 'var(--lk-accent)' : 'transparent', // Workbench Lilac
        boxShadow: !active ? 'none' : 'none', // Placeholder for hover if needed
      }}
      className="group"
    >
      <div
        style={{
          ...avatarStyle,
          background: color,
        }}
      >
        {icon ? <Icon name={icon} size="sm" /> : avatarText}
      </div>
      <div style={contentStyle}>
        <div style={headerStyle}>
          <span style={{ ...nameStyle, color: active ? 'var(--lk-accent)' : 'var(--lk-fg)' }}>{name}</span>
          <span style={stepIdStyle}>{id}</span>
        </div>
        {description && <div style={subtitleStyle}>{description}</div>}
        {allowedNextStepNames && allowedNextStepNames.length > 0 ? (
          <div style={routesStyle}>
            <Icon name="Arrow" size="sm" style={{ flexShrink: 0 }} />
            {allowedNextStepNames.join(', ')}
          </div>
        ) : (
          <div style={{ ...routesStyle, color: 'var(--lk-fg-4)' }}>
            <Icon name="Arrow" size="sm" style={{ flexShrink: 0 }} />

            {uiText('console.next.in.sequence.6e07fa')}
          </div>
        )}
      </div>
    </button>
  );
}
