import { type FormEvent, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS, TEXTAREA_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './NewAgencyDialog.module.css';

export interface NewAgencyDialogProps {
  onClose: () => void;
  onCreated?: (agencyId: string) => void;
  scopeProjectId?: string | null;
}






/**
 * NewAgencyDialog — minimal form backing `agencyRouter.createAgency`.
 * `name` + `description` are both required by the DTO (min 1). On success we
 * invalidate the agencies list and surface the new id so the caller can
 * auto-select it.
 */
export function NewAgencyDialog({ onClose, onCreated, scopeProjectId }: NewAgencyDialogProps) {
  const utils = trpc.useUtils();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const descriptionInputRef = useRef<HTMLTextAreaElement>(null);
  const formId = useId();

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: (agency) => {
      utils.agencyRouter.queryAgencies.invalidate();
      if (agency?.id) onCreated?.(agency.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message ?? uiText('console.failed.to.create.the.agency.d4c090'));
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (createAgency.isPending) return;
    setErrorMessage(null);
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    if (!trimmedName) {
      setErrorMessage(uiText('console.enter.a.name.to.create.the.agency.766ee9'));
      nameInputRef.current?.focus();
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage(uiText('console.enter.a.description.explaining.when.to.use.this.agency.fdabe4'));
      descriptionInputRef.current?.focus();
      return;
    }
    createAgency.mutate({
      name: trimmedName,
      description: trimmedDescription,
      ...(scopeProjectId ? { projectId: scopeProjectId } : {}),
    });
  };

  const busy = createAgency.isPending;

  return (
    <Dialog
      open
      onClose={onClose}
      pending={busy}
      width={480}
      title={
        <span className={styles.title}>
          <Icon name="Agency" size="sm" aria-hidden="true" />
          {uiText('agencies.new.agency.e28757')}
        </span>
      }
      description={uiText('console.define.the.agency.s.name.and.operational.purpose.7cce71')}
      describedById={errorMessage ? 'new-agency-dialog-error' : undefined}
      initialFocusRef={nameInputRef}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={busy} type="button" className={styles.dialogButton}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled={busy} type="submit" form={formId} className={styles.dialogButton}>
            {busy ? uiText('components.creating.b7fa87') : uiText('agencies.create.agency.d8e173')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className={styles.form}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{uiText('account.name.13030d')}</span>
          <input
            ref={nameInputRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={uiText('components.e.g.market.research.87bf8f')}
            aria-describedby={errorMessage ? 'new-agency-dialog-error' : undefined}
            aria-invalid={errorMessage && !name.trim() ? true : undefined}
            disabled={busy}
            required
            className={`${INPUT_CLASS} ${styles.input}`}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{uiText('components.description.469768')}</span>
          <textarea
            ref={descriptionInputRef}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={uiText('console.e.g.coordinates.research.analysis.and.technical.review.ff59bd')}
            aria-describedby={errorMessage ? 'new-agency-dialog-error' : undefined}
            aria-invalid={errorMessage && !description.trim() ? true : undefined}
            disabled={busy}
            required
            className={`${TEXTAREA_CLASS} ${styles.textarea}`}
          />
        </label>

        {errorMessage && (
          <Text
            id="new-agency-dialog-error"
            role="alert"
            as="div" size={12} tone="err" leading={1.45} className={styles.error}
          >
            {errorMessage}
          </Text>
        )}
      </form>
    </Dialog>
  );
}
