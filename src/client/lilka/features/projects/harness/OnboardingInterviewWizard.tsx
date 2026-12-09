import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export interface AnswerDraft {
  context: string;
  summary: string;
  globs: string;
  decisions: string[];
}

export interface OnboardingAnswerPayload {
  context: string;
  summary: string;
  globs: string[];
  decisions: string[];
}

const emptyAnswer = (): AnswerDraft => ({ context: '', summary: '', globs: '', decisions: [] });

const fieldStyle: CSSProperties = {
  width: '100%',
  borderRadius: 6,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '6px 8px',
  fontSize: 12,
  boxSizing: 'border-box',
};

const rootStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10 };
const flexibleTextStyle: CSSProperties = { flex: 1 };
const decisionInputStyle: CSSProperties = { ...fieldStyle, flex: 1 };

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg-1)',
};

function splitList(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Normalizes drafts and drops sections without a context and summary. */
export function buildOnboardingPayload(answers: AnswerDraft[]): OnboardingAnswerPayload[] {
  return answers
    .map((answer) => ({
      context: answer.context.trim(),
      summary: answer.summary.trim(),
      globs: splitList(answer.globs),
      decisions: answer.decisions.map((decision) => decision.trim()).filter(Boolean),
    }))
    .filter((answer) => answer.context && answer.summary);
}

/**
 * Pure interview form: one section per bounded context with summary, routing
 * globs and decisions. The container submits it to the harness router.
 */
export function OnboardingInterviewForm({
  onSubmit,
  pending = false,
  resultCount = null,
  error = null,
}: {
  onSubmit: (answers: OnboardingAnswerPayload[]) => void;
  pending?: boolean;
  resultCount?: number | null;
  error?: string | null;
}) {
  const [answers, setAnswers] = useState<AnswerDraft[]>([emptyAnswer()]);

  const update = (index: number, patch: Partial<AnswerDraft>) => {
    setAnswers((current) => current.map((answer, position) => (position === index ? { ...answer, ...patch } : answer)));
  };
  const updateDecision = (index: number, decisionIndex: number, value: string) => {
    setAnswers((current) =>
      current.map((answer, position) =>
        position === index ? { ...answer, decisions: answer.decisions.map((decision, offset) => (offset === decisionIndex ? value : decision)) } : answer,
      ),
    );
  };

  const payload = buildOnboardingPayload(answers);

  return (
    <div style={rootStyle}>
      <div>
        <Text as="div" size={13} weight={700}>
          {uiText('onboarding.title')}
        </Text>
        <Text as="div" size={12} tone="muted">
          {uiText('onboarding.description')}
        </Text>
      </div>

      {answers.map((answer, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: bounded-context sections are positional form rows
        <div key={`context-${index}`} style={sectionStyle}>
          <Inline gap={8} align="center">
            <Text as="span" size={12} weight={600} style={flexibleTextStyle}>
              {uiText('onboarding.context')} {index + 1}
            </Text>
            <Button size="sm" variant="ghost" onClick={() => setAnswers((current) => current.filter((_, position) => position !== index))}>
              {uiText('common.remove')}
            </Button>
          </Inline>
          <input
            aria-label={uiText('onboarding.context')}
            data-field="context"
            placeholder={uiText('onboarding.context')}
            value={answer.context}
            onChange={(event) => update(index, { context: event.target.value })}
            style={fieldStyle}
          />
          <textarea
            aria-label={uiText('onboarding.summary')}
            data-field="summary"
            placeholder={uiText('onboarding.summary')}
            value={answer.summary}
            onChange={(event) => update(index, { summary: event.target.value })}
            rows={3}
            style={fieldStyle}
          />
          <input
            aria-label={uiText('onboarding.globs')}
            data-field="globs"
            placeholder={uiText('onboarding.globs')}
            value={answer.globs}
            onChange={(event) => update(index, { globs: event.target.value })}
            style={fieldStyle}
          />
          <Text as="div" size={11} tone="muted">
            {uiText('onboarding.decisions')}
          </Text>
          {answer.decisions.map((decision, decisionIndex) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: decision rows are positional form inputs
            <Inline key={`decision-${index}-${decisionIndex}`} gap={6}>
              <input
                aria-label={uiText('onboarding.decisions')}
                data-field="decision"
                value={decision}
                onChange={(event) => updateDecision(index, decisionIndex, event.target.value)}
                style={decisionInputStyle}
              />
              <Button size="sm" variant="ghost" onClick={() => update(index, { decisions: answer.decisions.filter((_, offset) => offset !== decisionIndex) })}>
                {uiText('common.remove')}
              </Button>
            </Inline>
          ))}
          <Button size="sm" variant="ghost" onClick={() => update(index, { decisions: [...answer.decisions, ''] })}>
            {uiText('onboarding.add.decision')}
          </Button>
        </div>
      ))}

      <Inline gap={8} align="center">
        <Button size="sm" variant="default" onClick={() => setAnswers((current) => [...current, emptyAnswer()])}>
          {uiText('onboarding.add.context')}
        </Button>
        <Button size="sm" variant="primary" disabled={pending || payload.length === 0} onClick={() => onSubmit(payload)}>
          {pending ? uiText('onboarding.submitting') : uiText('onboarding.submit')}
        </Button>
        {resultCount !== null && <InlineStatus compact>{uiText('onboarding.success', { count: resultCount })}</InlineStatus>}
        {error && <InlineStatus tone="error">{error}</InlineStatus>}
      </Inline>
    </div>
  );
}

/** tRPC-backed wizard mounted in the Harness memory page. */
export function OnboardingInterviewWizard({ projectId }: { projectId: string }) {
  const mutation = trpc.harnessRouter.runOnboardingInterview.useMutation();
  return (
    <OnboardingInterviewForm
      onSubmit={(answers) => mutation.mutate({ projectId, answers })}
      pending={mutation.isPending}
      resultCount={mutation.data?.domains.length ?? null}
      error={mutation.isError ? mutation.error.message : null}
    />
  );
}
