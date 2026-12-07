import { useRef, useState } from 'react';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './KnowledgeLabCreateDialog.module.css';

interface KnowledgeLabCreateDialogProps {
  onClose: () => void;
  onCreate: (name: string, description: string) => void | Promise<void>;
  isPending: boolean;
  error: string | null;
}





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
        <div className={`${styles.btnRow} ${styles.fullWidth}`}>
          {error ? (
            <Text
              role="alert"
              as="div" size={12} className={styles.errorText}
            >
              {error}
            </Text>
          ) : null}
          <button type="button" className={styles.btn} onClick={onClose} disabled={isPending}>
            Cancel
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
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
          <label htmlFor="knowledge-lab-create-name" className={styles.label}>
            Name
          </label>
          <input
            id="knowledge-lab-create-name"
            aria-required="true"
            aria-describedby="knowledge-lab-create-name-help"
            type="text"
            className={styles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Project Architecture Research"
          />
          <Text id="knowledge-lab-create-name-help" as="div" size={12} tone="muted" className={styles.nameHelp}>
            {uiText('console.enter.a.unique.name.for.this.project.the.name.c279d3')}
          </Text>
        </div>

        <div>
          <label htmlFor="knowledge-lab-create-description" className={styles.label}>
            Description
          </label>
          <textarea
            id="knowledge-lab-create-description"
            className={`${styles.input} ${styles.textarea}`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this Knowledge Lab for?"
          />
        </div>
      </Stack>
    </Dialog>
  );
}
