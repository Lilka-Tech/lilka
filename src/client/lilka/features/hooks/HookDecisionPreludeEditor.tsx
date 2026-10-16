import { type CSSProperties, useId } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { t as uiText } from '@/client/lilka/i18n';
import { AGENT_PROMPT_VARIABLES } from '@/server/shared/hooks/agent-prompt-template';
import type { HookDecisionPrelude, HookDecisionQuestion } from '@/server/shared/hooks/hook-decision-prelude.schema';

const stackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 12,
  background: 'var(--lk-panel)',
};

const rowStyle: CSSProperties = {
  display: 'grid',
  gap: 8,
};

const labelStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
};

const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  fontSize: 12.5,
  padding: '6px 10px',
};

const textareaStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 72,
  resize: 'vertical',
  fontFamily: 'inherit',
};

function emptyQuestion(kind: HookDecisionQuestion['kind'] = 'noul'): HookDecisionQuestion {
  if (kind === 'choice') {
    return {
      kind: 'choice',
      id: `q_${crypto.randomUUID().slice(0, 8)}`,
      prompt: '',
      options: [{ id: 'yes', description: 'Yes' }, { id: 'no', description: 'No' }],
    };
  }
  if (kind === 'score') {
    return {
      kind: 'score',
      id: `q_${crypto.randomUUID().slice(0, 8)}`,
      prompt: '',
      legend: [
        { id: 'low', label: 'Low', value: 0 },
        { id: 'high', label: 'High', value: 3 },
      ],
    };
  }
  return {
    kind: 'noul',
    id: `q_${crypto.randomUUID().slice(0, 8)}`,
    prompt: '',
  };
}

export function emptyDecisionPrelude(): HookDecisionPrelude {
  return {
    inputTemplate: '{{prompt}}',
    questions: [emptyQuestion('noul')],
  };
}

type HookDecisionPreludeEditorProps = {
  value: HookDecisionPrelude | null;
  onChange: (next: HookDecisionPrelude | null) => void;
  diagnostics?: Record<string, string>;
};

export function HookDecisionPreludeEditor({ value, onChange, diagnostics = {} }: HookDecisionPreludeEditorProps) {
  const enabled = value != null;
  const fieldPrefix = useId().replace(/:/g, '');
  const prelude = value ?? emptyDecisionPrelude();

  const setPrelude = (patch: Partial<HookDecisionPrelude>) => onChange({ ...prelude, ...patch });

  const setQuestion = (index: number, patch: Partial<HookDecisionQuestion>) => {
    const questions = prelude.questions.map((question, i) => (i === index ? { ...question, ...patch } : question)) as HookDecisionQuestion[];
    setPrelude({ questions });
  };

  return (
    <section className="lk-hook-editor__decision-prelude" style={stackStyle} aria-label={uiText('hooks.decisionPrelude.title')}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <strong style={{ fontSize: 13 }}>{uiText('hooks.decisionPrelude.title')}</strong>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={() => onChange(enabled ? null : emptyDecisionPrelude())}
        >
          {enabled ? uiText('hooks.decisionPrelude.disable') : uiText('hooks.decisionPrelude.enable')}
        </Button>
      </header>
      {enabled ? (
        <>
          <p style={{ margin: 0, fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: '18px' }}>{uiText('hooks.decisionPrelude.help')}</p>
          <label style={rowStyle}>
            <span style={labelStyle}>{uiText('hooks.decisionPrelude.inputTemplate')}</span>
            <textarea
              id={`${fieldPrefix}-input-template`}
              style={textareaStyle}
              value={prelude.inputTemplate}
              onChange={(event) => setPrelude({ inputTemplate: event.currentTarget.value })}
            />
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
              {uiText('hooks.editor.variables')}: {AGENT_PROMPT_VARIABLES.map((item) => `{{${item}}}`).join(', ')}
            </span>
          </label>
          {diagnostics.decisionPrelude ? (
            <p role="alert" style={{ color: 'var(--lk-err)', fontSize: 12 }}>
              {diagnostics.decisionPrelude}
            </p>
          ) : null}
          <div style={{ display: 'grid', gap: 10 }}>
            {prelude.questions.map((question, index) => (
              <div key={`${question.id}-${index}`} style={{ borderTop: '1px solid var(--lk-border)', paddingTop: 10, display: 'grid', gap: 8 }}>
                <label style={rowStyle}>
                  <span style={labelStyle}>{uiText('hooks.decisionPrelude.questionKind')}</span>
                  <select
                    style={inputStyle}
                    value={question.kind}
                    onChange={(event) => {
                      const kind = event.currentTarget.value as HookDecisionQuestion['kind'];
                      const questions = prelude.questions.slice();
                      questions[index] = { ...emptyQuestion(kind), id: question.id, prompt: question.prompt };
                      setPrelude({ questions });
                    }}
                  >
                    <option value="noul">{uiText('hooks.decisionPrelude.kind.noul')}</option>
                    <option value="choice">{uiText('hooks.decisionPrelude.kind.choice')}</option>
                    <option value="score">{uiText('hooks.decisionPrelude.kind.score')}</option>
                  </select>
                </label>
                <label style={rowStyle}>
                  <span style={labelStyle}>{uiText('hooks.decisionPrelude.questionId')}</span>
                  <input style={inputStyle} value={question.id} onChange={(event) => setQuestion(index, { id: event.currentTarget.value })} />
                </label>
                <label style={rowStyle}>
                  <span style={labelStyle}>{uiText('hooks.decisionPrelude.prompt')}</span>
                  <textarea style={textareaStyle} value={question.prompt} onChange={(event) => setQuestion(index, { prompt: event.currentTarget.value })} />
                </label>
                {question.kind === 'choice' ? (
                  <label style={rowStyle}>
                    <span style={labelStyle}>{uiText('hooks.decisionPrelude.options')}</span>
                    <textarea
                      style={textareaStyle}
                      value={JSON.stringify(question.options, null, 2)}
                      onChange={(event) => {
                        try {
                          const options = JSON.parse(event.currentTarget.value);
                          setQuestion(index, { options } as Partial<HookDecisionQuestion>);
                        } catch {
                          /* keep editing */
                        }
                      }}
                    />
                  </label>
                ) : null}
                {question.kind === 'score' ? (
                  <label style={rowStyle}>
                    <span style={labelStyle}>{uiText('hooks.decisionPrelude.legend')}</span>
                    <textarea
                      style={textareaStyle}
                      value={JSON.stringify(question.legend, null, 2)}
                      onChange={(event) => {
                        try {
                          const legend = JSON.parse(event.currentTarget.value);
                          setQuestion(index, { legend } as Partial<HookDecisionQuestion>);
                        } catch {
                          /* keep editing */
                        }
                      }}
                    />
                  </label>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  disabled={prelude.questions.length <= 1}
                  onClick={() => setPrelude({ questions: prelude.questions.filter((_, i) => i !== index) })}
                >
                  {uiText('hooks.decisionPrelude.removeQuestion')}
                </Button>
              </div>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={prelude.questions.length >= 8}
            onClick={() => setPrelude({ questions: [...prelude.questions, emptyQuestion('noul')] })}
          >
            {uiText('hooks.decisionPrelude.addQuestion')}
          </Button>
        </>
      ) : null}
    </section>
  );
}
