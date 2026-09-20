import type { CSSProperties } from 'react';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { BehaviorField } from '@/client/lilka/features/projects/harness/sections/BehaviorAgentCard';
import { BehaviorExecutorSection } from '@/client/lilka/features/projects/harness/sections/BehaviorExecutorPicker';
import { CognitiveRouteLimitsPanel } from '@/client/lilka/features/projects/harness/sections/CognitiveRouteLimitsPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { RuntimeContextBehaviorKey } from '@/server/shared/types/runtime-context-behavior';

type RuntimeContextBehaviorPanelProps = {
  behaviorKey: RuntimeContextBehaviorKey;
  projectId: string;
  prompts: Record<string, string>;
  onChange: (prompts: Record<string, string>) => void;
};

const hint: CSSProperties = { margin: 0, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)' };

function SelectionFallbackField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <BehaviorField label={label}>
      <select aria-label={label} className="lk-select lk-control-compact" style={inputStyle} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="retrieval_order">{uiText('projects.runtimeContext.fallback.retrievalOrder')}</option>
        <option value="skip">{uiText('projects.runtimeContext.fallback.skip')}</option>
        <option value="error">{uiText('projects.runtimeContext.fallback.error')}</option>
      </select>
    </BehaviorField>
  );
}

export function RuntimeContextBehaviorPanel({ behaviorKey, projectId, prompts, onChange }: RuntimeContextBehaviorPanelProps) {
  const decisionsQuery = trpc.agentRouter.queryDecisionModels.useQuery(undefined, {
    enabled: behaviorKey === 'agent-controller' || behaviorKey === 'workflow-transition' || behaviorKey === 'tool-routing',
  });
  const set = (key: string, value: string) => onChange({ ...prompts, [key]: value });
  const toggle = (key: string, on: boolean) => set(key, on ? 'true' : 'false');
  const closed = prompts.controllerMode === 'closed';

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <p style={hint}>{uiText(`projects.runtimeContext.${behaviorKey}.help`)}</p>
      {behaviorKey === 'agent-controller' ? (
        <>
          <BehaviorField label={uiText('projects.runtimeContext.controllerMode')}>
            <select
              aria-label={uiText('projects.runtimeContext.controllerMode')}
              className="lk-select lk-control-compact"
              style={inputStyle}
              value={closed ? 'closed' : 'generative'}
              onChange={(event) => set('controllerMode', event.target.value === 'closed' ? 'closed' : 'generative')}
            >
              <option value="generative">{uiText('projects.runtimeContext.controller.generative')}</option>
              <option value="closed">{uiText('projects.runtimeContext.controller.closed')}</option>
            </select>
          </BehaviorField>
          {closed ? (
            <>
              <BehaviorField label={uiText('projects.runtimeContext.decisionEngine')}>
                <select
                  aria-label={uiText('projects.runtimeContext.decisionEngine')}
                  className="lk-select lk-control-compact"
                  style={inputStyle}
                  value={prompts.decisionModelId ?? ''}
                  onChange={(event) => set('decisionModelId', event.target.value)}
                >
                  <option value="">{uiText('projects.select.a.model.a1b2c4')}</option>
                  {((decisionsQuery.data ?? []) as Array<{ id: string; name: string }>).map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </select>
              </BehaviorField>
              <BehaviorField label={uiText('projects.runtimeContext.closedEscalationMode')}>
                <select
                  aria-label={uiText('projects.runtimeContext.closedEscalationMode')}
                  className="lk-select lk-control-compact"
                  style={inputStyle}
                  value={prompts.closedEscalationMode ?? 'none'}
                  onChange={(event) => set('closedEscalationMode', event.target.value)}
                >
                  <option value="none">{uiText('projects.runtimeContext.closedEscalation.none')}</option>
                  <option value="generation">{uiText('projects.runtimeContext.closedEscalation.generation')}</option>
                </select>
              </BehaviorField>
              {prompts.closedEscalationMode === 'generation' ? <p style={hint}>{uiText('projects.runtimeContext.closedEscalationHelp')}</p> : null}
            </>
          ) : (
            <BehaviorExecutorSection projectId={projectId} prompts={prompts} onChange={onChange} />
          )}
        </>
      ) : behaviorKey === 'workflow-transition' ? (
        <>
          <BehaviorField label={uiText('projects.runtimeContext.workflowEngineKind')}>
            <select
              aria-label={uiText('projects.runtimeContext.workflowEngineKind')}
              className="lk-select lk-control-compact"
              style={inputStyle}
              value={prompts.executorKind === 'decision' ? 'decision' : 'model'}
              onChange={(event) => set('executorKind', event.target.value === 'decision' ? 'decision' : 'model')}
            >
              <option value="model">{uiText('projects.behavior.executor.llm.a1c021')}</option>
              <option value="decision">{uiText('projects.runtimeContext.decisionEngine')}</option>
            </select>
          </BehaviorField>
          {prompts.executorKind === 'decision' ? (
            <BehaviorField label={uiText('projects.runtimeContext.decisionEngine')}>
              <select
                aria-label={uiText('projects.runtimeContext.decisionEngine')}
                className="lk-select lk-control-compact"
                style={inputStyle}
                value={prompts.decisionModelId ?? ''}
                onChange={(event) => set('decisionModelId', event.target.value)}
              >
                <option value="">{uiText('projects.select.a.model.a1b2c4')}</option>
                {((decisionsQuery.data ?? []) as Array<{ id: string; name: string }>).map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </BehaviorField>
          ) : (
            <BehaviorExecutorSection projectId={projectId} prompts={prompts} onChange={onChange} />
          )}
        </>
      ) : behaviorKey === 'tool-routing' ? (
        <>
          <BehaviorField label={uiText('projects.runtimeContext.toolRoutingEngineKind')}>
            <select
              aria-label={uiText('projects.runtimeContext.toolRoutingEngineKind')}
              className="lk-select lk-control-compact"
              style={inputStyle}
              value={prompts.executorKind === 'decision' ? 'decision' : 'model'}
              onChange={(event) => set('executorKind', event.target.value === 'decision' ? 'decision' : 'model')}
            >
              <option value="model">{uiText('projects.behavior.executor.llm.a1c021')}</option>
              <option value="decision">{uiText('projects.runtimeContext.decisionEngine')}</option>
            </select>
          </BehaviorField>
          {prompts.executorKind === 'decision' ? (
            <BehaviorField label={uiText('projects.runtimeContext.decisionEngine')}>
              <select
                aria-label={uiText('projects.runtimeContext.decisionEngine')}
                className="lk-select lk-control-compact"
                style={inputStyle}
                value={prompts.decisionModelId ?? ''}
                onChange={(event) => set('decisionModelId', event.target.value)}
              >
                <option value="">{uiText('projects.select.a.model.a1b2c4')}</option>
                <option value="@jev">{uiText('projects.runtimeContext.jevDecisionOption')}</option>
                {((decisionsQuery.data ?? []) as Array<{ id: string; name: string }>).map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </BehaviorField>
          ) : (
            <BehaviorExecutorSection projectId={projectId} prompts={prompts} onChange={onChange} />
          )}
          <BehaviorField label={uiText('projects.runtimeContext.deniedToolNames')}>
            <textarea
              aria-label={uiText('projects.runtimeContext.deniedToolNames')}
              style={{ ...inputStyle, minHeight: 72, resize: 'vertical' }}
              value={prompts.deniedToolNames ?? ''}
              placeholder={uiText('projects.runtimeContext.deniedToolNamesHint')}
              onChange={(event) => set('deniedToolNames', event.target.value)}
            />
          </BehaviorField>
          <BehaviorField label={uiText('projects.runtimeContext.allowedToolNames')}>
            <textarea
              aria-label={uiText('projects.runtimeContext.allowedToolNames')}
              style={{ ...inputStyle, minHeight: 72, resize: 'vertical' }}
              value={prompts.allowedToolNames ?? ''}
              placeholder={uiText('projects.runtimeContext.allowedToolNamesHint')}
              onChange={(event) => set('allowedToolNames', event.target.value)}
            />
          </BehaviorField>
        </>
      ) : (
        <BehaviorExecutorSection projectId={projectId} prompts={prompts} onChange={onChange} />
      )}
      {behaviorKey === 'subagent-delegation'
        ? (['maxCalls', 'maxConcurrent', 'maxDepth'] as const).map((key) => (
            <BehaviorField key={key} label={uiText(`projects.runtimeContext.${key}`)}>
              <input
                aria-label={uiText(`projects.runtimeContext.${key}`)}
                type="number"
                min={key === 'maxCalls' ? 0 : 1}
                max={key === 'maxCalls' ? 100 : 16}
                style={inputStyle}
                value={prompts[key] ?? '3'}
                onChange={(event) => set(key, event.target.value)}
              />
            </BehaviorField>
          ))
        : null}
      {behaviorKey === 'memory-context' ? (
        <>
          <Toggle on={prompts.retrieval !== 'false'} label={uiText('projects.runtimeContext.retrieveMemory')} onChange={(on) => toggle('retrieval', on)} />
          <fieldset style={{ border: '1px solid var(--lk-border)', borderRadius: 6, padding: '8px 10px' }}>
            <legend style={{ fontSize: 12, padding: '0 4px' }}>{uiText('projects.runtimeContext.memoryScopes')}</legend>
            <Toggle
              on={(prompts.scopes ?? 'user,project').includes('user')}
              label={uiText('projects.runtimeContext.scopeUser')}
              onChange={(on) => {
                const parts = new Set(
                  (prompts.scopes ?? 'user,project')
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean),
                );
                if (on) parts.add('user');
                else parts.delete('user');
                set('scopes', [...parts].join(',') || 'project');
              }}
            />
            <Toggle
              on={(prompts.scopes ?? 'user,project').includes('project')}
              label={uiText('projects.runtimeContext.scopeProject')}
              onChange={(on) => {
                const parts = new Set(
                  (prompts.scopes ?? 'user,project')
                    .split(',')
                    .map((item) => item.trim())
                    .filter(Boolean),
                );
                if (on) parts.add('project');
                else parts.delete('project');
                set('scopes', [...parts].join(',') || 'user');
              }}
            />
          </fieldset>
          <BehaviorField label={uiText('projects.runtimeContext.memoryLimit')}>
            <input
              aria-label={uiText('projects.runtimeContext.memoryLimit')}
              type="number"
              min={0}
              max={100}
              style={inputStyle}
              value={prompts.maxResults ?? '6'}
              onChange={(event) => set('maxResults', event.target.value)}
            />
          </BehaviorField>
          <SelectionFallbackField
            label={uiText('projects.runtimeContext.memoryFallback')}
            value={prompts.selectionFallback ?? 'retrieval_order'}
            onChange={(value) => set('selectionFallback', value)}
          />
          <BehaviorField label={uiText('projects.runtimeContext.memoryWrites')}>
            <select
              aria-label={uiText('projects.runtimeContext.memoryWrites')}
              style={inputStyle}
              value={prompts.writeMode ?? 'tools'}
              onChange={(event) => set('writeMode', event.target.value)}
            >
              <option value="tools">{uiText('projects.runtimeContext.writeMode.tools')}</option>
              <option value="disabled">{uiText('projects.runtimeContext.writeMode.disabled')}</option>
            </select>
          </BehaviorField>
        </>
      ) : null}
      {behaviorKey === 'knowledge-context' ? (
        <>
          <Toggle on={prompts.retrieval !== 'false'} label={uiText('projects.runtimeContext.retrieveKnowledge')} onChange={(on) => toggle('retrieval', on)} />
          <SelectionFallbackField
            label={uiText('projects.runtimeContext.knowledgeFallback')}
            value={prompts.selectionFallback ?? 'retrieval_order'}
            onChange={(value) => set('selectionFallback', value)}
          />
        </>
      ) : null}
      {behaviorKey !== 'memory-context' && behaviorKey !== 'knowledge-context' ? (
        <CognitiveRouteLimitsPanel
          prompts={prompts}
          onChange={onChange}
          allowEscalation={
            !(behaviorKey === 'agent-controller' && closed) &&
            !['context-filter', 'memory-write-tool', 'subagent-delegation', 'workflow-transition'].includes(behaviorKey)
          }
        />
      ) : (
        <CognitiveRouteLimitsPanel prompts={prompts} onChange={onChange} allowEscalation={false} />
      )}
    </div>
  );
}
