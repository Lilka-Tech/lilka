import { type FormEvent, useCallback, useId, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import { Input } from '@/client/lilka/components/ui/input';
import { Typography } from '../../ui/typography';
import { FolderPickerDialog } from '../FolderPickerDialog';
import { FormField } from '../FormField/FormField';

export interface ProjectFormValues {
  name: string;
  emoji?: string;
  description?: string;
  localFolderPath?: string;
  recordingsTtlDays?: number | null;
}

export interface ProjectFormProps {
  initialValues?: Partial<ProjectFormValues>;
  onSubmit: (values: ProjectFormValues) => void;
  onCancel: () => void;
}

const NAME_MAX = 100;
const EMOJI_MAX = 10;
const DESCRIPTION_MAX = 500;
type ProjectFormErrors = Partial<Record<keyof ProjectFormValues, string>>;

/**
 * ProjectForm — molecule form for creating / editing a project.
 *
 * Fields:
 *  - name (required, max 100 chars)
 *  - emoji (optional, max 10 chars)
 *  - description (optional, max 500 chars)
 *
 * Performs client-side validation before calling `onSubmit`.
 */
export function ProjectForm({ initialValues, onSubmit, onCancel }: ProjectFormProps) {
  const generatedId = useId().replace(/:/g, '');
  const fieldPrefix = `project-form-${generatedId}`;
  const nameId = `${fieldPrefix}-name`;
  const emojiId = `${fieldPrefix}-emoji`;
  const descriptionId = `${fieldPrefix}-description`;
  const descriptionHelperId = `${descriptionId}-helper`;
  const descriptionErrorId = `${descriptionId}-error`;
  const [name, setName] = useState(initialValues?.name ?? '');
  const [emoji, setEmoji] = useState(initialValues?.emoji ?? '');
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [localFolderPath, setLocalFolderPath] = useState(initialValues?.localFolderPath ?? '');
  const [recordingsTtlDays, setRecordingsTtlDays] = useState(
    initialValues?.recordingsTtlDays ? String(initialValues.recordingsTtlDays) : '',
  );
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [errors, setErrors] = useState<ProjectFormErrors>({});

  const clearError = useCallback((field: keyof ProjectFormErrors) => {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }, []);

  const validate = useCallback((): boolean => {
    const next: ProjectFormErrors = {};
    const trimmed = name.trim();
    const trimmedEmoji = emoji.trim();
    const trimmedDescription = description.trim();

    if (!trimmed) {
      next.name = 'Informe um nome para salvar o projeto.';
    } else if (trimmed.length > NAME_MAX) {
      next.name = `Use no máximo ${NAME_MAX} caracteres no nome do projeto.`;
    }

    if (trimmedEmoji.length > EMOJI_MAX) {
      next.emoji = `Use no máximo ${EMOJI_MAX} caracteres no emoji.`;
    }

    if (trimmedDescription.length > DESCRIPTION_MAX) {
      next.description = `Use no máximo ${DESCRIPTION_MAX} caracteres na descrição.`;
    }

    const trimmedTtl = recordingsTtlDays.trim();
    if (trimmedTtl) {
      const val = Number(trimmedTtl);
      if (!Number.isInteger(val) || val <= 0) {
        next.recordingsTtlDays = 'O TTL de gravações deve ser um número inteiro de dias (maior que 0).';
      }
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }, [name, emoji, description, recordingsTtlDays]);

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!validate()) return;

      const values: ProjectFormValues = {
        name: name.trim(),
      };

      const trimmedEmoji = emoji.trim();
      if (trimmedEmoji) {
        values.emoji = trimmedEmoji;
      }

      const trimmedDescription = description.trim();
      if (trimmedDescription) {
        values.description = trimmedDescription;
      }

      const trimmedPath = localFolderPath.trim();
      if (trimmedPath) {
        values.localFolderPath = trimmedPath;
      }

      const trimmedTtl = recordingsTtlDays.trim();
      if (trimmedTtl) {
        values.recordingsTtlDays = Number.parseInt(trimmedTtl, 10);
      } else {
        values.recordingsTtlDays = null;
      }

      onSubmit(values);
    },
    [name, emoji, description, localFolderPath, recordingsTtlDays, validate, onSubmit],
  );

  return (
    <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-[var(--spacing-2)]" noValidate>
      <FormField
        id={nameId}
        label="Nome do projeto"
        placeholder="Ex: Planejamento Q3"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          clearError('name');
        }}
        maxLength={NAME_MAX}
        errorText={errors.name}
        autoFocus
      />

      <FormField
        id={emojiId}
        label="Emoji"
        placeholder="Ex: 🚀"
        value={emoji}
        onChange={(e) => {
          setEmoji(e.target.value);
          clearError('emoji');
        }}
        maxLength={EMOJI_MAX}
        helperText={`Opcional. Use um emoji ou texto curto, até ${EMOJI_MAX} caracteres.`}
        errorText={errors.emoji}
      />

      <div className="flex min-w-0 flex-col gap-[var(--spacing-2)] mb-[var(--spacing-4)] w-full">
        <label htmlFor={`${fieldPrefix}-localFolderPath`} className="min-w-0">
          <Typography variant="label" className="block max-w-full [overflow-wrap:anywhere] text-[var(--on-surface-variant)]">
            Pasta local
          </Typography>
        </label>
        <div className="flex min-w-0 items-center gap-[var(--spacing-2)]">
          <Input
            id={`${fieldPrefix}-localFolderPath`}
            placeholder="Ex: ~/Projetos/MeuApp"
            value={localFolderPath}
            onChange={(e) => {
              setLocalFolderPath(e.target.value);
              clearError('localFolderPath' as keyof ProjectFormErrors);
            }}
            className="min-h-11 min-w-0 flex-1"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0 px-3"
            onClick={() => setFolderPickerOpen(true)}
            aria-label="Escolher pasta"
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </div>
        <Typography
          variant="body"
          color={errors.localFolderPath ? 'error' : 'surface-variant'}
          role={errors.localFolderPath ? 'alert' : undefined}
          className="mt-[var(--spacing-1)] max-w-[65ch] [overflow-wrap:anywhere] text-xs leading-5"
        >
          {(errors.localFolderPath as string) ?? 'Opcional. Aceita ~/ para representar a pasta home.'}
        </Typography>
      </div>

      <FolderPickerDialog
        isOpen={folderPickerOpen}
        initialPath={localFolderPath || undefined}
        onSelect={(path) => {
          setLocalFolderPath(path);
          setFolderPickerOpen(false);
          clearError('localFolderPath' as keyof ProjectFormErrors);
        }}
        onCancel={() => setFolderPickerOpen(false)}
      />

      <FormField
        id={`${fieldPrefix}-recordingsTtlDays`}
        label="TTL de gravações (dias)"
        placeholder="Ex: 30"
        type="number"
        value={recordingsTtlDays}
        onChange={(e) => {
          setRecordingsTtlDays(e.target.value);
          clearError('recordingsTtlDays' as any);
        }}
        helperText="Opcional. Quantidade de dias para manter as gravações guardadas antes de serem deletadas automaticamente."
        errorText={errors.recordingsTtlDays}
      />

      <div className="flex min-w-0 flex-col gap-[var(--spacing-2)] mb-[var(--spacing-4)] w-full">
        <label htmlFor={descriptionId} className="min-w-0">
          <Typography variant="label" className="block max-w-full [overflow-wrap:anywhere] text-[var(--on-surface-variant)]">
            Descrição
          </Typography>
        </label>
        <textarea
          id={descriptionId}
          placeholder="O que esse projeto reúne?"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            clearError('description');
          }}
          maxLength={DESCRIPTION_MAX}
          rows={3}
          aria-describedby={errors.description ? descriptionErrorId : descriptionHelperId}
          aria-invalid={Boolean(errors.description) || undefined}
          className="flex min-h-24 min-w-0 w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm leading-[1.55] text-foreground ring-offset-background placeholder:text-muted-foreground [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive"
        />
        <Typography
          id={errors.description ? descriptionErrorId : descriptionHelperId}
          variant="body"
          color={errors.description ? 'error' : 'surface-variant'}
          role={errors.description ? 'alert' : undefined}
          className="mt-[var(--spacing-1)] max-w-[65ch] [overflow-wrap:anywhere] text-xs leading-5"
        >
          {errors.description ?? `Opcional. Até ${DESCRIPTION_MAX} caracteres.`}
        </Typography>
      </div>

      <div className="flex flex-col-reverse gap-[var(--spacing-3)] sm:flex-row sm:flex-wrap sm:justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="min-h-11 px-4">
          Cancelar
        </Button>
        <Button type="submit" variant="primary" size="sm" className="min-h-11 px-4">
          Salvar projeto
        </Button>
      </div>
    </form>
  );
}
