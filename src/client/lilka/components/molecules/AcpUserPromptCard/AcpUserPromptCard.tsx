import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import type { AcpUserPromptAnswer, AcpUserPromptOutcome, AcpUserPromptState } from '@/client/lilka/components/molecules/AcpUserPromptCard/acpUserPrompt.types';
import { t as uiText } from '@/client/lilka/i18n';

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
    <form
      aria-label={prompt.title ?? uiText('components.agent.question.15dfdd')}
      style={{
        marginTop: 10,
        borderRadius: 'var(--lk-r-lg)',
        border: '1px solid var(--lk-border-strong)',
        background: 'var(--lk-panel)',
        boxShadow: 'var(--lk-sh-2)',
        overflow: 'hidden',
        minWidth: 0,
      }}
    >
      <div
        style={{
          padding: '12px 16px',
          borderBottom: '1px solid var(--lk-divider)',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          minWidth: 0,
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--lk-fg-3)' }}>
          {uiText('components.agent.question.15dfdd')}
        </span>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', lineHeight: 1.4, overflowWrap: 'anywhere', textWrap: 'pretty' }}>{title}</div>
      </div>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
        {prompt.questions.map((question) => (
          <fieldset key={question.id} style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <legend style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--lk-fg-2)', padding: 0, lineHeight: 1.45 }}>{question.prompt}</legend>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {question.options.map((option) => {
                const selected = (selections[question.id] ?? []).includes(option.id);
                const inputType = question.allowMultiple ? 'checkbox' : 'radio';
                return (
                  <label
                    key={option.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 'var(--lk-r-md)',
                      border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                      background: selected ? 'color-mix(in oklab, var(--lk-accent) 12%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
                      cursor: disabled ? 'not-allowed' : 'pointer',
                      transition: 'border-color 0.12s ease, background-color 0.12s ease',
                    }}
                  >
                    <input
                      type={inputType}
                      name={question.allowMultiple ? `${question.id}:${option.id}` : question.id}
                      checked={selected}
                      disabled={disabled}
                      onChange={() => toggleOption(question.id, option.id, question.allowMultiple)}
                      style={{ marginTop: 1, accentColor: 'var(--lk-accent)' }}
                    />
                    <span style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--lk-fg)', overflowWrap: 'anywhere' }}>{option.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => void onSubmit({ outcome: 'skipped' })}>
            {uiText('components.skip.6ec317')}
          </Button>
          <Button variant="primary" size="sm" disabled={disabled || !canConfirm} onClick={submitAnswered}>
            {uiText('components.confirm.81b4b6')}
          </Button>
        </div>
      </div>
    </form>
  );
}
