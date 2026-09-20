import { useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { HarnessReconciliationResult } from '@/server/shared/schemas/harness-git.schema';

type Requirements = NonNullable<HarnessReconciliationResult['decisionBindings']>;
type Props = { projectId: string; requirements?: Requirements; onReconciled?: () => void | Promise<void> };
const copy = (key: string) => uiText(`projects.cognitiveBindings.${key}`);

export function HarnessDecisionBindings({ projectId, requirements = [], onReconciled }: Props) {
  const fieldId = useId();
  const catalog = trpc.agentRouter.queryDecisionModels.useQuery(undefined, { enabled: requirements.length > 0 });
  const [overrides, setOverrides] = useState<{ projectId: string; values: Record<string, string> }>({ projectId, values: {} });
  const reconcile = trpc.harnessRouter.reconcile.useMutation({
    onSuccess: async () => {
      await onReconciled?.();
      setOverrides({ projectId, values: {} });
    },
  });
  const selected = Object.fromEntries(
    requirements.map((requirement) => [
      requirement.ref,
      (overrides.projectId === projectId ? overrides.values[requirement.ref] : undefined) ?? requirement.localId ?? '',
    ]),
  );
  const values = Object.values(selected);
  const hasMissing = values.some((id) => !id || !catalog.data?.some((model) => model.id === id));
  const hasDuplicate = new Set(values.filter(Boolean)).size !== values.filter(Boolean).length;
  const canApply = !catalog.isLoading && !catalog.error && !hasMissing && !hasDuplicate && !reconcile.isPending;
  if (requirements.length === 0) return null;

  return (
    <section aria-label={copy('title')} style={{ display: 'grid', gap: 10 }}>
      <strong style={{ fontSize: 12 }}>{copy('title')}</strong>
      <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 11.5, lineHeight: 1.5 }}>{copy('help')}</p>
      {requirements.map((requirement, index) => {
        const value = selected[requirement.ref];
        const missing = value && !catalog.data?.some((model) => model.id === value);
        return (
          <div key={requirement.ref} style={{ display: 'grid', gap: 5 }}>
            <label htmlFor={`${fieldId}-${index}`} style={{ fontSize: 12 }}>
              {requirement.name}
            </label>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
              {requirement.backendKind} · {requirement.externalModelId} · {requirement.ref}
            </div>
            <select
              id={`${fieldId}-${index}`}
              className="lk-select"
              value={value}
              disabled={catalog.isLoading || reconcile.isPending}
              onChange={(event) => {
                const next = event.target.value;
                setOverrides((current) => ({ projectId, values: { ...(current.projectId === projectId ? current.values : {}), [requirement.ref]: next } }));
                reconcile.reset();
              }}
            >
              <option value="">{copy('choose')}</option>
              {missing ? (
                <option value={value} disabled>
                  {copy('unavailable')}: {value}
                </option>
              ) : null}
              {(catalog.data ?? []).map((model) => (
                <option
                  key={model.id}
                  value={model.id}
                  disabled={requirements.some((other) => other.ref !== requirement.ref && selected[other.ref] === model.id)}
                >
                  {model.name} · {model.backendKind}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      {catalog.isLoading ? <InlineStatus compact>{copy('loading')}</InlineStatus> : null}
      {!catalog.isLoading && !catalog.error && !catalog.data?.length ? (
        <InlineStatus compact tone="warning">
          {copy('empty')}
        </InlineStatus>
      ) : null}
      {hasDuplicate ? (
        <InlineStatus compact tone="warning">
          {copy('distinct')}
        </InlineStatus>
      ) : null}
      {catalog.error || reconcile.error ? (
        <InlineStatus compact tone="error" role="alert">
          {catalog.error?.message ?? reconcile.error?.message}
        </InlineStatus>
      ) : null}
      {reconcile.data?.conflicts.map((item) => (
        <InlineStatus key={`conflict:${item.path}`} compact tone="warning">
          {item.path}: {item.message}
        </InlineStatus>
      ))}
      {reconcile.data?.rejected.map((item) => (
        <InlineStatus key={`rejected:${item.path}`} compact tone="error" role="alert">
          {item.path}: {item.reason}
        </InlineStatus>
      ))}
      {reconcile.data?.pendingReview.map((item) => (
        <InlineStatus key={`review:${item.path}`} compact tone="warning">
          {item.path}: {item.reason}
        </InlineStatus>
      ))}
      <div>
        <Button
          size="sm"
          variant="default"
          disabled={!canApply}
          onClick={() => {
            if (canApply) reconcile.mutate({ projectId, decisionBindings: selected });
          }}
        >
          {reconcile.isPending ? copy('applying') : uiText('components.validate.and.reconcile.6d272b')}
        </Button>
      </div>
    </section>
  );
}
