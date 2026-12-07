import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

interface Props {
  kind: 'nota' | 'artefato';
  title: string;
  content: string;
  onUpdate: (changes: { title: string; content: string }) => Promise<unknown>;
  onDelete: () => Promise<unknown>;
}

export function KnowledgeDerivedActions({ kind, title, content, onUpdate, onDelete }: Props) {
  const id = useId();
  const editButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [draftContent, setDraftContent] = useState(content);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  async function apply(operation: () => Promise<unknown>, completed: () => void) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await operation();
      completed();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const fieldStyle = {
    width: '100%',
    minWidth: 0,
    padding: 8,
    borderRadius: 6,
    border: '1px solid var(--lk-border)',
    background: 'var(--lk-bg)',
    color: 'var(--lk-fg)',
    font: 'inherit',
  };
  return (
    <>
      <Button
        ref={editButton}
        type="button"
        size="sm"
        disabled={pending || editing}
        onClick={() => {
          setDraftTitle(title);
          setDraftContent(content);
          setError(null);
          setEditing(true);
        }}
      >
        {uiText('chat.edit.2b5f23')}
      </Button>
      <Button
        type="button"
        size="sm"
        disabled={pending || editing}
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
      >
        {uiText('chat.delete.8e7c13')}
      </Button>
      {editing ? (
        <form
          aria-label={uiText('console.edit.b10dc0', { value0: kind === 'nota' ? uiText('components.note.a923f4') : uiText('components.artifact.023024') })}
          style={{ flexBasis: '100%', minWidth: 0, display: 'grid', gap: 8 }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!draftTitle.trim() || !draftContent.trim()) return;
            void apply(
              () => onUpdate({ title: draftTitle.trim(), content: draftContent }),
              () => setEditing(false),
            );
          }}
        >
          <label htmlFor={`${id}-title`}>{uiText('console.title.98a5ef')}</label>
          <input
            id={`${id}-title`}
            autoFocus
            required
            value={draftTitle}
            disabled={pending}
            onChange={(event) => setDraftTitle(event.target.value)}
            style={fieldStyle}
          />
          <label htmlFor={`${id}-content`}>{uiText('components.content.bdc1d8')}</label>
          <textarea
            id={`${id}-content`}
            required
            rows={6}
            value={draftContent}
            disabled={pending}
            onChange={(event) => setDraftContent(event.target.value)}
            style={fieldStyle}
          />
          <Text as="p" size={12} tone="muted" style={{ margin: 0 }}>
            {uiText('console.previously.incorporated.sources.are.independent.copies.and.remain.unchanged.49989d')}
          </Text>
          {error ? <p role="alert">{error}</p> : null}
          <Inline gap={8} align="stretch">
            <Button type="submit" size="sm" disabled={pending || !draftTitle.trim() || !draftContent.trim()}>
              {pending ? uiText('components.saving.87ef46') : uiText('chat.save.93bf2d')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              {uiText('console.cancel.editing.f62a5f')}
            </Button>
          </Inline>
        </form>
      ) : null}
      <ConfirmDialog
        isOpen={confirming}
        title={uiText('console.delete.ac552f', { value0: kind === 'nota' ? uiText('components.note.a923f4') : uiText('components.artifact.023024') })}
        message={uiText('console.delete.this.will.be.removed.previously.ingested.sources.ed4936', {
          value0: title,
          value1: kind === 'nota' ? uiText('components.note.record.6020cb') : uiText('components.artifact.023024'),
        })}
        confirmLabel={uiText('chat.delete.8e7c13')}
        isPending={pending}
        errorMessage={error}
        onCancel={() => {
          if (!pending) {
            setConfirming(false);
            setError(null);
          }
        }}
        onConfirm={() => void apply(onDelete, () => setConfirming(false))}
      />
    </>
  );
}
