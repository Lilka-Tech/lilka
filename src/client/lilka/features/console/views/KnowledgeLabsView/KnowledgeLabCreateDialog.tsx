import type { CSSProperties } from 'react';
import { useRef, useState } from 'react';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

interface KnowledgeLabCreateDialogProps {
  onClose: () => void;
  onCreate: (name: string, description: string) => void | Promise<void>;
  isPending: boolean;
  error: string | null;
}

const labelStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  marginBottom: 4,
};

const inputStyle: CSSProperties = {
  width: '100%',
  padding: '10px 14px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontSize: 13,
  fontFamily: 'var(--lk-ff)',
  boxSizing: 'border-box',
};

const btnRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 8,
};

const btnStyle = (primary: boolean): CSSProperties => ({
  padding: '8px 16px',
  borderRadius: 6,
  border: primary ? 'none' : '1px solid var(--lk-border)',
  background: primary ? 'var(--lk-accent)' : 'transparent',
  color: primary ? '#fff' : 'var(--lk-fg-2)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
});

export function KnowledgeLabCreateDialog({ onClose, onCreate, isPending, error }: KnowledgeLabCreateDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const submitting = useRef(false);

  return (
    <Dialog
      open
      onClose={onClose}
      pending={isPending}
      width={420}
      title={uiText('knowledge.lab.create.title')}
      footer={
        <div style={{ ...btnRowStyle, width: '100%' }}>
          {error ? (
            <Text
              role="alert"
              as="div" size={12} style={{ marginRight: 'auto', color: 'var(--lk-fg-danger)' }}
            >
              {error}
            </Text>
          ) : null}
          <button type="button" style={btnStyle(false)} onClick={onClose} disabled={isPending}>
            Cancel
          </button>
          <button
            type="button"
            style={btnStyle(true)}
            onClick={async () => {
              if (!name.trim() || isPending || submitting.current) return;
              submitting.current = true;
              try {
                await onCreate(name.trim(), description.trim());
              } catch {
                // The parent mutation keeps the actionable error and the draft visible.
              } finally {
                submitting.current = false;
              }
            }}
            disabled={!name.trim() || isPending}
          >
            {isPending ? 'Creating…' : 'Create'}
          </button>
        </div>
      }
    >
      <Stack gap={16}>
        <div>
          <label htmlFor="knowledge-lab-create-name" style={labelStyle}>
            Name
          </label>
          <input
            id="knowledge-lab-create-name"
            aria-required="true"
            aria-describedby="knowledge-lab-create-name-help"
            type="text"
            style={inputStyle}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Project Architecture Research"
          />
          <Text id="knowledge-lab-create-name-help" as="div" size={12} tone="muted" style={{ marginTop: 6 }}>
            {uiText('console.enter.a.unique.name.for.this.project.the.name.c279d3')}
          </Text>
        </div>

        <div>
          <label htmlFor="knowledge-lab-create-description" style={labelStyle}>
            Description
          </label>
          <textarea
            id="knowledge-lab-create-description"
            style={{ ...inputStyle, minHeight: 80, resize: 'vertical' }}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this Knowledge Lab for?"
          />
        </div>
      </Stack>
    </Dialog>
  );
}
