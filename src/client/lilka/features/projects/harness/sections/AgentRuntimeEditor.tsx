import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { AgentRuntimeControllerBlock, AgentRuntimeToolsBlock } from '@/client/lilka/features/projects/harness/sections/AgentRuntimeBlocks';
import {
  type AgentRuntimeBlockState,
  blockStateDirty,
  buildOverridesFromBlocks,
  parseControllerBlock,
  parseToolsBlock,
  runtimeBlockSaveBlockedReason,
} from '@/client/lilka/features/projects/harness/sections/agent-runtime-block-state';
import { BehaviorAgentCard, BehaviorField } from '@/client/lilka/features/projects/harness/sections/BehaviorAgentCard';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AGENT_RUNTIME_PROFILE_IDS, type AgentRuntimeProfileId, countRuntimeBehaviorOverrides } from '@/server/shared/types/agent-runtime-behavior';
import styles from './HarnessBehaviors.module.css';

const PROFILE_LABEL_KEYS: Record<AgentRuntimeProfileId, string> = {
  inherit: 'projects.behaviors.agentRuntime.profile.inherit',
  'generative-assistant': 'projects.behaviors.agentRuntime.profile.generative',
  'jev-operator': 'projects.behaviors.agentRuntime.profile.jev',
  'research-memory': 'projects.behaviors.agentRuntime.profile.research',
  'minimal-executor': 'projects.behaviors.agentRuntime.profile.minimal',
  custom: 'projects.behaviors.agentRuntime.profile.custom',
};

type AgentRuntimeEditorProps = {
  projectId: string;
  agent: AgentResponse;
  showHarnessLink?: boolean;
};

function behaviorPrompts(list: { key: string; prompts?: Record<string, string> }[] | undefined, key: string) {
  return list?.find((item) => item.key === key)?.prompts ?? {};
}

