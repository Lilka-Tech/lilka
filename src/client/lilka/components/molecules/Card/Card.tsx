import { type ReactNode, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Reveal } from '@/client/lilka/components/motion';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './Card.module.css';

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
 *
 * The shell is wrapped in a `Reveal` so it fades/rises in when motion is
 * allowed and renders statically under `prefers-reduced-motion`. The public API
 * (slots/props) and single-div structure are unchanged.
 */
export function Card({ title, subtitle, right, pad = true, children }: CardProps) {
  return (
    <Reveal as="div" className={styles.shell}>
      {title && (
        <div className={styles.header}>
          <div className={styles.headerText}>
            <Text as="div" size={13} weight={600} className={styles.titleText}>
              {title}
            </Text>
            {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
          </div>
          {right && <div className={styles.rightSlot}>{right}</div>}
        </div>
      )}
      {children != null && children !== false ? <div className={pad ? styles.body : styles.bodyUnpadded}>{children}</div> : null}
    </Reveal>
  );
}

export interface CollapsibleCardProps extends CardProps {
  /** When false, the card body stays hidden until the user expands it. */
  defaultExpanded?: boolean;
}

/**
 * CollapsibleCard — Card with a minimal chevron control to expand or collapse the section.
 */
export function CollapsibleCard({ defaultExpanded = true, right, children, pad = true, title, subtitle }: CollapsibleCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const titleText = typeof title === 'string' ? title : uiText('components.this.section.330ad1');

  const toggleExpanded = () => setExpanded((current) => !current);

  return (
    <Reveal as="div" className={styles.shell}>
      <div className={`${styles.header}${expanded ? '' : ` ${styles.headerCollapsed}`}`}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={uiText('components.section.1cd6e4', {
            value0: expanded ? uiText('components.collapse.a5691e') : uiText('components.expand.a06da2'),
            value1: titleText,
          })}
          onClick={toggleExpanded}
          className={styles.chevronButton}
        >
          <Icon
            name="ChevR"
            size="sm"
            className={styles.chevronIcon}
            style={{
              transform: expanded ? 'rotate(90deg)' : undefined,
            }}
          />
        </button>
        <button type="button" onClick={toggleExpanded} className={styles.titleButton}>
          {title ? (
            <Text as="div" size={13} weight={600} className={styles.titleText}>
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <div className={styles.subtitle} style={{ marginTop: title ? 2 : 0 }}>
              {subtitle}
            </div>
          ) : null}
        </button>
        {right ? <div className={styles.rightSlotAuto}>{right}</div> : null}
      </div>
      {expanded && children != null && children !== false ? <div className={pad ? styles.body : styles.bodyUnpadded}>{children}</div> : null}
    </Reveal>
  );
}
