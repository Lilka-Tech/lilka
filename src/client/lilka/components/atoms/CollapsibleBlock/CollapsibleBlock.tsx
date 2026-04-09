import { useState } from 'react';
import './CollapsibleBlock.css';

export type CollapsibleVariant = 'thinking' | 'tool' | 'subagent';

interface CollapsibleBlockProps {
  variant: CollapsibleVariant;
  icon: string;
  label: string;
  isActive?: boolean;
  defaultCollapsed?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const CollapsibleBlock: React.FC<CollapsibleBlockProps> = ({
  variant,
  icon,
  label,
  isActive,
  defaultCollapsed = false,
  className,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  return (
    <div
      className={`collapsible-block collapsible-block--${variant} ${isActive ? 'collapsible-block--active' : ''} ${className ?? ''}`}
    >
      <button
        type="button"
        className="collapsible-block__header"
        onClick={() => setCollapsed(!collapsed)}
        aria-expanded={!collapsed}
      >
        <span className="collapsible-block__icon">{icon}</span>
        <span className="collapsible-block__label">{label}</span>
        <span className={`collapsible-block__toggle ${collapsed ? 'collapsible-block__toggle--collapsed' : ''}`}>
          {'\u25BE'}
        </span>
      </button>
      {!collapsed && <div className="collapsible-block__body">{children}</div>}
    </div>
  );
};
