import { type ChangeEvent, type CSSProperties, type KeyboardEvent, type TextareaHTMLAttributes, useCallback, useId, useMemo, useRef, useState } from 'react';
import { Panel } from '@/client/lilka/components/ui/panel';
import { useProjectSecretNames } from '@/client/lilka/hooks/useProjectSecretNames';
import { t as uiText } from '@/client/lilka/i18n';
import { applySecretReferenceCompletion, detectSecretReferenceCompletion, filterSecretNameSuggestions } from '@/client/lilka/lib/secret-reference-completion';
import styles from './SecretReferenceTextarea.module.css';

type SecretReferenceTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  projectId?: string | null;
  /** Extra names (e.g. tool-declared secrets) merged with project vault names. */
  extraSecretNames?: string[];
  onChange: (value: string) => void;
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
    <div ref={rootRef} className={styles.root}>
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
        <Panel
          as="div"
          id={listId}
          role="listbox"
          aria-label={uiText('components.secret.bindings.72cb2d')}
          tone="solid"
          radius={8}
          padding={4}
          className={styles.list}
        >
          {suggestions.map((name, index) => (
            <div
              key={name}
              role="option"
              tabIndex={-1}
              aria-selected={index === activeIndex}
              className={`${styles.item} ${index === activeIndex ? styles.itemActive : ''}`}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(name);
              }}
            >
              {name}
            </div>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}
