import { useEffect, useMemo, useState } from 'react';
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
    anchor.download = `${label.normalize('NFD').replace(/[^\w-]/g, '')}-ferramenta.txt`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section
      aria-label={`${label} da ferramenta`}
      style={{ border: '1px solid var(--lk-border-strong)', borderRadius: 6, overflow: 'hidden', background: 'var(--lk-panel)', minWidth: 0 }}
    >
      <div style={{ padding: 8, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontFamily: 'var(--lk-ff)' }}>
        <strong>{label} da ferramenta</strong>
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setFeedback('Copiado com proteção de credenciais.');
            } catch {
              setFeedback('Não foi possível copiar. Use baixar conteúdo disponível.');
            }
          }}
        >
          Copiar {label.toLowerCase()}
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={download}>
          Baixar {label.toLowerCase()} disponível
        </button>
        <input
          type="search"
          aria-label={`Buscar em ${label.toLowerCase()} da ferramenta`}
          placeholder="Buscar no conteúdo disponível"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{ minWidth: 0, width: '100%' }}
        />
        {search && (
          <>
            <span role="status">
              {matches.length ? `${index + 1} de ${matches.length > 1000 ? '1000+' : matches.length} ocorrências` : 'Nenhuma ocorrência'}
            </span>
            <button type="button" className="lk-btn lk-ghost lk-sm" disabled={index === 0} onClick={() => setSelected(index - 1)}>
              Anterior
            </button>
            <button
              type="button"
              className="lk-btn lk-ghost lk-sm"
              disabled={index >= Math.min(matches.length, 1000) - 1}
              onClick={() => setSelected(index + 1)}
            >
              Próxima
            </button>
          </>
        )}
      </div>
      {text.length > PREVIEW_SIZE && (
        <p style={{ margin: '0 8px 8px', fontFamily: 'var(--lk-ff)' }}>
          Prévia limitada: caracteres {start + 1}–{Math.min(start + PREVIEW_SIZE, text.length)} de {text.length}. Busca, cópia e download usam todo o conteúdo
          disponível.
        </p>
      )}
      {text.includes('[REDACTED]') && (
        <p style={{ margin: 8, fontFamily: 'var(--lk-ff)' }}>Credenciais detectadas foram ocultadas, inclusive na cópia e no download.</p>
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
        {preview || 'Sem dados.'}
      </pre>
      {feedback && (
        <p role="status" style={{ margin: 8 }}>
          {feedback}
        </p>
      )}
    </section>
  );
}
