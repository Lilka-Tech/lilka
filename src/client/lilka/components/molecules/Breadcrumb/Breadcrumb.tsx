import { Fragment } from 'react';
import { Icon } from '@/client/lilka/components/atoms';

export interface BreadcrumbProps {
  items: string[];
}

/**
 * Breadcrumb — `>`-separated navigation crumbs; last item bold.
 * Mirrors mock `Breadcrumb` (shell.jsx:135-146).
 */
export function Breadcrumb({ items }: BreadcrumbProps) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 13,
        color: 'var(--lk-fg-2)',
        minWidth: 0,
        overflow: 'hidden',
      }}
    >
      {items.map((it, i) => {
        const last = i === items.length - 1;
        // Path-style key keeps duplicate labels stable across reorders.
        const key = items.slice(0, i + 1).join('/');
        return (
          <Fragment key={key}>
            {i > 0 && <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-4)' }} aria-hidden="true" />}
            <span
              style={{
                fontWeight: last ? 600 : 400,
                color: last ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {it}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
