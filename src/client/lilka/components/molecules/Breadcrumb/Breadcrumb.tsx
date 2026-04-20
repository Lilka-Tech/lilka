import { Fragment } from 'react';

export interface BreadcrumbProps {
  items: string[];
}

// TODO(FE-A): replace inline SVG with `<Icon name="ChevR" size="sm" />` once
// the atoms barrel from `@/client/lilka/components/atoms` lands.
function ChevRight() {
  return (
    <svg className="lk-i lk-i-sm" viewBox="0 0 24 24" style={{ color: 'var(--lk-fg-4)' }} aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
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
      }}
    >
      {items.map((it, i) => {
        const last = i === items.length - 1;
        // Path-style key keeps duplicate labels stable across reorders.
        const key = items.slice(0, i + 1).join('/');
        return (
          <Fragment key={key}>
            {i > 0 && <ChevRight />}
            <span
              style={{
                fontWeight: last ? 600 : 400,
                color: last ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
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
