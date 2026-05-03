import { type FormEvent, useCallback, useState } from 'react';
import { Button } from '@/client/lilka/components/ui/button';
import { Typography } from '../../ui/typography';
import { FormField } from '../FormField/FormField';

export interface ProjectFormValues {
  name: string;
  emoji?: string;
  description?: string;
}

export interface ProjectFormProps {
  initialValues?: Partial<ProjectFormValues>;
  onSubmit: (values: ProjectFormValues) => void;
  onCancel: () => void;
}

const NAME_MAX = 100;
const EMOJI_MAX = 10;
const DESCRIPTION_MAX = 500;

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
  const [name, setName] = useState(initialValues?.name ?? '');
  const [emoji, setEmoji] = useState(initialValues?.emoji ?? '');
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [errors, setErrors] = useState<{ name?: string }>({});

  const validate = useCallback((): boolean => {
    const next: { name?: string } = {};
    const trimmed = name.trim();

    if (!trimmed) {
      next.name = 'O nome do projeto é obrigatório';
    } else if (trimmed.length > NAME_MAX) {
      next.name = `O nome do projeto excede o limite de ${NAME_MAX} caracteres`;
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }, [name]);

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!validate()) return;

      const values: ProjectFormValues = {
        name: name.trim(),
      };

      const trimmedEmoji = emoji.trim();
      if (trimmedEmoji) {
        values.emoji = trimmedEmoji.slice(0, EMOJI_MAX);
      }

      const trimmedDescription = description.trim();
      if (trimmedDescription) {
        values.description = trimmedDescription.slice(0, DESCRIPTION_MAX);
      }

      onSubmit(values);
    },
    [name, emoji, description, validate, onSubmit],
  );

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-[var(--spacing-2)]">
      <FormField
        id="project-name"
        label="Nome"
        placeholder="Nome do projeto"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          if (errors.name) setErrors({});
        }}
        maxLength={NAME_MAX}
        errorText={errors.name}
        autoFocus
      />

      <FormField
        id="project-emoji"
        label="Emoji"
        placeholder="Ex: 🚀"
        value={emoji}
        onChange={(e) => setEmoji(e.target.value)}
        maxLength={EMOJI_MAX}
        helperText="Opcional"
      />

      <div className="flex flex-col gap-[var(--spacing-2)] mb-[var(--spacing-4)] w-full">
        <label htmlFor="project-description">
          <Typography variant="label" className="text-[var(--on-surface-variant)]">
            Descrição
          </Typography>
        </label>
        <textarea
          id="project-description"
          placeholder="Descrição do projeto (opcional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={DESCRIPTION_MAX}
          rows={3}
          className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
        />
        <Typography variant="body" color="surface-variant" className="text-xs mt-[var(--spacing-1)]">
          Opcional
        </Typography>
      </div>

      <div className="flex justify-end gap-[var(--spacing-3)]">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" variant="primary" size="sm">
          Salvar
        </Button>
      </div>
    </form>
  );
}
