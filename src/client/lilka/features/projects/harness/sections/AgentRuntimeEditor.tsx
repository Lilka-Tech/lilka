import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { AgentRuntimeOperationPreview } from '@/client/lilka/features/projects/components/AgentRuntimeOperationPreview';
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

type RuntimeOperation = {
  operation: string;
  controller: 'closed' | 'generative';
  engine: {
    kind: 'model' | 'decision' | 'acp';
    ref: string;
    name: string;
    capabilities: string[];
  } | null;
  questionKind: 'choice' | 'score' | 'noul' | null;
  fallbackOn: string[];
  onUnsupported: 'error' | 'skip' | null;
  source: 'agent' | 'project_default' | 'project_restriction' | null;
  capabilityScope: {
    denyAll?: boolean;
    allowed: string[];
    denied: string[];
    dynamicCatalog: true;
  };
  argumentCoverage: {
    status: 'dynamic' | 'not_applicable';
    sources: string[];
    capabilities?: unknown[];
  };
  contract?: unknown;
  contractReason?: string;
  materialization?: unknown[];
  executionLimits?: unknown;
  completionProbabilityThreshold?: number;
  limits: {
    timeoutMs: number | null;
    maxRetries: number | null;
    minConfidence: number | null;
  };
  status: 'compatible' | 'unavailable' | 'incompatible' | 'unconfigured';
  diagnostics: Array<{ code: string; message: string }>;
};

function behaviorPrompts(list: { key: string; prompts?: Record<string, string> }[] | undefined, key: string) {
  return list?.find((item) => item.key === key)?.prompts ?? {};
}

function savedRuntimeProfile(profile: AgentRuntimeProfileId, hasOverrides: boolean): AgentRuntimeProfileId {
  if (hasOverrides) return 'custom';
  return profile;
}

export function AgentRuntimeEditor({ projectId, agent, showHarnessLink = false }: AgentRuntimeEditorProps) {
  const utils = trpc.useUtils();
  const [inspectionPrompt, setInspectionPrompt] = useState('');
  const behaviorsQuery = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const effectiveQuery = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery(
    { agentId: agent.id, projectId, userPrompt: inspectionPrompt },
    { enabled: Boolean(projectId && agent.id) },
  );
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
    updateAgent.mutate({
      id: agent.id,
      runtimeProfile: savedRuntimeProfile(profile, hasBlockOverrides),
      runtimeBehaviorOverrides: hasBlockOverrides ? overrides : null,
    });
  };

  const resetAll = () => {
    updateAgent.mutate({
      id: agent.id,
      runtimeProfile: 'inherit',
      runtimeBehaviorOverrides: null,
    });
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
    const next = buildOverridesFromBlocks(
      {
        ...blocks,
        tools: { ...blocks.tools, mode: 'inherit', deniedToolNames: '' },
      },
      projectController,
      projectTools,
    );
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

        <RuntimeEditorNotices readOnly={readOnly} projectControllerDisabled={projectControllerDisabled} saveBlocked={saveBlocked} />

        <fieldset
          disabled={readOnly}
          style={{
            border: 0,
            margin: 0,
            padding: 0,
            minWidth: 0,
            display: 'grid',
            gap: 14,
          }}
        >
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

        <label>
          {uiText('operational.requestToInspect')}
          <input
            value={inspectionPrompt}
            onChange={(event) => setInspectionPrompt(event.target.value)}
            placeholder={uiText('operational.requestPlaceholder')}
          />
        </label>
        <RuntimeSummary summary={summary} error={updateAgent.error?.message} />
        <RuntimeEditorActions
          projectId={projectId}
          readOnly={readOnly}
          dirty={dirty}
          pending={updateAgent.isPending}
          saveBlocked={Boolean(saveBlocked)}
          showHarnessLink={showHarnessLink}
          onSave={save}
          onReset={resetAll}
        />
      </div>
    </BehaviorAgentCard>
  );
}

function RuntimeEditorNotices({
  readOnly,
  projectControllerDisabled,
  saveBlocked,
}: {
  readOnly: boolean;
  projectControllerDisabled: boolean;
  saveBlocked: string | null | undefined;
}) {
  return (
    <>
      {readOnly ? (
        <p role="status" style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)' }}>
          {uiText('projects.behaviors.agentRuntime.readOnlyBehaviorKey')}
        </p>
      ) : null}
      {projectControllerDisabled ? (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: 12,
            color: 'var(--lk-warning-fg, var(--lk-fg-2))',
          }}
        >
          {uiText('projects.behaviors.agentRuntime.warnControllerDisabled')}
        </p>
      ) : null}
      {saveBlocked === 'closed-needs-model' ? (
        <p
          role="alert"
          style={{
            margin: 0,
            fontSize: 12,
            color: 'var(--lk-danger-fg, #c53030)',
          }}
        >
          {uiText('projects.behaviors.agentRuntime.errClosedNeedsModel')}
        </p>
      ) : null}
    </>
  );
}

