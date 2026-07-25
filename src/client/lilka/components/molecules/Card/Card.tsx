import { type ReactNode, useState } from 'react';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  pad?: boolean;
  children: ReactNode;
}

/**
 * Card — bordered panel with optional title/subtitle/right header slot.
 * Mirrors mock `Card` (agent-config.jsx:80-95).
 */
export function Card({ title, subtitle, right, pad = true, children }: CardProps) {
  return (
    <div
      style={{
        background: 'var(--lk-panel)',
        border: '1px solid var(--lk-border)',
        borderRadius: 'var(--lk-r-lg)',
        boxShadow: 'var(--lk-sh-1)',
        minWidth: 0,
        overflow: 'visible',
      }}
    >
      {title && (
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--lk-divider)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            minWidth: 0,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere', textWrap: 'pretty' }}>{title}</div>
            {subtitle && (
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2, lineHeight: 1.45, overflowWrap: 'anywhere', textWrap: 'pretty' }}>
                {subtitle}
              </div>
            )}
          </div>
          {right && <div style={{ flexShrink: 0, minWidth: 0 }}>{right}</div>}
        </div>
      )}
      {children != null && children !== false ? <div style={{ padding: pad ? 16 : 0, minWidth: 0 }}>{children}</div> : null}
    </div>
  );
}

export interface CollapsibleCardProps extends CardProps {
  /** When false, the card body stays hidden until the user expands it. */
  defaultExpanded?: boolean;
}

/**
 * CollapsibleCard — Card with a header toggle to show or hide section content.
 */
export function CollapsibleCard({ defaultExpanded = true, right, children, pad, ...cardProps }: CollapsibleCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const titleText = typeof cardProps.title === 'string' ? cardProps.title : 'esta seção';

  const headerRight: ReactNode = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {right}
      <Toggle
        on={expanded}
        onChange={setExpanded}
        label={expanded ? 'Ocultar' : 'Mostrar'}
        ariaLabel={`${expanded ? 'Ocultar' : 'Mostrar'} seção ${titleText}`}
      />
    </div>
  );

  return (
    <Card {...cardProps} right={headerRight} pad={expanded ? pad : false}>
      {expanded ? children : null}
    </Card>
  );
}
