import { type CSSProperties, type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';

export const GOAL_MAX_OBJECTIVE_CHARS = 4_000;

export interface GoalDialogProps {
  isOpen: boolean;
  isPending?: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: (objective: string) => void;
}

const textareaStyle: CSSProperties = {
  width: '100%',
  minHeight: 104,
  resize: 'vertical',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '10px 12px',
  font: 'inherit',
  fontSize: 13,
  lineHeight: 1.5,
};

const counterStyle: CSSProperties = { marginRight: 'auto', fontSize: 11, color: 'var(--lk-fg-3)' };

export function GoalDialog({ isOpen, isPending = false, errorMessage = null, onCancel, onConfirm }: GoalDialogProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const formId = useId();

  useEffect(() => {
    if (isOpen) setValue('');
  }, [isOpen]);

  const trimmed = value.trim();
  const canConfirm = !isPending && trimmed.length > 0;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canConfirm) return;
    onConfirm(trimmed);
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onCancel}
      pending={isPending}
      size="md"
      title={uiText('goal.start.title')}
      description={uiText('goal.start.description')}
      initialFocusRef={textareaRef}
      footer={
        <>
          <span style={counterStyle}>
            {value.length}/{GOAL_MAX_OBJECTIVE_CHARS}
          </span>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending} type="button">
            {uiText('goal.start.cancel')}
          </Button>
          <Button variant="primary" size="sm" disabled={!canConfirm} type="submit" form={formId}>
            {isPending ? uiText('goal.start.starting') : uiText('goal.start.confirm')}
          </Button>
        </>
      }
    >
      <Stack as="form" id={formId} onSubmit={handleSubmit} gap={12}>
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => setValue(event.target.value.slice(0, GOAL_MAX_OBJECTIVE_CHARS))}
          disabled={isPending}
          aria-label={uiText('goal.start.title')}
          placeholder={uiText('goal.start.placeholder')}
          maxLength={GOAL_MAX_OBJECTIVE_CHARS}
          rows={4}
          style={textareaStyle}
        />
        {errorMessage && (
          <InlineStatus tone="error" compact>
            {errorMessage}
          </InlineStatus>
        )}
      </Stack>
    </Dialog>
  );
}
