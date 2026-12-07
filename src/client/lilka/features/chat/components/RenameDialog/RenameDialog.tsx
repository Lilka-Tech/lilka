import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';

export interface RenameDialogProps {
  isOpen: boolean;
  initialValue: string;
  isPending?: boolean;
  errorMessage?: string | null;
  title?: string;
  description?: string;
  inputLabel?: string;
  cancelLabel?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (nextTitle: string) => void;
}

/**
 * RenameDialog — small modal with a single text input used to rename a
 * conversation. Behavior (focus, Escape, top layer) comes from the shared
 * Dialog primitive.
 */
export function RenameDialog({
  isOpen,
  initialValue,
  isPending = false,
  errorMessage = null,
  title = uiText('chat.rename.conversation.4fd6e2'),
  description = uiText('chat.choose.a.short.title.to.find.this.conversation.in.769bc2'),
  inputLabel = uiText('chat.new.conversation.title.e518a7'),
  cancelLabel = uiText('chat.keep.current.title.ea1fb7'),
  confirmLabel = uiText('chat.save.title.2fb017'),
  onCancel,
  onConfirm,
}: RenameDialogProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const formId = useId();

  useEffect(() => {
    if (!isOpen) return;
    setValue(initialValue);
    const frame = requestAnimationFrame(() => inputRef.current?.select());
    return () => cancelAnimationFrame(frame);
  }, [isOpen, initialValue]);

  const trimmed = value.trim();
  const canConfirm = !isPending && trimmed.length > 0 && trimmed !== initialValue.trim();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (canConfirm) onConfirm(trimmed);
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onCancel}
      pending={isPending}
      size="sm"
      title={title}
      description={description}
      initialFocusRef={inputRef}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending}>
            {cancelLabel}
          </Button>
          <Button variant="primary" size="sm" type="submit" form={formId} disabled={!canConfirm}>
            {isPending ? uiText('common.saving') : confirmLabel}
          </Button>
        </>
      }
    >
      <Stack as="form" id={formId} onSubmit={handleSubmit} gap={12}>
        <input
          ref={inputRef}
          className={INPUT_CLASS}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          disabled={isPending}
          aria-label={inputLabel}
          aria-invalid={errorMessage ? true : undefined}
          style={{ width: '100%', fontSize: 13, overflowWrap: 'anywhere' }}
          maxLength={200}
        />
        {errorMessage ? (
          <InlineStatus tone="error" compact>
            {errorMessage}
          </InlineStatus>
        ) : null}
      </Stack>
    </Dialog>
  );
}
