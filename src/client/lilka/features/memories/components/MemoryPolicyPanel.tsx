import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { MemoryPolicyConfig } from '@/server/shared/dotagents/dotagents-memory.schema';
import { memoryCardStyle, memoryLabelStyle, memorySectionTitleStyle } from '../memoryUiShared';

const rowStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 160, flex: '1 1 200px' };
const controlStyle: CSSProperties = {
  height: 30,
  borderRadius: 7,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
  fontSize: 12,
};
const headerCopyStyle: CSSProperties = { flex: '1 1 220px', minWidth: 0 };
const descriptionStyle: CSSProperties = { marginTop: 4 };
const scopeSelectStyle: CSSProperties = { ...controlStyle, maxWidth: 190 };
const subprojectInputStyle: CSSProperties = { ...controlStyle, marginTop: 10, width: '100%' };
const groupLabelStyle: CSSProperties = { ...memoryLabelStyle, marginTop: 14 };
const checkboxRowStyle: CSSProperties = { ...rowStyle, flexDirection: 'row', alignItems: 'center', gap: 8 };
const sourcesStyle: CSSProperties = { fontFamily: 'var(--lk-ff-mono)', marginTop: 4 };
const actionsStyle: CSSProperties = { marginTop: 14 };

type MemoryScope = 'user' | 'project' | 'subproject';

/**
 * Edits the declarative `memory/config.yaml` of one scope and shows which
 * files feed the effective policy. The backend writes the YAML directly, so
 * the same values are versioned with the project Harness.
 */
