import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import styles from './WorkSidePanelFooter.module.css';

export interface WorkSidePanelFooterProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children' | 'role'> {
  children: ReactNode;
  role?: 'toolbar' | 'group';
  ariaLabel?: string;
  wrap?: boolean;
}

/**
 * Canonical bottom bar shared across every work side-panel tab
 * (Conversations, Tasks, Files, Changes/Diff, Terminal, and Browser).
 * Keeps height, padding, border, glass backdrop, and inner control baseline
 * identical as the user switches between tabs.
 */
export function WorkSidePanelFooter({ children, role, ariaLabel, wrap = false, className, 'aria-label': nativeAriaLabel, ...rest }: WorkSidePanelFooterProps) {
  const classes = ['lk-work-panel-footer', styles.footer, wrap ? styles.wrap : '', className ?? ''].filter(Boolean).join(' ');
  const label = ariaLabel ?? nativeAriaLabel;

  if (role === 'toolbar') {
    return (
      <div {...rest} className={classes} role="toolbar" aria-label={label} data-work-panel-footer="true">
        {children}
      </div>
    );
  }

  return (
    <div {...rest} className={classes} data-work-panel-footer="true">
      {children}
    </div>
  );
}
