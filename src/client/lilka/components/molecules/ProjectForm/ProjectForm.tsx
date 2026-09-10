import { type FormEvent, useCallback, useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { FolderPickerDialog } from '../FolderPickerDialog';
import { FormField } from '../FormField/FormField';

export interface ProjectFormValues {
  name: string;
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
const DESCRIPTION_MAX = 500;
type ProjectFormErrors = Partial<Record<keyof ProjectFormValues, string>>;

const fieldGroupClassName = 'flex min-w-0 w-full flex-col gap-1.5';
const labelClassName = 'block max-w-full text-[12px] font-semibold leading-5 text-[var(--lk-fg-2)] [overflow-wrap:anywhere]';
const errorHelperClassName = 'm-0 max-w-[65ch] text-[11.5px] leading-5 text-[var(--lk-err)] [overflow-wrap:anywhere]';
const inputClassName =
  'min-h-0 min-w-0 rounded-[var(--lk-r-sm)] border border-[var(--lk-border)] bg-[var(--lk-bg-2)] px-2.5 text-[12.5px] leading-5 text-[var(--lk-fg)] outline-none transition-[border-color,box-shadow,background] duration-150 placeholder:text-[var(--lk-fg-4)] focus-visible:border-[var(--lk-accent)] focus-visible:ring-2 focus-visible:ring-[var(--lk-accent-ring)] disabled:cursor-not-allowed disabled:opacity-60';
const compactButtonStyle = { minHeight: 32, height: 32 };

/**
 * ProjectForm — molecule form for creating / editing a project.
 *
 * Fields:
 *  - name (required, max 100 chars)
 *  - description (optional, max 500 chars)
 *
 * Performs client-side validation before calling `onSubmit`.
 */
export function ProjectForm({ initialValues, onSubmit, onCancel }: ProjectFormProps) {
  const generatedId = useId().replace(/:/g, '');
  const fieldPrefix = `project-form-${generatedId}`;
  const nameId = `${fieldPrefix}-name`;
  const descriptionId = `${fieldPrefix}-description`;
  const descriptionErrorId = `${descriptionId}-error`;
  const [name, setName] = useState(initialValues?.name ?? '');
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [localFolderPath, setLocalFolderPath] = useState(initialValues?.localFolderPath ?? '');
  const [recordingsTtlDays, setRecordingsTtlDays] = useState(initialValues?.recordingsTtlDays ? String(initialValues.recordingsTtlDays) : '');
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [errors, setErrors] = useState<ProjectFormErrors>({});

  const chooseFolder = useCallback(async () => {
    const selectFolder = window.electronAPI?.selectFolder;
    if (selectFolder) {
      const path = await selectFolder(localFolderPath || undefined);
      if (path) {
        setLocalFolderPath(path);
        setErrors((current) => {
          if (!current.localFolderPath) return current;
          const next = { ...current };
          delete next.localFolderPath;
          return next;
        });
      }
      return;
    }
    // Fallback for non-Electron contexts: the in-app folder browser.
    setFolderPickerOpen(true);
  }, [localFolderPath]);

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
    const trimmedDescription = description.trim();

    if (!trimmed) {
      next.name = uiText('components.enter.a.name.to.save.the.project.b8b36c');
    } else if (trimmed.length > NAME_MAX) {
      next.name = uiText('components.use.no.more.than.characters.for.the.project.9245d1', { value0: NAME_MAX });
    }

    if (trimmedDescription.length > DESCRIPTION_MAX) {
      next.description = uiText('components.use.no.more.than.characters.for.the.description.a166e6', { value0: DESCRIPTION_MAX });
    }

    const trimmedTtl = recordingsTtlDays.trim();
    if (trimmedTtl) {
      const val = Number(trimmedTtl);
      if (!Number.isInteger(val) || val <= 0) {
        next.recordingsTtlDays = uiText('components.recording.ttl.must.be.a.whole.number.of.days.28fd7a');
      }
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }, [name, description, recordingsTtlDays]);

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!validate()) return;

      const values: ProjectFormValues = {
        name: name.trim(),
      };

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
    [name, description, localFolderPath, recordingsTtlDays, validate, onSubmit],
  );

  return (
    <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-3" noValidate>
      <FormField
        id={nameId}
        label={uiText('components.project.name.2d2fe8')}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          clearError('name');
        }}
        maxLength={NAME_MAX}
        errorText={errors.name}
        autoFocus
      />

      <div className={fieldGroupClassName}>
        <label htmlFor={`${fieldPrefix}-localFolderPath`} className="min-w-0">
          <span className={labelClassName}>{uiText('components.local.folder.d596fa')}</span>
        </label>
        <div className="flex min-w-0 items-center gap-2">
          <input
            id={`${fieldPrefix}-localFolderPath`}
            aria-describedby={`${fieldPrefix}-localFolderPath-help`}
            aria-invalid={Boolean(errors.localFolderPath)}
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
            onClick={() => void chooseFolder()}
            aria-label={uiText('components.choose.folder.7753c1')}
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </div>
        {errors.localFolderPath && (
          <p id={`${fieldPrefix}-localFolderPath-help`} role="alert" className={errorHelperClassName}>
            {errors.localFolderPath as string}
          </p>
        )}
        {!errors.localFolderPath && (
          <p id={`${fieldPrefix}-localFolderPath-help`} className="m-0 max-w-[65ch] text-[11.5px] leading-5 text-[var(--lk-fg-3)] [overflow-wrap:anywhere]">
            {uiText('components.select.a.git.repository.root.or.a.folder.whose.57d779')}
          </p>
        )}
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
        label={uiText('components.recording.ttl.days.5d7fa1')}
        type="number"
        value={recordingsTtlDays}
        onChange={(e) => {
          setRecordingsTtlDays(e.target.value);
          clearError('recordingsTtlDays');
        }}
        errorText={errors.recordingsTtlDays}
      />

      <div className={fieldGroupClassName}>
        <label htmlFor={descriptionId} className="min-w-0">
          <span className={labelClassName}>{uiText('components.description.469768')}</span>
        </label>
        <textarea
          id={descriptionId}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            clearError('description');
          }}
          maxLength={DESCRIPTION_MAX}
          rows={3}
          aria-describedby={errors.description ? descriptionErrorId : undefined}
          aria-invalid={Boolean(errors.description) || undefined}
          className={`${inputClassName} min-h-[86px] w-full resize-none py-2 [overflow-wrap:anywhere] aria-invalid:border-[var(--lk-err)] aria-invalid:focus-visible:ring-[color-mix(in_oklab,var(--lk-err)_26%,transparent)]`}
        />
        {errors.description && (
          <p id={descriptionErrorId} role="alert" className={errorHelperClassName}>
            {errors.description}
          </p>
        )}
      </div>

      <div className="mt-1 flex flex-col-reverse gap-2 border-t border-[var(--lk-divider)] pt-3 sm:flex-row sm:flex-wrap sm:justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} style={compactButtonStyle}>
          {uiText('components.cancel.c111e0')}
        </Button>
        <Button type="submit" variant="accent" size="sm" style={compactButtonStyle}>
          {uiText('components.save.project.e78686')}
        </Button>
      </div>
    </form>
  );
}
