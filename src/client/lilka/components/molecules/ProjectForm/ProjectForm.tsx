import { type FormEvent, useCallback, useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';
import { pickNativeFolder } from '@/client/lilka/lib/pick-native-folder';
import { type RecordingTtlValue, recordingsTtlFromDays, recordingsTtlToDays } from '@/client/lilka/lib/recordingsTtl';
import { FormField } from '../FormField/FormField';
import { RecordingsTtlSelect } from '../RecordingsTtlSelect/RecordingsTtlSelect';
import styles from './ProjectForm.module.css';

export interface ProjectFormValues {
  name: string;
  description?: string;
  localFolderPath?: string;
  recordingsTtlDays?: number | null;
  initializeHarness?: boolean;
}

export interface ProjectFormProps {
  initialValues?: Partial<ProjectFormValues>;
  showInitializeHarnessOption?: boolean;
  onSubmit: (values: ProjectFormValues) => void | Promise<unknown>;
  onCancel: () => void;
}

const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;
type ProjectFormErrors = Partial<Record<keyof ProjectFormValues, string>>;

/**
 * ProjectForm — molecule form for creating / editing a project.
 *
 * Fields:
 *  - name (required, max 100 chars)
 *  - description (optional, max 500 chars)
 *
 * Performs client-side validation before calling `onSubmit`.
 */
function folderBasename(folderPath: string): string {
  const normalized = folderPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const segments = normalized.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? '';
}

export function ProjectForm({ initialValues, showInitializeHarnessOption = false, onSubmit, onCancel }: ProjectFormProps) {
  const generatedId = useId().replace(/:/g, '');
  const fieldPrefix = `project-form-${generatedId}`;
  const nameId = `${fieldPrefix}-name`;
  const descriptionId = `${fieldPrefix}-description`;
  const descriptionErrorId = `${descriptionId}-error`;
  const initHarnessId = `${fieldPrefix}-init-harness`;
  const [name, setName] = useState(initialValues?.name ?? '');
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [localFolderPath, setLocalFolderPath] = useState(initialValues?.localFolderPath ?? '');
  const [initializeHarness, setInitializeHarness] = useState(Boolean(initialValues?.initializeHarness));
  const [recordingsTtl, setRecordingsTtl] = useState<RecordingTtlValue>(() => recordingsTtlFromDays(initialValues?.recordingsTtlDays));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errors, setErrors] = useState<ProjectFormErrors>({});

  const chooseFolder = useCallback(async () => {
    const path = await pickNativeFolder(localFolderPath);
    if (path) {
      setLocalFolderPath(path);
      if (!name.trim()) {
        const inferred = folderBasename(path);
        if (inferred) {
          setName(inferred.slice(0, NAME_MAX));
          setErrors((current) => {
            if (!current.name) return current;
            const next = { ...current };
            delete next.name;
            return next;
          });
        }
      }
      setErrors((current) => {
        if (!current.localFolderPath) return current;
        const next = { ...current };
        delete next.localFolderPath;
        return next;
      });
      return;
    }
    if (!window.electronAPI?.isElectron) {
      setErrors((current) => ({
        ...current,
        localFolderPath: uiText('projects.native.folder.picker.requires.desktop.e4c91a'),
      }));
    }
  }, [localFolderPath, name]);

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

    setErrors(next);
    return Object.keys(next).length === 0;
  }, [name, description]);

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (submitting || !validate()) return;
      setSubmitError(null);
      setSubmitting(true);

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
        if (showInitializeHarnessOption && initializeHarness) {
          values.initializeHarness = true;
        }
      }

      values.recordingsTtlDays = recordingsTtlToDays(recordingsTtl);

      try {
        await onSubmit(values);
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : uiText('projects.failed.to.create.project.4674e3'));
      } finally {
        setSubmitting(false);
      }
    },
    [name, description, localFolderPath, initializeHarness, showInitializeHarnessOption, recordingsTtl, validate, onSubmit, submitting],
  );

  return (
    <form onSubmit={handleSubmit} className={styles.form} noValidate>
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

      <div className={styles.fieldGroup}>
        <label htmlFor={`${fieldPrefix}-localFolderPath`} className={styles.labelWrap}>
          <span className={styles.label}>{uiText('components.local.folder.d596fa')}</span>
        </label>
        <Inline gap={8} align="center" className={styles.folderRow}>
          <input
            id={`${fieldPrefix}-localFolderPath`}
            aria-describedby={`${fieldPrefix}-localFolderPath-help`}
            aria-invalid={Boolean(errors.localFolderPath || submitError)}
            value={localFolderPath}
            onChange={(e) => {
              setLocalFolderPath(e.target.value);
              clearError('localFolderPath');
              setSubmitError(null);
            }}
            className={styles.input}
          />
          <Button
            type="button"
            variant="default"
            size="sm"
            iconOnly
            className={styles.compactButton}
            onClick={() => void chooseFolder()}
            aria-label={uiText('components.choose.folder.7753c1')}
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </Inline>
        {errors.localFolderPath || submitError ? (
          <p id={`${fieldPrefix}-localFolderPath-help`} role="alert" className={styles.errorHelper}>
            {errors.localFolderPath || submitError}
          </p>
        ) : (
          <p id={`${fieldPrefix}-localFolderPath-help`} className={styles.helper}>
            {uiText('components.select.a.git.repository.root.or.a.folder.whose.57d779')}
          </p>
        )}
        {showInitializeHarnessOption ? (
          <label htmlFor={initHarnessId} className={localFolderPath.trim() ? styles.checkboxRow : `${styles.checkboxRow} ${styles.checkboxRowDisabled}`}>
            <input
              id={initHarnessId}
              type="checkbox"
              checked={Boolean(localFolderPath.trim()) && initializeHarness}
              disabled={!localFolderPath.trim()}
              onChange={(event) => setInitializeHarness(event.target.checked)}
              className={styles.checkboxInput}
            />
            <span className={styles.checkboxCopy}>
              <span className={styles.checkboxLabel}>{uiText('projects.hub.form.initHarness')}</span>
              <span className={styles.helper}>
                {localFolderPath.trim() ? uiText('projects.hub.form.initHarnessHint') : uiText('projects.hub.form.initHarnessRequiresFolder')}
              </span>
            </span>
          </label>
        ) : null}
      </div>

      <RecordingsTtlSelect
        id={`${fieldPrefix}-recordingsTtlDays`}
        label={uiText('projects.recording.retention.a1b2e0')}
        value={recordingsTtl}
        onChange={setRecordingsTtl}
        errorText={errors.recordingsTtlDays}
      />

      <div className={styles.fieldGroup}>
        <label htmlFor={descriptionId} className={styles.labelWrap}>
          <span className={styles.label}>{uiText('components.description.469768')}</span>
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
          className={`${styles.input} ${styles.textarea}`}
          style={errors.description ? { borderColor: 'var(--lk-err)' } : undefined}
        />
        {errors.description ? (
          <p id={descriptionErrorId} role="alert" className={styles.errorHelper}>
            {errors.description}
          </p>
        ) : null}
      </div>

      <div className={styles.actionsRow}>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} className={styles.smallButton}>
          {uiText('components.cancel.c111e0')}
        </Button>
        <Button disabled={submitting} type="submit" variant="accent" size="sm" className={styles.smallButton}>
          {uiText('components.save.project.e78686')}
        </Button>
      </div>
    </form>
  );
}
