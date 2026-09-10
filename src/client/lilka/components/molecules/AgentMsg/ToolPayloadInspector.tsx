import { useEffect, useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { formatProtectedToolPayload } from '@/shared/helpers/presentation-redaction.helper';

const PREVIEW_SIZE = 4000;
export function ToolPayloadInspector({ label, value }: { label: string; value: string }) {
  const text = useMemo(() => formatProtectedToolPayload(value), [value]);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(0);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query);
      setSelected(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);
  const matches = useMemo(() => {
    if (!search) return [];
    const needle = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const expression = new RegExp(needle, 'giu');
    const offsets: number[] = [];
    for (const match of text.matchAll(expression)) {
      offsets.push(match.index);
      if (offsets.length > 1000) break;
    }
    return offsets;
  }, [text, search]);
  const index = Math.min(selected, Math.max(0, matches.length - 1));
  const start = matches.length ? Math.max(0, matches[index] - 400) : 0;
  const preview = text.slice(start, start + PREVIEW_SIZE);
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = uiText('components.tool.txt.5c0b7e', { value0: label.normalize('NFD').replace(/[^\w-]/g, '') });
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section
      aria-label={uiText('components.tool.fcfe70', { value0: label })}
      style={{ border: '1px solid var(--lk-border-strong)', borderRadius: 6, overflow: 'hidden', background: 'var(--lk-panel)', minWidth: 0 }}
    >
      <div style={{ padding: 8, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontFamily: 'var(--lk-ff)' }}>
        <strong>
          {label} {uiText('components.of.the.tool.db6ccb')}
        </strong>
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setFeedback(uiText('components.copied.with.credentials.protected.eecdaa'));
            } catch {
              setFeedback(uiText('components.could.not.copy.download.the.available.content.instead.384577'));
            }
          }}
        >
          {uiText('components.copy.885410')} {label.toLowerCase()}
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={download}>
          {uiText('components.download.aaf7c7')} {label.toLowerCase()} {uiText('components.available.63117b')}
        </button>
        <input
          type="search"
          aria-label={uiText('components.search.tool.744b75', { value0: label.toLowerCase() })}
          placeholder={uiText('components.search.available.content.3d4242')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{ minWidth: 0, width: '100%' }}
        />
        {search && (
          <>
            <span role="status">
              {matches.length
                ? uiText('components.match.of.7d6cf1', { value0: index + 1, value1: matches.length > 1000 ? '1000+' : matches.length })
                : uiText('components.no.matches.de5753')}
            </span>
            <button type="button" className="lk-btn lk-ghost lk-sm" disabled={index === 0} onClick={() => setSelected(index - 1)}>
              {uiText('components.previous.d97f10')}
            </button>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm"
              disabled={index >= Math.min(matches.length, 1000) - 1}
              onClick={() => setSelected(index + 1)}
            >
              {uiText('components.next.e5f52d')}
            </button>
          </>
        )}
      </div>
      {text.length > PREVIEW_SIZE && (
        <p style={{ margin: '0 8px 8px', fontFamily: 'var(--lk-ff)' }}>
          {uiText('components.limited.preview.characters.bee01b')} {start + 1}–{Math.min(start + PREVIEW_SIZE, text.length)} {uiText('components.of.600ccd')}{' '}
          {text.length}
          {uiText('components.search.copy.and.download.use.all.available.content.644a72')}
        </p>
      )}
      {text.includes('[REDACTED]') && (
        <p style={{ margin: 8, fontFamily: 'var(--lk-ff)' }}>{uiText('components.detected.credentials.have.been.hidden.including.in.copies.and.dd1c05')}</p>
      )}
      <pre
        dir="auto"
        style={{
          margin: 0,
          padding: 10,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          wordBreak: 'break-word',
          maxHeight: 240,
          overflowY: 'auto',
          color: 'var(--lk-fg-2)',
        }}
      >
        {preview || uiText('components.no.data.fdd3dc')}
      </pre>
      {feedback && (
        <p role="status" style={{ margin: 8 }}>
          {feedback}
        </p>
      )}
    </section>
  );
}
