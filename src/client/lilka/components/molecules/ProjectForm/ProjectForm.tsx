import { type FormEvent, useCallback, useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FolderPickerDialog } from '../FolderPickerDialog';
import { FormField } from '../FormField/FormField';

export interface ProjectFormValues {
  name: string;
  icon?: string;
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
const ICON_MAX = 10;
const DESCRIPTION_MAX = 500;
type ProjectFormErrors = Partial<Record<keyof ProjectFormValues, string>>;

const fieldGroupClassName = 'flex min-w-0 w-full flex-col gap-1.5';
const labelClassName = 'block max-w-full text-[12px] font-semibold leading-5 text-[var(--lk-fg-2)] [overflow-wrap:anywhere]';
const helperClassName = 'm-0 max-w-[65ch] text-[11.5px] leading-5 text-[var(--lk-fg-3)] [overflow-wrap:anywhere]';
const errorHelperClassName = 'm-0 max-w-[65ch] text-[11.5px] leading-5 text-[var(--lk-err)] [overflow-wrap:anywhere]';
const inputClassName =
  'min-h-0 min-w-0 rounded-[var(--lk-r-sm)] border border-[var(--lk-border)] bg-[var(--lk-bg-2)] px-2.5 text-[12.5px] leading-5 text-[var(--lk-fg)] outline-none transition-[border-color,box-shadow,background] duration-150 placeholder:text-[var(--lk-fg-4)] focus-visible:border-[var(--lk-accent)] focus-visible:ring-2 focus-visible:ring-[var(--lk-accent-ring)] disabled:cursor-not-allowed disabled:opacity-60';
const compactButtonStyle = { minHeight: 32, height: 32 };

/**
 * ProjectForm — molecule form for creating / editing a project.
 *
 * Fields:
 *  - name (required, max 100 chars)
 *  - icon (optional, max 10 chars)
 *  - description (optional, max 500 chars)
 *
 * Performs client-side validation before calling `onSubmit`.
 */
export function ProjectForm({ initialValues, onSubmit, onCancel }: ProjectFormProps) {
  const generatedId = useId().replace(/:/g, '');
  const fieldPrefix = `project-form-${generatedId}`;
  const nameId = `${fieldPrefix}-name`;
  const iconId = `${fieldPrefix}-icon`;
  const descriptionId = `${fieldPrefix}-description`;
  const descriptionHelperId = `${descriptionId}-helper`;
  const descriptionErrorId = `${descriptionId}-error`;
  const [name, setName] = useState(initialValues?.name ?? '');
  const [icon, setIcon] = useState(initialValues?.icon ?? '');
  const [image, setImage] = useState(initialValues?.image ?? '');
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [localFolderPath, setLocalFolderPath] = useState(initialValues?.localFolderPath ?? '');
  const [recordingsTtlDays, setRecordingsTtlDays] = useState(initialValues?.recordingsTtlDays ? String(initialValues.recordingsTtlDays) : '');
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
    const trimmedIcon = icon.trim();
    const trimmedDescription = description.trim();

    if (!trimmed) {
      next.name = 'Informe um nome para salvar o projeto.';
    } else if (trimmed.length > NAME_MAX) {
      next.name = `Use no máximo ${NAME_MAX} caracteres no nome do projeto.`;
    }

    if (trimmedIcon.length > ICON_MAX) {
      next.icon = `Use no máximo ${ICON_MAX} caracteres no icon.`;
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
  }, [name, icon, image, description, recordingsTtlDays]);

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!validate()) return;

      const values: ProjectFormValues = {
        name: name.trim(),
      };

      const trimmedIcon = icon.trim();
      if (trimmedIcon) {
        values.icon = trimmedIcon;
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
    [name, icon, image, description, localFolderPath, recordingsTtlDays, validate, onSubmit],
  );

  return (
    <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-3" noValidate>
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
        id={iconId}
        label="Icon"
        placeholder="Ex: 🚀"
        value={icon}
        onChange={(e) => {
          setIcon(e.target.value);
          clearError('icon');
        }}
        maxLength={ICON_MAX}
        helperText={`Opcional. Use um icon ou texto curto, até ${ICON_MAX} caracteres.`}
        errorText={errors.icon}
      />

      <div className={fieldGroupClassName}>
        <label htmlFor={`${fieldPrefix}-localFolderPath`} className="min-w-0">
          <span className={labelClassName}>Pasta local</span>
        </label>
        <div className="flex min-w-0 items-center gap-2">
          <input
            id={`${fieldPrefix}-localFolderPath`}
            placeholder="Ex: ~/Projetos/MeuApp"
            value={localFolderPath}
            onChange={(e) => {
              setLocalFolderPath(e.target.value);
              clearError('localFolderPath' as keyof ProjectFormErrors);
            }}
            className={`${inputClassName} flex-1`}
            style={{ height: 34 }}
          />
          <Button
            type="button"
            variant="default"
            size="sm"
            iconOnly
            className="shrink-0"
            style={{ ...compactButtonStyle, width: 34 }}
            onClick={() => setFolderPickerOpen(true)}
            aria-label="Escolher pasta"
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </div>
        <p role={errors.localFolderPath ? 'alert' : undefined} className={errors.localFolderPath ? errorHelperClassName : helperClassName}>
          {(errors.localFolderPath as string) ?? 'Opcional. Aceita ~/ para representar a pasta home.'}
        </p>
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
          clearError('recordingsTtlDays');
        }}
        helperText="Opcional. Quantidade de dias para manter as gravações guardadas antes de serem deletadas automaticamente."
        errorText={errors.recordingsTtlDays}
      />

      <div className={fieldGroupClassName}>
        <label htmlFor={descriptionId} className="min-w-0">
          <span className={labelClassName}>Descrição</span>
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
          className={`${inputClassName} min-h-[86px] w-full resize-none py-2 [overflow-wrap:anywhere] aria-invalid:border-[var(--lk-err)] aria-invalid:focus-visible:ring-[color-mix(in_oklab,var(--lk-err)_26%,transparent)]`}
        />
        <p
          id={errors.description ? descriptionErrorId : descriptionHelperId}
          role={errors.description ? 'alert' : undefined}
          className={errors.description ? errorHelperClassName : helperClassName}
        >
          {errors.description ?? `Opcional. Até ${DESCRIPTION_MAX} caracteres.`}
        </p>
      </div>

      <div className="mt-1 flex flex-col-reverse gap-2 border-t border-[var(--lk-divider)] pt-3 sm:flex-row sm:flex-wrap sm:justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} style={compactButtonStyle}>
          Cancelar
        </Button>
        <Button type="submit" variant="accent" size="sm" style={compactButtonStyle}>
          Salvar projeto
        </Button>
      </div>
    </form>
  );
}
