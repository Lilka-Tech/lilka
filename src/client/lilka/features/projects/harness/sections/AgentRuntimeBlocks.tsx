import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import type { ControllerBlockState, ToolsBlockState } from '@/client/lilka/features/projects/harness/sections/agent-runtime-block-state';
import { BehaviorField } from '@/client/lilka/features/projects/harness/sections/BehaviorAgentCard';
import { BehaviorExecutorSection } from '@/client/lilka/features/projects/harness/sections/BehaviorExecutorPicker';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './HarnessBehaviors.module.css';

type InheritToggleProps = {
  inherit: boolean;
  onChange: (inherit: boolean) => void;
  label: string;
};

function InheritToggle({ inherit, onChange, label }: InheritToggleProps) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
      <input type="checkbox" checked={inherit} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
      {inherit ? <span className={styles.runtimeChipMuted}>{uiText('projects.behaviors.agentRuntime.inheritSuffix')}</span> : null}
    </label>
  );
}

export function AgentRuntimeControllerBlock({
  projectId,
  state,
  onChange,
}: {
  projectId: string;
  state: ControllerBlockState;
  onChange: (next: ControllerBlockState) => void;
}) {
  const decisionsQuery = trpc.agentRouter.queryDecisionModels.useQuery(undefined);
  const closed = state.controllerMode === 'closed';
  const set = (patch: Partial<ControllerBlockState>) => onChange({ ...state, ...patch });

  return (
    <section className={styles.runtimeSummaryGrid} aria-labelledby="agent-runtime-controller-heading">
      <h3 id="agent-runtime-controller-heading" style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>
        {uiText('projects.behaviors.agentRuntime.blockController')}
      </h3>
      <InheritToggle
        inherit={state.mode === 'inherit'}
        label={uiText('projects.behaviors.agentRuntime.inheritProject')}
        onChange={(inherit) => set({ mode: inherit ? 'inherit' : 'explicit' })}
      />
      {state.mode === 'explicit' ? (
        <>
          <BehaviorField label={uiText('projects.runtimeContext.controllerMode')}>
            <select
              className="lk-select lk-control-compact"
              style={inputStyle}
              value={closed ? 'closed' : 'generative'}
              onChange={(event) => set({ controllerMode: event.target.value === 'closed' ? 'closed' : 'generative' })}
            >
              <option value="generative">{uiText('projects.runtimeContext.controller.generative')}</option>
              <option value="closed">{uiText('projects.runtimeContext.controller.closed')}</option>
            </select>
          </BehaviorField>
          {closed ? (
            <>
              <BehaviorField label={uiText('projects.runtimeContext.decisionEngine')}>
                <select
                  className="lk-select lk-control-compact"
                  style={inputStyle}
                  value={state.decisionModelId}
                  onChange={(event) => set({ decisionModelId: event.target.value })}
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
              <BehaviorField label={uiText('projects.runtimeContext.closedEscalationMode')}>
                <select
                  className="lk-select lk-control-compact"
                  style={inputStyle}
                  value={state.closedEscalationMode}
                  onChange={(event) => set({ closedEscalationMode: event.target.value === 'generation' ? 'generation' : 'none' })}
                >
                  <option value="none">{uiText('projects.runtimeContext.closedEscalation.none')}</option>
                  <option value="generation">{uiText('projects.runtimeContext.closedEscalation.generation')}</option>
                </select>
              </BehaviorField>
            </>
          ) : (
            <BehaviorExecutorSection
              projectId={projectId}
              prompts={{
                executorKind: state.executorKind,
                modelId: state.modelId,
                decisionModelId: state.decisionModelId,
              }}
              onChange={(prompts) =>
                set({
                  executorKind: prompts.executorKind === 'decision' ? 'decision' : 'model',
                  modelId: prompts.modelId ?? '',
                  decisionModelId: prompts.decisionModelId ?? '',
                })
              }
            />
          )}
        </>
      ) : null}
    </section>
  );
}

export function AgentRuntimeToolsBlock({
  projectId,
  state,
  onChange,
}: {
  projectId: string;
  state: ToolsBlockState;
  onChange: (next: ToolsBlockState) => void;
}) {
  const decisionsQuery = trpc.agentRouter.queryDecisionModels.useQuery(undefined);
  const set = (patch: Partial<ToolsBlockState>) => onChange({ ...state, ...patch });

  return (
    <section className={styles.runtimeSummaryGrid} aria-labelledby="agent-runtime-tools-heading">
      <h3 id="agent-runtime-tools-heading" style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>
        {uiText('projects.behaviors.agentRuntime.blockTools')}
      </h3>
      <InheritToggle
        inherit={state.mode === 'inherit'}
        label={uiText('projects.behaviors.agentRuntime.inheritProject')}
        onChange={(inherit) => set({ mode: inherit ? 'inherit' : 'explicit' })}
      />
      {state.mode === 'explicit' ? (
        <>
          <BehaviorField label={uiText('projects.runtimeContext.toolRoutingEngineKind')}>
            <select
              className="lk-select lk-control-compact"
              style={inputStyle}
              value={state.executorKind === 'decision' ? 'decision' : 'model'}
              onChange={(event) => set({ executorKind: event.target.value === 'decision' ? 'decision' : 'model' })}
            >
              <option value="model">{uiText('projects.behavior.executor.llm.a1c021')}</option>
              <option value="decision">{uiText('projects.runtimeContext.decisionEngine')}</option>
            </select>
          </BehaviorField>
          {state.executorKind === 'decision' ? (
            <BehaviorField label={uiText('projects.runtimeContext.decisionEngine')}>
              <select
                className="lk-select lk-control-compact"
                style={inputStyle}
                value={state.decisionModelId}
                onChange={(event) => set({ decisionModelId: event.target.value })}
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
            <BehaviorExecutorSection
              projectId={projectId}
              prompts={{ executorKind: 'model', modelId: state.modelId }}
              onChange={(prompts) => set({ modelId: prompts.modelId ?? '' })}
            />
          )}
        </>
      ) : null}
      <BehaviorField label={uiText('projects.runtimeContext.deniedToolNames')} hint={uiText('projects.behaviors.agentRuntime.denyDeltaHint')}>
        <textarea
          className="lk-textarea lk-control-compact"
          style={{ ...inputStyle, minHeight: 72, resize: 'vertical' }}
          value={state.deniedToolNames}
          onChange={(event) => set({ deniedToolNames: event.target.value })}
        />
      </BehaviorField>
    </section>
  );
}
