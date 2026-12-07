import { type CSSProperties, type ReactNode, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Reveal } from '@/client/lilka/components/motion';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  pad?: boolean;
  children: ReactNode;
}

const cardShellStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  boxShadow: 'var(--lk-sh-1)',
  minWidth: 0,
  overflow: 'visible',
};

/**
 * Card — bordered panel with optional title/subtitle/right header slot.
 * Mirrors mock `Card` (agent-config.jsx:80-95).
 *
 * The shell is wrapped in a `Reveal` so it fades/rises in when motion is
 * allowed and renders statically under `prefers-reduced-motion`. The public API
 * (slots/props) and single-div structure are unchanged.
 */
export function Card({ title, subtitle, right, pad = true, children }: CardProps) {
  return (
    <Reveal as="div" style={cardShellStyle}>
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
            <Text as="div" size={13} weight={600} style={{ overflowWrap: 'anywhere', textWrap: 'pretty' }}>{title}</Text>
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
    </Reveal>
  );
}

export interface CollapsibleCardProps extends CardProps {
  /** When false, the card body stays hidden until the user expands it. */
  defaultExpanded?: boolean;
}

const chevronButtonStyle: CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: 6,
  border: 0,
  padding: 0,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  flexShrink: 0,
};

const titleButtonStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  border: 0,
  padding: 0,
  background: 'transparent',
  textAlign: 'left',
  cursor: 'pointer',
  color: 'inherit',
};

/**
 * CollapsibleCard — Card with a minimal chevron control to expand or collapse the section.
 */
export function CollapsibleCard({ defaultExpanded = true, right, children, pad = true, title, subtitle }: CollapsibleCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const titleText = typeof title === 'string' ? title : uiText('components.this.section.330ad1');

  const toggleExpanded = () => setExpanded((current) => !current);

  return (
    <Reveal as="div" style={cardShellStyle}>
      <div
        style={{
          padding: '12px 16px',
          borderBottom: expanded ? '1px solid var(--lk-divider)' : 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minWidth: 0,
        }}
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={uiText('components.section.1cd6e4', {
            value0: expanded ? uiText('components.collapse.a5691e') : uiText('components.expand.a06da2'),
            value1: titleText,
          })}
          onClick={toggleExpanded}
          style={chevronButtonStyle}
        >
          <Icon
            name="ChevR"
            size="sm"
            style={{
              transform: expanded ? 'rotate(90deg)' : undefined,
              transition: 'transform .15s ease',
            }}
          />
        </button>
        <button type="button" onClick={toggleExpanded} style={titleButtonStyle}>
          {title ? <Text as="div" size={13} weight={600} style={{ overflowWrap: 'anywhere', textWrap: 'pretty' }}>{title}</Text> : null}
          {subtitle ? (
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: title ? 2 : 0, lineHeight: 1.45, overflowWrap: 'anywhere', textWrap: 'pretty' }}>
              {subtitle}
            </div>
          ) : null}
        </button>
        {right ? <div style={{ flexShrink: 0, minWidth: 0, marginLeft: 'auto' }}>{right}</div> : null}
      </div>
      {expanded && children != null && children !== false ? <div style={{ padding: pad ? 16 : 0, minWidth: 0 }}>{children}</div> : null}
    </Reveal>
  );
}
