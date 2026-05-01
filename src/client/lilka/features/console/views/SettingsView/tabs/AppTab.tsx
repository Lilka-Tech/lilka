import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { useWorkspacePreferences } from '@/client/lilka/contexts/WorkspacePreferencesContext';

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

const mutedStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 10,
};

export function AppTab() {
  const { preferences, updatePreferences } = useWorkspacePreferences();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>App</div>
        <div style={mutedStyle}>Layout local do workspace.</div>
      </div>

      <section style={cardStyle} aria-labelledby="appearance-layout-title">
        <SectionTitle id="appearance-layout-title" icon="Box" title="Layout" description="Preferências locais de organização do workspace." />
        <div style={gridStyle}>
          <PreferenceSelect
            id="appearance-code-activity-placement"
            label="Activity bar do Code"
            value={preferences.codeActivityPlacement}
            options={['left', 'top', 'bottom']}
            onChange={(value) => updatePreferences({ codeActivityPlacement: value as typeof preferences.codeActivityPlacement })}
          />
          <PreferenceSelect
            id="appearance-code-chat-placement"
            label="Chat do Code"
            value={preferences.codeChatPlacement}
            options={['right', 'left', 'bottom']}
            onChange={(value) => updatePreferences({ codeChatPlacement: value as typeof preferences.codeChatPlacement })}
          />
          <PreferenceSelect
            id="appearance-code-panel-placement"
            label="Terminal do Code"
            value={preferences.codePanelPlacement}
            options={['bottom', 'right']}
            onChange={(value) => updatePreferences({ codePanelPlacement: value as typeof preferences.codePanelPlacement })}
          />
        </div>
      </section>
    </div>
  );
}

function SectionTitle({ id, icon, title, description }: { id: string; icon: 'Box'; title: string; description: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, minWidth: 0 }}>
      <Icon name={icon} size="sm" />
      <div style={{ minWidth: 0 }}>
        <h2 id={id} style={{ margin: 0, fontSize: 12.5, fontWeight: 650 }}>
          {title}
        </h2>
        <div style={mutedStyle}>{description}</div>
      </div>
    </div>
  );
}

function PreferenceSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, width: '100%' }}>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}
