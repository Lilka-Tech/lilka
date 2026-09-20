import { type RefObject, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { t as uiText } from '@/client/lilka/i18n';

export function ToolErrorControls({
  root,
  count,
  onlyErrors,
  onFilter,
  selector = 'button[data-tool-error="true"]',
}: {
  root: RefObject<HTMLElement | null>;
  count: number;
  onlyErrors: boolean;
  onFilter: (value: boolean) => void;
  selector?: string;
}) {
  const [position, setPosition] = useState(-1);
  const navigate = (direction: number) => {
    const entries = [...(root.current?.querySelectorAll<HTMLElement>(selector) ?? [])].filter(
      (element) => !element.closest('[hidden]') && element.getClientRects().length > 0,
    );
    if (!entries.length) return;
    const next = position < 0 ? (direction > 0 ? 0 : entries.length - 1) : (position + direction + entries.length) % entries.length;
    entries[next].focus({ preventScroll: true });
    entries[next].scrollIntoView({ block: 'nearest' });
    setPosition(next);
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input
          type="checkbox"
          checked={onlyErrors}
          onChange={(event) => {
            onFilter(event.target.checked);
            setPosition(-1);
          }}
        />

        {uiText('components.only.failed.tools.221178')}
      </label>
      <Button type="button" variant="ghost" size="sm" disabled={!count} onClick={() => navigate(-1)}>
        {uiText('components.previous.failure.f0713a')}
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={!count} onClick={() => navigate(1)}>
        {uiText('components.next.failure.b26225')}
      </Button>
      <span>
        {count} {count === 1 ? uiText('components.failure.c3975d') : uiText('components.failures.c658a8')}
      </span>
    </div>
  );
}
