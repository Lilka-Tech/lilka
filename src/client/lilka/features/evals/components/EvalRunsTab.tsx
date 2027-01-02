import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { evalCardStyle, evalCodeStyle } from '../evalUiShared';

export function EvalRunsTab({
  projectId,
  selectedRunId,
  onSelectRun,
}: {
  projectId: string | null;
  selectedRunId: string | null;
  onSelectRun: (id: string) => void;
}) {
  const utils = trpc.useUtils();
  const runsQuery = trpc.evalRouter.listRuns.useQuery({ projectId, limit: 50 });
  const runs = runsQuery.data ?? [];
  const activeRunId = selectedRunId ?? runs[0]?.id ?? null;
  const runDetail = trpc.evalRouter.getRun.useQuery({ id: activeRunId ?? '' }, { enabled: Boolean(activeRunId) });
  const [noteByTrial, setNoteByTrial] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const overrideGrade = trpc.evalRouter.overrideTrialGrade.useMutation({
    onSuccess: () => {
      void utils.evalRouter.getRun.invalidate();
      void utils.evalRouter.listRuns.invalidate();
      setErrorMessage(null);
    },
    onError: (err) => setErrorMessage(err.message),
  });

  if (runsQuery.isLoading) return <InlineStatus compact>{uiText('evals.runs.loading')}</InlineStatus>;
  if (runs.length === 0) {
    return <EmptyState icon="PlayO" title={uiText('evals.runs.emptyTitle')} description={uiText('evals.runs.emptyDescription')} density="inline" />;
  }

  const summary = (runDetail.data?.run?.summaryJson ?? {}) as Record<string, unknown>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {errorMessage ? <InlineStatus tone="error">{errorMessage}</InlineStatus> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 300px) 1fr', gap: 12 }}>
        <div style={{ ...evalCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {runs.map((run) => {
            const runSummary = (run.summaryJson ?? {}) as Record<string, unknown>;
            const passRate = typeof runSummary.passRate === 'number' ? `${Math.round(runSummary.passRate * 100)}%` : '—';
            return (
              <button
                key={run.id}
                type="button"
                onClick={() => onSelectRun(run.id)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: '1px solid var(--lk-border)',
                  background: activeRunId === run.id ? 'var(--lk-accent-soft)' : 'transparent',
                  color: 'var(--lk-fg)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 13 }}>{run.suiteSlug}</div>
                <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>
                  {run.status} · {passRate} · {run.mode}
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ ...evalCardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {runDetail.data?.run ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Text as="div" size={14} weight={700}>
                  {runDetail.data.run.suiteSlug}
                </Text>
                <Chip>{runDetail.data.run.status}</Chip>
                <Chip>{runDetail.data.run.mode}</Chip>
                {typeof summary.passRate === 'number' ? <Chip>passRate: {Math.round(summary.passRate * 100)}%</Chip> : null}
                {typeof summary.passAtK === 'number' ? <Chip>pass@k: {Math.round(summary.passAtK * 100)}%</Chip> : null}
                {typeof summary.passPowK === 'number' ? <Chip>pass^k: {Math.round(summary.passPowK * 100)}%</Chip> : null}
                {typeof summary.delta === 'number' ? <Chip>delta: {Math.round(summary.delta * 100)}%</Chip> : null}
                {typeof summary.skillLift === 'number' ? <Chip>skillLift: {Math.round(summary.skillLift * 100)}%</Chip> : null}
                <Chip>${runDetail.data.run.costUsd.toFixed(4)}</Chip>
                <Chip>{runDetail.data.run.durationMs}ms</Chip>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {runDetail.data.trials.map((trial) => (
                  <div
                    key={trial.id}
                    style={{ border: '1px solid var(--lk-border)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}
                  >
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <Text as="span" size={12} weight={600}>
                        {trial.caseId} #{trial.trialIndex}
                      </Text>
                      <Chip>{trial.variant}</Chip>
                      <Chip>{trial.passed ? 'PASS' : 'FAIL'}</Chip>
                      {trial.humanOverrideJson ? <Chip>{uiText('evals.runs.humanCalibrated')}</Chip> : null}
                    </div>
                    {trial.error ? <InlineStatus tone="error">{trial.error}</InlineStatus> : null}
                    <TrialGraderResults results={trial.graderResultsJson} />
                    {trial.outputText ? <pre style={evalCodeStyle}>{trial.outputText}</pre> : null}
                    {trial.sandboxDiff ? (
                      <>
                        <Text as="div" size={11} tone="muted">
                          {uiText('evals.runs.sandboxDiff')}
                        </Text>
                        <pre style={evalCodeStyle}>{trial.sandboxDiff}</pre>
                      </>
                    ) : null}
                    {trial.transcriptJson && trial.transcriptJson.length > 0 ? (
                      <details>
                        <summary style={{ fontSize: 11, color: 'var(--lk-fg-2)', cursor: 'pointer' }}>{uiText('evals.runs.transcript')}</summary>
                        <pre style={evalCodeStyle}>{JSON.stringify(trial.transcriptJson, null, 2)}</pre>
                      </details>
                    ) : null}
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        value={noteByTrial[trial.id] ?? ''}
                        onChange={(e) => setNoteByTrial((prev) => ({ ...prev, [trial.id]: e.target.value }))}
                        placeholder={uiText('evals.runs.overrideNote')}
                        style={{ ...inputStyle, flex: 1, minWidth: 160 }}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={overrideGrade.isPending}
                        onClick={() => overrideGrade.mutate({ trialId: trial.id, passed: true, note: noteByTrial[trial.id] || null })}
                      >
                        {uiText('evals.runs.markPass')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={overrideGrade.isPending}
                        onClick={() => overrideGrade.mutate({ trialId: trial.id, passed: false, note: noteByTrial[trial.id] || null })}
                      >
                        {uiText('evals.runs.markFail')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TrialGraderResults({ results }: { results: Array<Record<string, unknown>> | null | undefined }) {
  if (!results || results.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Text as="div" size={11} tone="muted">
        {uiText('evals.runs.graders')}
      </Text>
      {results.map((item, idx) => {
        const graderId = typeof item.graderId === 'string' && item.graderId.trim() ? item.graderId : `grader-${idx + 1}`;
        const layer = typeof item.layer === 'string' ? item.layer : '';
        const passed = Boolean(item.passed);
        const reason = typeof item.reason === 'string' ? item.reason : '';
        return (
          <div
            key={graderId}
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'baseline',
              flexWrap: 'wrap',
              fontSize: 11,
              color: 'var(--lk-fg-2)',
            }}
          >
            <Chip>{passed ? 'PASS' : 'FAIL'}</Chip>
            <span style={{ fontWeight: 600, color: 'var(--lk-fg)' }}>{graderId}</span>
            {layer ? <span style={{ opacity: 0.7 }}>({layer})</span> : null}
            {reason ? <span style={{ overflowWrap: 'anywhere' }}>{reason}</span> : null}
          </div>
        );
      })}
    </div>
  );
}