export function MemoryPolicyPanel({ projectId, editable = true }: { projectId?: string | null; editable?: boolean }) {
  const [scope, setScope] = useState<MemoryScope>(projectId ? 'project' : 'user');
  const [subprojectPath, setSubprojectPath] = useState('');
  const [draft, setDraft] = useState<MemoryPolicyConfig | null>(null);
  const target = {
    ...(projectId ? { projectId } : {}),
    scope,
    ...(scope === 'subproject' && subprojectPath.trim() ? { subprojectPath: subprojectPath.trim() } : {}),
  };
  const policy = trpc.memoryRouter.readMemoryPolicy.useQuery(target, {
    enabled: Boolean(projectId) || scope === 'user',
  });
  const write = trpc.memoryRouter.writeMemoryPolicy.useMutation({
    onSuccess: (data) => {
      setDraft(data.config);
      void policy.refetch();
    },
  });

  useEffect(() => {
    if (policy.data) setDraft(policy.data.config);
  }, [policy.data]);

  const update = (patch: Partial<MemoryPolicyConfig>) => setDraft((current) => (current ? { ...current, ...patch } : current));

  // biome-ignore-start lint/style/useNamingConvention: memory/config.yaml keys are portable snake_case
  return (
    <div style={memoryCardStyle}>
      <Inline gap={8} align="center" wrap>
        <div style={headerCopyStyle}>
          <div style={memorySectionTitleStyle}>{uiText('memories.dotagents.policy.title')}</div>
          <Text as="div" size={12} tone="muted" style={descriptionStyle}>
            {uiText('memories.dotagents.policy.description')}
          </Text>
        </div>
        <select
          aria-label={uiText('memories.dotagents.policy.scope')}
          value={scope}
          onChange={(event) => setScope(event.target.value as MemoryScope)}
          style={scopeSelectStyle}
        >
          <option value="user">{uiText('memories.dotagents.policy.scope.user')}</option>
          {projectId && <option value="project">{uiText('memories.dotagents.policy.scope.project')}</option>}
          {projectId && <option value="subproject">{uiText('memories.dotagents.policy.scope.subproject')}</option>}
        </select>
      </Inline>

      {scope === 'subproject' && (
        <input
          aria-label={uiText('memories.dotagents.policy.subproject.path')}
          placeholder={uiText('memories.dotagents.policy.subproject.path')}
          value={subprojectPath}
          onChange={(event) => setSubprojectPath(event.target.value)}
          style={subprojectInputStyle}
        />
      )}

      {policy.isLoading && <InlineStatus compact>{uiText('memories.dotagents.policy.loading')}</InlineStatus>}
      {policy.isError && <InlineStatus tone="error">{uiText('memories.dotagents.policy.error')}</InlineStatus>}

      {draft && (
        <>
          <div style={groupLabelStyle}>{uiText('memories.dotagents.policy.work')}</div>
          <Inline gap={12} align="end" wrap>
            <label style={checkboxRowStyle}>
              <input
                type="checkbox"
                checked={draft.work.enforce_artifacts}
                disabled={!editable}
                onChange={(event) => update({ work: { ...draft.work, enforce_artifacts: event.target.checked } })}
              />
              <Text as="span" size={12}>
                {uiText('memories.dotagents.policy.enforce.artifacts')}
              </Text>
            </label>
            <label style={rowStyle}>
              <Text as="span" size={11} tone="muted">
                {uiText('memories.dotagents.policy.history.max.bytes')}
              </Text>
              <input
                type="number"
                min={1024}
                max={10_000_000}
                value={draft.work.history_max_bytes}
                disabled={!editable}
                onChange={(event) => update({ work: { ...draft.work, history_max_bytes: Number(event.target.value) || 0 } })}
                style={controlStyle}
              />
            </label>
          </Inline>

          <div style={groupLabelStyle}>{uiText('memories.dotagents.policy.consolidation')}</div>
          <Inline gap={12} align="end" wrap>
            <label style={rowStyle}>
              <Text as="span" size={11} tone="muted">
                {uiText('memories.dotagents.policy.trigger')}
              </Text>
              <select
                value={draft.consolidation.trigger}
                disabled={!editable}
                onChange={(event) =>
                  update({ consolidation: { ...draft.consolidation, trigger: event.target.value as MemoryPolicyConfig['consolidation']['trigger'] } })
                }
                style={controlStyle}
              >
                {(['on_fact', 'threshold', 'hybrid', 'manual'] as const).map((trigger) => (
                  <option key={trigger} value={trigger}>
                    {trigger}
                  </option>
                ))}
              </select>
            </label>
            <label style={rowStyle}>
              <Text as="span" size={11} tone="muted">
                {uiText('memories.dotagents.policy.threshold')}
              </Text>
              <input
                type="number"
                min={1}
                value={draft.consolidation.pending_facts_threshold}
                disabled={!editable}
                onChange={(event) => update({ consolidation: { ...draft.consolidation, pending_facts_threshold: Number(event.target.value) || 1 } })}
                style={controlStyle}
              />
            </label>
          </Inline>

          <div style={groupLabelStyle}>{uiText('memories.dotagents.policy.retention')}</div>
          <Inline gap={12} align="center" wrap>
            <label style={rowStyle}>
              <Text as="span" size={11} tone="muted">
                {uiText('memories.dotagents.policy.chronicle.period')}
              </Text>
              <select
                value={draft.retention.chronicle_period}
                disabled={!editable}
                onChange={(event) =>
                  update({ retention: { ...draft.retention, chronicle_period: event.target.value as MemoryPolicyConfig['retention']['chronicle_period'] } })
                }
                style={controlStyle}
              >
                {(['daily', 'weekly', 'monthly'] as const).map((period) => (
                  <option key={period} value={period}>
                    {period}
                  </option>
                ))}
              </select>
            </label>
            <label style={checkboxRowStyle}>
              <input
                type="checkbox"
                checked={draft.retention.auto_prune_consolidated}
                disabled={!editable}
                onChange={(event) => update({ retention: { ...draft.retention, auto_prune_consolidated: event.target.checked } })}
              />
              <Text as="span" size={12}>
                {uiText('memories.dotagents.policy.auto.prune')}
              </Text>
            </label>
          </Inline>

          <div style={groupLabelStyle}>{uiText('memories.dotagents.policy.sources')}</div>
          <Text as="div" size={11} tone="muted" style={sourcesStyle}>
            {(policy.data?.sources ?? []).map((source) => `${source.exists ? '●' : '○'} ${source.scope}: ${source.path}`).join('\n')}
          </Text>

          {editable && (
            <Inline gap={8} align="center" style={actionsStyle}>
              <Button size="sm" variant="primary" disabled={write.isPending} onClick={() => write.mutate({ ...target, config: draft })}>
                {write.isPending ? uiText('memories.dotagents.policy.saving') : uiText('memories.dotagents.policy.save')}
              </Button>
              {write.isSuccess && <InlineStatus compact>{uiText('memories.dotagents.policy.saved')}</InlineStatus>}
              {write.isError && <InlineStatus tone="error">{uiText('memories.dotagents.policy.error')}</InlineStatus>}
            </Inline>
          )}
        </>
      )}
    </div>
  );
  // biome-ignore-end lint/style/useNamingConvention: end of portable key block
}
