import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { evalCardStyle } from '../evalUiShared';

export function EvalSignalsTab({ projectId }: { projectId: string | null }) {
  const utils = trpc.useUtils();
  const [axisFilter, setAxisFilter] = useState('');
  const [polarityFilter, setPolarityFilter] = useState('');
  const [targetSuiteSlug, setTargetSuiteSlug] = useState('signal-regressions');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const signalsQuery = trpc.evalRouter.listCombinedSignals.useQuery({
    projectId,
    ...(axisFilter ? { axis: axisFilter } : {}),
    ...(polarityFilter ? { polarity: polarityFilter } : {}),
    limit: 100,
  });

  const promoteCase = trpc.evalRouter.promoteTraceToEvalCase.useMutation({
    onSuccess: (res) => {
      void utils.evalRouter.listSuites.invalidate();
      setErrorMessage(null);
      setStatusMessage(uiText('evals.signals.promoted', { caseId: res.evalCase.id, suiteSlug: res.suite.slug }));
    },
    onError: (err) => setErrorMessage(err.message),
  });

  const signals = signalsQuery.data ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {errorMessage ? <InlineStatus tone="error">{errorMessage}</InlineStatus> : null}
      {statusMessage ? <InlineStatus tone="success">{statusMessage}</InlineStatus> : null}

      <div style={{ ...evalCardStyle, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="lk-select lk-control-compact" value={axisFilter} onChange={(e) => setAxisFilter(e.target.value)}>
          <option value="">{uiText('evals.signals.allAxes')}</option>
          <option value="prompt">prompt</option>
          <option value="memoria">memoria</option>
          <option value="skill">skill</option>
          <option value="tool">tool</option>
          <option value="hook">hook</option>
          <option value="ambiguidade">ambiguidade</option>
        </select>
        <select className="lk-select lk-control-compact" value={polarityFilter} onChange={(e) => setPolarityFilter(e.target.value)}>
          <option value="">{uiText('evals.signals.allPolarities')}</option>
          <option value="CORRECTION">CORRECTION</option>
          <option value="NEGATIVE">NEGATIVE</option>
          <option value="POSITIVE">POSITIVE</option>
        </select>
        <input
          value={targetSuiteSlug}
          onChange={(e) => setTargetSuiteSlug(e.target.value)}
          placeholder="signal-regressions"
          style={{ ...inputStyle, width: 200, marginLeft: 'auto' }}
        />
      </div>

      {signalsQuery.isLoading ? <InlineStatus compact>{uiText('evals.signals.loading')}</InlineStatus> : null}
      {!signalsQuery.isLoading && signals.length === 0 ? (
        <EmptyState icon="Zap" title={uiText('evals.signals.emptyTitle')} description={uiText('evals.signals.emptyDescription')} density="inline" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {signals.map((signal) => (
            <div key={signal.id} style={{ ...evalCardStyle, display: 'flex', gap: 12, alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                  <Chip>{signal.polarity}</Chip>
                  <Chip>{signal.axis}</Chip>
                  <Chip>{signal.source}</Chip>
                  <Chip>{signal.scope}</Chip>
                </div>
                <Text as="div" size={13}>
                  {signal.summary}
                </Text>
                <Text as="div" size={11} tone="muted">
                  {signal.timestamp}
                </Text>
              </div>
              {projectId ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={promoteCase.isPending}
                  onClick={() =>
                    promoteCase.mutate({
                      projectId,
                      suiteSlug: targetSuiteSlug.trim() || 'signal-regressions',
                      title: signal.summary.slice(0, 64),
                      promptOverride: signal.summary,
                    })
                  }
                >
                  {uiText('evals.signals.promoteToCase')}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
