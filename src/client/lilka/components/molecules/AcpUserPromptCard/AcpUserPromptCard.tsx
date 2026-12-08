import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import type { AcpUserPromptAnswer, AcpUserPromptOutcome, AcpUserPromptState } from '@/client/lilka/components/molecules/AcpUserPromptCard/acpUserPrompt.types';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './AcpUserPromptCard.module.css';

export interface AcpUserPromptCardProps {
  prompt: AcpUserPromptState;
  disabled?: boolean;
  onSubmit: (input: { outcome: AcpUserPromptOutcome; answers?: AcpUserPromptAnswer[] }) => void | Promise<void>;
}

export function AcpUserPromptCard({ prompt, disabled = false, onSubmit }: AcpUserPromptCardProps) {
  const [selections, setSelections] = useState<Record<string, string[]>>(() => Object.fromEntries(prompt.questions.map((question) => [question.id, []])));

  const canConfirm = useMemo(
    () =>
      prompt.questions.every((question) => {
        const selected = selections[question.id] ?? [];
        return question.allowMultiple ? selected.length > 0 : selected.length === 1;
      }),
    [prompt.questions, selections],
  );

  const toggleOption = (questionId: string, optionId: string, allowMultiple: boolean) => {
    setSelections((current) => {
      const existing = current[questionId] ?? [];
      if (allowMultiple) {
        const next = existing.includes(optionId) ? existing.filter((id) => id !== optionId) : [...existing, optionId];
        return { ...current, [questionId]: next };
      }
      return { ...current, [questionId]: [optionId] };
    });
  };

  const submitAnswered = () => {
    void onSubmit({
      outcome: 'answered',
      answers: prompt.questions.map((question) => ({
        questionId: question.id,
        selectedOptionIds: selections[question.id] ?? [],
      })),
    });
  };

  const title = prompt.title ?? uiText('components.agent.question.15dfdd');

  return (
    <form aria-label={prompt.title ?? uiText('components.agent.question.15dfdd')} className={styles.card}>
      <div className={styles.header}>
        <Text as="span" size={10} weight={700} tone="muted" className={styles.eyebrow}>
          {uiText('components.agent.question.15dfdd')}
        </Text>
        <Text as="div" size={13} weight={600} tone="default" leading={1.4} className={styles.title}>
          {title}
        </Text>
      </div>
      <Stack gap={16} padding={16} className={styles.content}>
        {prompt.questions.map((question) => (
          <fieldset key={question.id} className={styles.question}>
            <legend className={styles.legend}>{question.prompt}</legend>
            <Stack gap={6}>
              {question.options.map((option) => {
                const selected = (selections[question.id] ?? []).includes(option.id);
                const inputType = question.allowMultiple ? 'checkbox' : 'radio';
                return (
                  <label
                    key={option.id}
                    className={styles.option}
                    style={{
                      border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                      background: selected ? 'color-mix(in oklab, var(--lk-accent) 12%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
                      cursor: disabled ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <input
                      type={inputType}
                      name={question.allowMultiple ? `${question.id}:${option.id}` : question.id}
                      checked={selected}
                      disabled={disabled}
                      onChange={() => toggleOption(question.id, option.id, question.allowMultiple)}
                      className={styles.optionInput}
                    />
                    <span className={styles.optionLabel}>{option.label}</span>
                  </label>
                );
              })}
            </Stack>
          </fieldset>
        ))}
        <Inline gap={8} align="stretch" justify="end" wrap>
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => void onSubmit({ outcome: 'skipped' })}>
            {uiText('components.skip.6ec317')}
          </Button>
          <Button variant="primary" size="sm" disabled={disabled || !canConfirm} onClick={submitAnswered}>
            {uiText('components.confirm.81b4b6')}
          </Button>
        </Inline>
      </Stack>
    </form>
  );
}