function RuntimeSummary({ summary, error }: { summary: { operations: RuntimeOperation[]; effectivePolicyHash: string } | undefined; error?: string }) {
  return (
    <>
      {error ? <p role="alert">{error}</p> : null}
      {summary ? <AgentRuntimeMatrix operations={summary.operations} effectivePolicyHash={summary.effectivePolicyHash} /> : null}
    </>
  );
}

function RuntimeEditorActions({
  projectId,
  readOnly,
  dirty,
  pending,
  saveBlocked,
  showHarnessLink,
  onSave,
  onReset,
}: {
  projectId: string;
  readOnly: boolean;
  dirty: boolean;
  pending: boolean;
  saveBlocked: boolean;
  showHarnessLink: boolean;
  onSave: () => void;
  onReset: () => void;
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      <Button variant="primary" size="sm" disabled={readOnly || !dirty || pending || saveBlocked} onClick={onSave}>
        {pending ? uiText('common.saving') : uiText('console.save.changes.3bbd53')}
      </Button>
      <Button variant="ghost" size="sm" disabled={pending} onClick={onReset}>
        {uiText('projects.behaviors.agentRuntime.resetInherit')}
      </Button>
      {showHarnessLink ? (
        <Button variant="ghost" size="sm" onClick={() => window.location.assign(`/projects/${projectId}/harness/settings/behaviors`)}>
          {uiText('projects.behaviors.agentRuntime.openHarnessRuntime')}
        </Button>
      ) : null}
    </div>
  );
}

