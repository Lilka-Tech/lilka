import { type CSSProperties, type FormEvent, useCallback, useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { pickNativeFolder } from '@/client/lilka/lib/pick-native-folder';
import { type RecordingTtlValue, recordingsTtlFromDays, recordingsTtlToDays } from '@/client/lilka/lib/recordingsTtl';
import { FormField } from '../FormField/FormField';
import { RecordingsTtlSelect } from '../RecordingsTtlSelect/RecordingsTtlSelect';
import { Inline } from '@/client/lilka/components/ui/layout';

export interface ProjectFormValues {
  name: string;
  description?: string;
  localFolderPath?: string;
  recordingsTtlDays?: number | null;
}

export interface ProjectFormProps {
  initialValues?: Partial<ProjectFormValues>;
  onSubmit: (values: ProjectFormValues) => void | Promise<unknown>;
  onCancel: () => void;
}

const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;
type ProjectFormErrors = Partial<Record<keyof ProjectFormValues, string>>;

const formStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 18,
  minWidth: 0,
};

const fieldGroupStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  width: '100%',
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  display: 'block',
  maxWidth: '100%',
  fontSize: 12,
  fontWeight: 600,
  lineHeight: '20px',
  color: 'var(--lk-fg-2)',
  overflowWrap: 'anywhere',
};

const errorHelperStyle: CSSProperties = {
  margin: 0,
  maxWidth: '65ch',
  fontSize: 11.5,
  lineHeight: '20px',
  color: 'var(--lk-err)',
  overflowWrap: 'anywhere',
};

const helperStyle: CSSProperties = {
  margin: 0,
  maxWidth: '65ch',
  fontSize: 11.5,
  lineHeight: '20px',
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

const inputStyle: CSSProperties = {
  minHeight: 0,
  minWidth: 0,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  padding: '0 10px',
  fontSize: 12.5,
  lineHeight: '20px',
  color: 'var(--lk-fg)',
  height: 34,
  flex: 1,
  boxSizing: 'border-box',
};

const compactButtonStyle: CSSProperties = { minHeight: 32, height: 32, width: 34 };

const actionsRowStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column-reverse',
  gap: 10,
  marginTop: 4,
  paddingTop: 16,
  borderTop: '1px solid var(--lk-divider)',
};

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
  const [recordingsTtl, setRecordingsTtl] = useState<RecordingTtlValue>(() => recordingsTtlFromDays(initialValues?.recordingsTtlDays));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errors, setErrors] = useState<ProjectFormErrors>({});

  const chooseFolder = useCallback(async () => {
    const path = await pickNativeFolder(localFolderPath);
    if (path) {
      setLocalFolderPath(path);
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
    [name, description, localFolderPath, recordingsTtl, validate, onSubmit, submitting],
  );

  return (
    <form onSubmit={handleSubmit} style={formStyle} noValidate>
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

      <div style={fieldGroupStyle}>
        <label htmlFor={`${fieldPrefix}-localFolderPath`} style={{ minWidth: 0 }}>
          <span style={labelStyle}>{uiText('components.local.folder.d596fa')}</span>
        </label>
        <Inline gap={8} align="center" style={{ minWidth: 0 }}>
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
            style={inputStyle}
          />
          <Button
            type="button"
            variant="default"
            size="sm"
            iconOnly
            style={compactButtonStyle}
            onClick={() => void chooseFolder()}
            aria-label={uiText('components.choose.folder.7753c1')}
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </Inline>
        {errors.localFolderPath || submitError ? (
          <p id={`${fieldPrefix}-localFolderPath-help`} role="alert" style={errorHelperStyle}>
            {errors.localFolderPath || submitError}
          </p>
        ) : (
          <p id={`${fieldPrefix}-localFolderPath-help`} style={helperStyle}>
            {uiText('components.select.a.git.repository.root.or.a.folder.whose.57d779')}
          </p>
        )}
      </div>

      <RecordingsTtlSelect
        id={`${fieldPrefix}-recordingsTtlDays`}
        label={uiText('projects.recording.retention.a1b2e0')}
        value={recordingsTtl}
        onChange={setRecordingsTtl}
        errorText={errors.recordingsTtlDays}
      />

      <div style={fieldGroupStyle}>
        <label htmlFor={descriptionId} style={{ minWidth: 0 }}>
          <span style={labelStyle}>{uiText('components.description.469768')}</span>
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
          style={{
            ...inputStyle,
            height: 'auto',
            minHeight: 86,
            width: '100%',
            resize: 'none',
            padding: '8px 10px',
            overflowWrap: 'anywhere',
            ...(errors.description ? { borderColor: 'var(--lk-err)' } : {}),
          }}
        />
        {errors.description ? (
          <p id={descriptionErrorId} role="alert" style={errorHelperStyle}>
            {errors.description}
          </p>
        ) : null}
      </div>

      <div style={actionsRowStyle}>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} style={{ minHeight: 32, height: 32 }}>
          {uiText('components.cancel.c111e0')}
        </Button>
        <Button disabled={submitting} type="submit" variant="accent" size="sm" style={{ minHeight: 32, height: 32 }}>
          {uiText('components.save.project.e78686')}
        </Button>
      </div>
    </form>
  );
}
