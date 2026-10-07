import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { projectHarnessPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { NativeMemoryTargetInput } from '@/server/lilka/memories/inbound/dtos/memory.dto';
import { MemorySection } from './MemorySection';

export function LearningSignalsPanel({ target }: { target: NativeMemoryTargetInput }) {
  const utils = trpc.useUtils();
  const resolve = trpc.improvementRouter.resolveLearningSignal.useMutation({ onSuccess: () => utils.improvementRouter.queryLearningSignals.invalidate() });
  const signals = trpc.improvementRouter.queryLearningSignals.useQuery({ ...target, projectId: target.projectId ?? undefined }, { refetchInterval: 10000 });
  const runtime = trpc.improvementRouter.queryLearningRuntimeStatus.useQuery(
    { ...target, projectId: target.projectId ?? undefined },
    { refetchInterval: 10000 },
  );
  const proposals = trpc.improvementRouter.queryProposals.useQuery(
    { expectedPrincipal: target.expectedPrincipal, projectId: target.projectId ?? undefined, limit: 200 },
    { enabled: signals.data?.some((signal) => signal.proposalIds.length > 0) ?? false },
  );
  return (
    <MemorySection title={t('memory.learning.title')} subtitle={t('memory.learning.description')}>
      {runtime.data ? <p>{t('memory.learning.queue', { queued: runtime.data.queued, running: runtime.data.running, failed: runtime.data.failed })}</p> : null}
      {runtime.data?.oldestQueuedAt ? <p>{t('memory.learning.oldestQueued', { at: new Date(runtime.data.oldestQueuedAt).toLocaleString() })}</p> : null}
      {runtime.error ? <InlineStatus tone="warning">{runtime.error.message}</InlineStatus> : null}
      {runtime.data?.replay.lastErrorCode ? (
        <InlineStatus tone="warning">{t('memory.learning.replayFailed', { code: runtime.data.replay.lastErrorCode })}</InlineStatus>
      ) : null}
      {signals.isLoading ? <InlineStatus tone="info">{t('memory.learning.loading')}</InlineStatus> : null}
      {resolve.error ? <InlineStatus tone="warning">{resolve.error.message}</InlineStatus> : null}
      {signals.error ? <InlineStatus tone="warning">{signals.error.message}</InlineStatus> : null}
      {signals.data?.length === 0 ? <p>{t('memory.learning.empty')}</p> : null}
      {signals.data?.map((signal) => (
        <section key={signal.id} className="memory-feature">
          <strong>{signal.input.problem}</strong>
          <p>
            {t(`memory.learning.state.${signal.state}`)} · {t(`memory.learning.cause.${signal.input.cause.status}`)}
          </p>
          {signal.input.cause.explanation ? <p>{signal.input.cause.explanation}</p> : null}
          {signal.scope.type === 'user' && signal.state === 'awaiting-resolution' && signal.input.routes.length > 0 ? (
            <InlineStatus tone="warning">{t('memory.learning.private')}</InlineStatus>
          ) : null}
          {target.expectedPrincipal && signal.principalId !== target.expectedPrincipal ? (
            <InlineStatus tone="info">{t('memory.learning.otherPrincipal')}</InlineStatus>
          ) : null}
          {signal.engineExecution ? (
            <div>
              <p>
                {t('memory.learning.engineExecution', {
                  state: t(`memory.learning.execution.${signal.engineExecution.state}`),
                  seconds: Math.round(signal.engineExecution.durationMs / 1000),
                })}
              </p>
              {signal.engineExecution.errorCode ? <InlineStatus tone="warning">{signal.engineExecution.errorCode}</InlineStatus> : null}
            </div>
          ) : null}
          {signal.errorCode ? <InlineStatus tone="warning">{t('memory.learning.failed')}</InlineStatus> : null}
          {['pending', 'failed', 'awaiting-resolution'].includes(signal.state) ? (
            <div>
              {signal.state === 'failed' ? (
                <Button
                  size="sm"
                  disabled={resolve.isPending || Boolean(target.expectedPrincipal && signal.principalId !== target.expectedPrincipal)}
                  onClick={() =>
                    resolve.mutate({ ...target, projectId: target.projectId ?? undefined, id: signal.id, expectedState: signal.state, resolution: 'retry' })
                  }
                >
                  {t('memory.learning.retry')}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                disabled={resolve.isPending || Boolean(target.expectedPrincipal && signal.principalId !== target.expectedPrincipal)}
                onClick={() =>
                  resolve.mutate({ ...target, projectId: target.projectId ?? undefined, id: signal.id, expectedState: signal.state, resolution: 'dismiss' })
                }
              >
                {t('memory.learning.dismiss')}
              </Button>
            </div>
          ) : null}
          {signal.proposalIds.length > 0 && proposals.data ? (
            <p>
              {t('memory.learning.groupStatus', {
                applied: signal.proposalIds.filter((id) => proposals.data?.some((p) => p.id === id && p.status === 'applied')).length,
                pending: signal.proposalIds.filter((id) => proposals.data?.some((p) => p.id === id && p.status === 'pending')).length,
                rejected: signal.proposalIds.filter((id) => proposals.data?.some((p) => p.id === id && p.status === 'rejected')).length,
                unavailable: signal.proposalIds.filter((id) => !proposals.data?.some((p) => p.id === id)).length,
              })}
            </p>
          ) : null}
          {signal.input.routes.map((route, index) => (
            <div key={`${route.targetType}:${index}`}>
              <strong>{route.title}</strong>
              <p>{route.reason}</p>
              {signal.proposalIds[index] ? (
                <p>
                  <a
                    href={
                      target.projectId
                        ? projectHarnessPath(target.projectId, { section: 'harness-improvements', proposal: signal.proposalIds[index] })
                        : `/projects?view=console&section=improvements&proposal=${signal.proposalIds[index]}`
                    }
                  >
                    {t('memory.learning.proposed')}: {route.title}
                  </a>
                </p>
              ) : null}
            </div>
          ))}
        </section>
      ))}
    </MemorySection>
  );
}
