import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';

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
        Editar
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
        Excluir
      </Button>
      {editing ? (
        <form
          aria-label={`Editar ${kind}`}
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
          <label htmlFor={`${id}-title`}>Título</label>
          <input
            id={`${id}-title`}
            autoFocus
            required
            value={draftTitle}
            disabled={pending}
            onChange={(event) => setDraftTitle(event.target.value)}
            style={fieldStyle}
          />
          <label htmlFor={`${id}-content`}>Conteúdo</label>
          <textarea
            id={`${id}-content`}
            required
            rows={6}
            value={draftContent}
            disabled={pending}
            onChange={(event) => setDraftContent(event.target.value)}
            style={fieldStyle}
          />
          <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)' }}>Fontes já incorporadas são cópias independentes e permanecem inalteradas.</p>
          {error ? <p role="alert">{error}</p> : null}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="submit" size="sm" disabled={pending || !draftTitle.trim() || !draftContent.trim()}>
              {pending ? 'Salvando…' : 'Salvar'}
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
              Cancelar edição
            </Button>
          </div>
        </form>
      ) : null}
      <ConfirmDialog
        isOpen={confirming}
        title={`Excluir ${kind}`}
        message={`Excluir “${title}”? Este ${kind === 'nota' ? 'registro de nota' : 'artefato'} será removido. Fontes já incorporadas e suas versões serão preservadas; remova essas fontes separadamente se necessário.`}
        confirmLabel="Excluir"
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
