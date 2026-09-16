import type { CSSProperties } from 'react';
import { BehaviorField } from '@/client/lilka/features/projects/harness/sections/BehaviorAgentCard';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

export type BehaviorExecutorKind = 'model' | 'acp';

const hintStyle: CSSProperties = { margin: 0, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)' };

export function resolveBehaviorExecutorKind(prompts: Record<string, string>): BehaviorExecutorKind {
  if (prompts.executorKind === 'acp') return 'acp';
  if (prompts.executorKind === 'model') return 'model';
  if (prompts.agentId?.trim() && !prompts.modelId?.trim()) return 'acp';
  return 'model';
}

export function behaviorExecutorPromptFields(prompts: Record<string, string>): Record<string, string> {
  const executorKind = resolveBehaviorExecutorKind(prompts);
  const fields: Record<string, string> = { executorKind };
  if (executorKind === 'acp' && prompts.agentId?.trim()) fields.agentId = prompts.agentId.trim();
  if (executorKind === 'model' && prompts.modelId?.trim()) fields.modelId = prompts.modelId.trim();
  return fields;
}

/**
 * True only when the selected executor has its required target: an LLM model for
 * "model" kind, or an ACP agent for "acp" kind. Used to block saving an
 * agent-generated behavior that is not fully configured.
 */
export function isBehaviorExecutorConfigured(prompts: Record<string, string>): boolean {
  const executorKind = resolveBehaviorExecutorKind(prompts);
  return executorKind === 'acp' ? Boolean(prompts.agentId?.trim()) : Boolean(prompts.modelId?.trim());
}

type BehaviorExecutorPickerProps = {
  projectId: string;
  executorKind: BehaviorExecutorKind;
  modelId: string;
  agentId: string;
  onExecutorKindChange: (kind: BehaviorExecutorKind) => void;
  onModelIdChange: (modelId: string) => void;
  onAgentIdChange: (agentId: string) => void;
};

function isAcpAgent(agent: AgentResponse): boolean {
  return agent.type === 'acp' || Boolean(agent.acpCommand) || Boolean(agent.acpProvider);
}

export function BehaviorExecutorPicker({
  projectId,
  executorKind,
  modelId,
  agentId,
  onExecutorKindChange,
  onModelIdChange,
  onAgentIdChange,
}: BehaviorExecutorPickerProps) {
  const modelsQuery = trpc.modelRouter.queryModels.useQuery(undefined, { enabled: Boolean(projectId) });
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const acpAgents = (agentsQuery.data ?? []).filter((agent) => isAcpAgent(agent as AgentResponse));

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <BehaviorField label={uiText('projects.behavior.executor.kind.a1c020')}>
        <select
          className="lk-select lk-control-compact"
          aria-label={uiText('projects.behavior.executor.kind.a1c020')}
          value={executorKind}
          onChange={(event) => onExecutorKindChange(event.target.value === 'acp' ? 'acp' : 'model')}
        >
          <option value="model">{uiText('projects.behavior.executor.llm.a1c021')}</option>
          <option value="acp">{uiText('projects.behavior.executor.acp.a1c022')}</option>
        </select>
      </BehaviorField>
      {executorKind === 'model' ? (
        <BehaviorField label={uiText('projects.behavior.executor.model.a1c023')}>
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('projects.behavior.executor.model.a1c023')}
            value={modelId}
            onChange={(event) => onModelIdChange(event.target.value)}
          >
            <option value="">{uiText('projects.select.a.model.a1b2c4')}</option>
            {((modelsQuery.data ?? []) as Array<{ id: string; name: string }>).map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
              </option>
            ))}
          </select>
        </BehaviorField>
      ) : (
        <BehaviorField label={uiText('projects.behavior.executor.agent.a1c024')}>
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('projects.behavior.executor.agent.a1c024')}
            value={agentId}
            onChange={(event) => onAgentIdChange(event.target.value)}
          >
            <option value="">{uiText('console.select.an.agent.203cc6')}</option>
            {acpAgents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </BehaviorField>
      )}
    </div>
  );
}

type BehaviorExecutorSectionProps = {
  projectId: string;
  prompts: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
};

export function BehaviorExecutorSection({ projectId, prompts, onChange }: BehaviorExecutorSectionProps) {
  const executorKind = resolveBehaviorExecutorKind(prompts);
  return (
    <>
      <BehaviorExecutorPicker
        projectId={projectId}
        executorKind={executorKind}
        modelId={prompts.modelId ?? ''}
        agentId={prompts.agentId ?? ''}
        onExecutorKindChange={(kind) =>
          onChange({
            ...prompts,
            executorKind: kind,
            ...(kind === 'model' ? { agentId: '' } : { modelId: '' }),
          })
        }
        onModelIdChange={(modelId) => onChange({ ...prompts, executorKind: 'model', modelId, agentId: '' })}
        onAgentIdChange={(agentId) => onChange({ ...prompts, executorKind: 'acp', agentId, modelId: '' })}
      />
      <p style={hintStyle}>{uiText('projects.behavior.executor.hint.a1c025')}</p>
    </>
  );
}