export function AgentRuntimeMatrix({ operations, effectivePolicyHash }: { operations: RuntimeOperation[]; effectivePolicyHash: string }) {
  return (
    <section className={styles.runtimeMatrix} aria-label={uiText('projects.behaviors.agentRuntime.summaryLabel')}>
      <header className={styles.runtimeMatrixHeader}>
        <strong>{uiText('agents.cognitive.operations')}</strong>
        <code title={effectivePolicyHash}>{effectivePolicyHash.slice(0, 12)}</code>
      </header>
      <table className={styles.runtimeMatrixTable} {...{ role: 'table' }} aria-label={uiText('projects.behaviors.agentRuntime.summaryLabel')}>
        <tbody>
          {operations.map((operation) => (
            <RuntimeOperationRow key={operation.operation} operation={operation} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function capabilityScopeText(operation: RuntimeOperation): string {
  if (operation.capabilityScope.denyAll) return 'All capabilities denied';
  if (operation.capabilityScope.allowed.length) return `${operation.capabilityScope.allowed.length} allowed`;
  if (operation.capabilityScope.denied.length) return `${operation.capabilityScope.denied.length} denied`;
  return 'dynamic catalog';
}

function limitsText(operation: RuntimeOperation): string {
  return [
    operation.limits.timeoutMs === null ? null : `${operation.limits.timeoutMs} ms`,
    operation.limits.maxRetries === null ? null : `${operation.limits.maxRetries} retries`,
    operation.limits.minConfidence === null ? null : `min ${operation.limits.minConfidence}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

type CapabilityCoverage = {
  capability: { id: string };
  requiredFields: Array<{ name: string; status: string; source: string }>;
};

function ArgumentCoverage({ coverage }: { coverage: RuntimeOperation['argumentCoverage'] }) {
  if (coverage.status !== 'dynamic') return <>—</>;
  const capabilities = (coverage.capabilities ?? []) as CapabilityCoverage[];
  return (
    <>
      {capabilities.length} {uiText('components.capabilities.a4a9d4')} · {coverage.sources.join(', ') || 'no resolved arguments'}
      {capabilities.length ? (
        <details>
          <summary>{uiText('operational.argumentCoverage')}</summary>
          <ul>
            {capabilities.map((capability) => (
              <li key={capability.capability.id}>
                {capability.capability.id}:{' '}
                {capability.requiredFields.map((field) => `${field.name} — ${field.status} (${field.source})`).join('; ') || 'no required arguments'}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function RuntimeOperationRow({ operation }: { operation: RuntimeOperation }) {
  const limits = limitsText(operation);
  const choiceContract = operation.questionKind === 'choice' ? choiceContractSummary(operation.contract) : null;
  const stepLimit = (operation.executionLimits as { maxSteps?: unknown } | undefined)?.maxSteps;
  const advisors = operation.capabilityScope.allowed.filter((name) => name.startsWith('advisor:'));
  return (
    /* biome-ignore lint/a11y/noRedundantRoles: explicit row role is required by the accessibility contract */
    <tr role="row">
      {/* biome-ignore lint/a11y/noRedundantRoles: explicit cell role is required by the accessibility contract */}
      <td role="cell">
        <div className={styles.runtimeMatrixRow} data-status={operation.status}>
          <div className={styles.runtimeOperationIdentity}>
            <strong>{operation.operation}</strong>
            <span>{operation.controller}</span>
          </div>
          <div className={styles.runtimeOperationEngine}>
            <span className={styles.runtimeOperationEngineName}>{operation.engine?.name ?? 'No engine'}</span>
            <span className={styles.runtimeOperationBadges}>
              {operation.engine ? <span>{operation.engine.kind}</span> : null}
              {operation.questionKind ? <span>{operation.questionKind}</span> : null}
              <span>{operation.status}</span>
            </span>
          </div>
          <dl className={styles.runtimeOperationDetails}>
            <div>
              <dt>{uiText('operational.fallback')}</dt>
              <dd>{operation.fallbackOn.join(', ') || operation.onUnsupported || '—'}</dd>
            </div>
            <div>
              <dt>{uiText('operational.source')}</dt>
              <dd>{operation.source ?? '—'}</dd>
            </div>
            <div>
              <dt>{uiText('operational.scope')}</dt>
              <dd>{capabilityScopeText(operation)}</dd>
            </div>
            <div>
              <dt>{uiText('operational.arguments')}</dt>
              <dd>
                <ArgumentCoverage coverage={operation.argumentCoverage} />
              </dd>
            </div>
            <div>
              <dt>{uiText('operational.limits')}</dt>
              <dd>
                {[limits, typeof stepLimit === 'number' ? uiText('projects.behaviors.agentRuntime.steps', { count: stepLimit }) : '']
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </dd>
            </div>
            {choiceContract ? (
              <>
                <div>
                  <dt>{uiText('projects.behaviors.agentRuntime.authorizedTools')}</dt>
                  <dd>{operation.capabilityScope.allowed.join(', ') || uiText('projects.behaviors.agentRuntime.none')}</dd>
                </div>
                <div>
                  <dt>{uiText('projects.behaviors.agentRuntime.directToolResult')}</dt>
                  <dd>
                    {choiceContract.terminal.includes('send_tool_result')
                      ? uiText('projects.behaviors.agentRuntime.available')
                      : uiText('projects.behaviors.agentRuntime.unavailable')}
                  </dd>
                </div>
                <div>
                  <dt>{uiText('projects.behaviors.agentRuntime.delegationPath')}</dt>
                  <dd>{advisors.join(', ') || uiText('projects.behaviors.agentRuntime.none')}</dd>
                </div>
                <div>
                  <dt>{uiText('projects.behaviors.agentRuntime.defaultResponses')}</dt>
                  <dd>{choiceContract.defaults.join(', ') || uiText('projects.behaviors.agentRuntime.none')}</dd>
                </div>
              </>
            ) : null}
          </dl>
          {operation.diagnostics.map((diagnostic) => (
            <p className={styles.runtimeOperationDiagnostic} role="alert" key={`${operation.operation}:${diagnostic.code}`}>
              <strong>{operation.operation}</strong>: {diagnostic.message}
            </p>
          ))}
          <AgentRuntimeOperationPreview operation={operation} />
        </div>
      </td>
    </tr>
  );
}

function choiceContractSummary(contract: unknown): { terminal: string[]; defaults: string[] } {
  const neutral = (contract as { providerNeutral?: { terminal?: unknown; defaults?: unknown } } | null)?.providerNeutral;
  return {
    terminal: Array.isArray(neutral?.terminal) ? neutral.terminal.filter((value): value is string => typeof value === 'string') : [],
    defaults: Array.isArray(neutral?.defaults)
      ? neutral.defaults.flatMap((value) => (value && typeof value === 'object' && 'label' in value && typeof value.label === 'string' ? [value.label] : []))
      : [],
  };
}
