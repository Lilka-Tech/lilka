import { type ChangeEvent, type CSSProperties, type KeyboardEvent, type TextareaHTMLAttributes, useCallback, useId, useMemo, useRef, useState } from 'react';
import { useProjectSecretNames } from '@/client/lilka/hooks/useProjectSecretNames';
import { t as uiText } from '@/client/lilka/i18n';
import { applySecretReferenceCompletion, detectSecretReferenceCompletion, filterSecretNameSuggestions } from '@/client/lilka/lib/secret-reference-completion';

type SecretReferenceTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  projectId?: string | null;
  /** Extra names (e.g. tool-declared secrets) merged with project vault names. */
  extraSecretNames?: string[];
  onChange: (value: string) => void;
};

const listStyle: CSSProperties = {
  position: 'absolute',
  zIndex: 'var(--lk-z-dropdown)',
  margin: 0,
  padding: 4,
  listStyle: 'none',
  maxHeight: 180,
  overflowY: 'auto',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel-solid)',
  boxShadow: '0 8px 24px color-mix(in oklab, var(--lk-fg) 12%, transparent)',
  minWidth: 200,
  fontFamily: 'var(--lk-ff-mono, monospace)',
  fontSize: 12,
};

const itemStyle: CSSProperties = {
  padding: '6px 8px',
  borderRadius: 6,
  cursor: 'pointer',
  color: 'var(--lk-fg)',
};

const itemActiveStyle: CSSProperties = {
  ...itemStyle,
  background: 'color-mix(in oklab, var(--lk-accent) 18%, var(--lk-bg-2))',
};

export function SecretReferenceTextarea({
  projectId,
  extraSecretNames = [],
  value,
  onChange,
  onKeyDown,
  onBlur,
  style,
  ...rest
}: SecretReferenceTextareaProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [trigger, setTrigger] = useState<ReturnType<typeof detectSecretReferenceCompletion>>(null);

  const projectNames = useProjectSecretNames(projectId);
  const allNames = useMemo(() => [...new Set([...projectNames, ...extraSecretNames])], [extraSecretNames, projectNames]);
  const suggestions = useMemo(() => (trigger ? filterSecretNameSuggestions(allNames, trigger.query) : []), [allNames, trigger]);

  const refreshCompletion = useCallback(
    (nextValue: string, cursor: number) => {
      const detected = detectSecretReferenceCompletion(nextValue.slice(0, cursor));
      setTrigger(detected);
      const nextSuggestions = detected ? filterSecretNameSuggestions(allNames, detected.query) : [];
      setOpen(Boolean(detected && nextSuggestions.length > 0));
      setActiveIndex(0);
    },
    [allNames],
  );

  const pick = useCallback(
    (name: string) => {
      const textarea = textareaRef.current;
      if (!textarea || !trigger) return;
      const cursor = textarea.selectionStart ?? 0;
      const applied = applySecretReferenceCompletion(String(value ?? ''), cursor, trigger, name);
      onChange(applied.value);
      setOpen(false);
      setTrigger(null);
      requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(applied.cursor, applied.cursor);
      });
    },
    [onChange, trigger, value],
  );

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const next = event.target.value;
    onChange(next);
    refreshCompletion(next, event.target.selectionStart ?? next.length);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open && suggestions.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % suggestions.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        pick(suggestions[activeIndex] ?? suggestions[0]!);
        return;
      }
      if (event.key === 'Escape') {
        setOpen(false);
        return;
      }
    }
    onKeyDown?.(event);
  };

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <textarea
        {...rest}
        ref={textareaRef}
        value={value}
        style={style}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={(event) => {
          setTimeout(() => setOpen(false), 120);
          onBlur?.(event);
        }}
        onClick={(event) => refreshCompletion(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)}
        role="combobox"
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {open && suggestions.length > 0 ? (
        <div id={listId} role="listbox" aria-label={uiText('components.secret.bindings.72cb2d')} style={{ ...listStyle, top: '100%', left: 0, marginTop: 4 }}>
          {suggestions.map((name, index) => (
            <div
              key={name}
              role="option"
              tabIndex={-1}
              aria-selected={index === activeIndex}
              style={index === activeIndex ? itemActiveStyle : itemStyle}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(name);
              }}
            >
              {name}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