export function AgentRuntimeEditor({ projectId, agent, showHarnessLink = false }: AgentRuntimeEditorProps) {
  const utils = trpc.useUtils();
  const behaviorsQuery = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const effectiveQuery = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery({ agentId: agent.id, projectId }, { enabled: Boolean(projectId && agent.id) });
  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => {
      void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      void effectiveQuery.refetch();
    },
  });

  const savedProfile = (agent.runtimeProfile ?? 'inherit') as AgentRuntimeProfileId;
  const [profile, setProfile] = useState<AgentRuntimeProfileId>(savedProfile);
  const agentModelId = typeof agent.model?.id === 'string' ? agent.model.id : null;
  const projectController = useMemo(() => behaviorPrompts(behaviorsQuery.data, 'agent-controller'), [behaviorsQuery.data]);
  const projectTools = useMemo(() => behaviorPrompts(behaviorsQuery.data, 'tool-routing'), [behaviorsQuery.data]);

  const [blocks, setBlocks] = useState<AgentRuntimeBlockState>(() => ({
    controller: parseControllerBlock(projectController, savedProfile, agent.runtimeBehaviorOverrides, agentModelId),
    tools: parseToolsBlock(projectTools, savedProfile, agent.runtimeBehaviorOverrides, agentModelId),
  }));

  useEffect(() => {
    const p = (agent.runtimeProfile ?? 'inherit') as AgentRuntimeProfileId;
    setProfile(p);
    setBlocks({
      controller: parseControllerBlock(projectController, p, agent.runtimeBehaviorOverrides, agentModelId),
      tools: parseToolsBlock(projectTools, p, agent.runtimeBehaviorOverrides, agentModelId),
    });
  }, [agent.runtimeBehaviorOverrides, agent.runtimeProfile, agentModelId, projectController, projectTools]);

  useEffect(() => {
    if (profile === 'inherit' || profile === 'custom') return;
    setBlocks({
      controller: parseControllerBlock(projectController, profile, null, agentModelId),
      tools: parseToolsBlock(projectTools, profile, null, agentModelId),
    });
  }, [profile, projectController, projectTools, agentModelId]);

  const dirty = blockStateDirty(blocks, projectController, projectTools, profile, agent.runtimeBehaviorOverrides, savedProfile);
  const saveBlocked = runtimeBlockSaveBlockedReason(blocks);
  const projectControllerDisabled = behaviorsQuery.data?.find((item) => item.key === 'agent-controller')?.enabled === false;
  const readOnly = Boolean((agent as AgentResponse & { behaviorKey?: string | null }).behaviorKey);

  const save = () => {
    if (readOnly || saveBlocked) return;
    const overrides = buildOverridesFromBlocks(blocks, projectController, projectTools);
    const hasBlockOverrides = Object.keys(overrides).length > 0;
    let profileToSave: AgentRuntimeProfileId = profile;
    if (hasBlockOverrides) profileToSave = 'custom';
    else if (profile === 'inherit') profileToSave = 'inherit';
    else if (profile !== 'custom') profileToSave = profile;

    updateAgent.mutate({
      id: agent.id,
      runtimeProfile: profileToSave,
      runtimeBehaviorOverrides: hasBlockOverrides ? overrides : null,
    });
  };

  const resetAll = () => {
    updateAgent.mutate({ id: agent.id, runtimeProfile: 'inherit', runtimeBehaviorOverrides: null });
  };

  const resetController = () => {
    const next = buildOverridesFromBlocks({ ...blocks, controller: { ...blocks.controller, mode: 'inherit' } }, projectController, projectTools);
    delete next['agent-controller'];
    updateAgent.mutate({
      id: agent.id,
      runtimeProfile: Object.keys(next).length ? 'custom' : 'inherit',
      runtimeBehaviorOverrides: Object.keys(next).length ? next : null,
    });
  };

  const resetTools = () => {
    const next = buildOverridesFromBlocks({ ...blocks, tools: { ...blocks.tools, mode: 'inherit', deniedToolNames: '' } }, projectController, projectTools);
    delete next['tool-routing'];
    updateAgent.mutate({
      id: agent.id,
      runtimeProfile: Object.keys(next).length ? 'custom' : 'inherit',
      runtimeBehaviorOverrides: Object.keys(next).length ? next : null,
    });
  };

  const summary = effectiveQuery.data;
  const overrideCount = countRuntimeBehaviorOverrides(profile, agent.runtimeBehaviorOverrides);

  return (
    <BehaviorAgentCard name={agent.name} description={agent.description || uiText('console.no.description.583d8a')}>
      <div style={{ display: 'grid', gap: 14 }}>
        <BehaviorField label={uiText('projects.behaviors.agentRuntime.fieldProfile')} hint={uiText('projects.behaviors.agentRuntime.fieldProfileHelp')}>
          <select
            className="lk-select lk-control-compact"
            value={profile}
            disabled={readOnly}
            onChange={(event) => setProfile(event.target.value as AgentRuntimeProfileId)}
          >
            {AGENT_RUNTIME_PROFILE_IDS.map((id) => (
              <option key={id} value={id}>
                {uiText(PROFILE_LABEL_KEYS[id])}
              </option>
            ))}
          </select>
        </BehaviorField>

        <p style={{ margin: 0, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
          {uiText('projects.behaviors.agentRuntime.provenanceLine', {
            profile: uiText(PROFILE_LABEL_KEYS[profile]),
            count: overrideCount,
          })}
        </p>

        {readOnly ? (
          <p role="status" style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)' }}>
            {uiText('projects.behaviors.agentRuntime.readOnlyBehaviorKey')}
          </p>
        ) : null}
        {projectControllerDisabled ? (
          <p role="status" style={{ margin: 0, fontSize: 12, color: 'var(--lk-warning-fg, var(--lk-fg-2))' }}>
            {uiText('projects.behaviors.agentRuntime.warnControllerDisabled')}
          </p>
        ) : null}
        {saveBlocked === 'closed-needs-model' ? (
          <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--lk-danger-fg, #c53030)' }}>
            {uiText('projects.behaviors.agentRuntime.errClosedNeedsModel')}
          </p>
        ) : null}

        <fieldset disabled={readOnly} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: 'grid', gap: 14 }}>
          <AgentRuntimeControllerBlock
            projectId={projectId}
            state={blocks.controller}
            onChange={(controller) => {
              setProfile('custom');
              setBlocks((current) => ({ ...current, controller }));
            }}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm" onClick={resetController}>
              {uiText('projects.behaviors.agentRuntime.resetController')}
            </Button>
          </div>

          <AgentRuntimeToolsBlock
            projectId={projectId}
            state={blocks.tools}
            onChange={(tools) => {
              setProfile('custom');
              setBlocks((current) => ({ ...current, tools }));
            }}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm" onClick={resetTools}>
              {uiText('projects.behaviors.agentRuntime.resetTools')}
            </Button>
          </div>
        </fieldset>

        {summary ? (
          <div className={styles.runtimeSummaryGrid} role="list" aria-label={uiText('projects.behaviors.agentRuntime.summaryLabel')}>
            <SummaryRow label={uiText('projects.behaviors.agentRuntime.summaryController')} value={summary.controller} />
            <SummaryRow
              label={uiText('projects.behaviors.agentRuntime.summaryLoopEngine')}
              value={summary.loopEngine.kind === 'none' ? '—' : `${summary.loopEngine.kind}:${summary.loopEngine.ref ?? ''}`}
            />
            <SummaryRow
              label={uiText('projects.behaviors.agentRuntime.summaryToolEngine')}
              value={summary.toolRoutingEngine.kind === 'none' ? '—' : `${summary.toolRoutingEngine.kind}:${summary.toolRoutingEngine.ref ?? ''}`}
            />
            <SummaryRow
              label={uiText('projects.behaviors.agentRuntime.summaryTools')}
              value={
                summary.toolFilter?.denied?.length
                  ? uiText('projects.behaviors.agentRuntime.deniedCount', { count: summary.toolFilter.denied.length })
                  : uiText('projects.behaviors.agentRuntime.inheritSuffix')
              }
            />
          </div>
        ) : null}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Button variant="primary" size="sm" disabled={readOnly || !dirty || updateAgent.isPending || Boolean(saveBlocked)} onClick={save}>
            {updateAgent.isPending ? uiText('common.saving') : uiText('console.save.changes.3bbd53')}
          </Button>
          <Button variant="ghost" size="sm" disabled={updateAgent.isPending} onClick={resetAll}>
            {uiText('projects.behaviors.agentRuntime.resetInherit')}
          </Button>
          {showHarnessLink ? (
            <Button variant="ghost" size="sm" onClick={() => window.location.assign(`/projects/${projectId}/harness/settings/behaviors`)}>
              {uiText('projects.behaviors.agentRuntime.openHarnessRuntime')}
            </Button>
          ) : null}
        </div>
      </div>
    </BehaviorAgentCard>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.runtimeSummaryRow} role="listitem">
      <span className={styles.runtimeSummaryLabel}>{label}</span>
      <span className={styles.runtimeSummaryValue}>{value}</span>
    </div>
  );
}
