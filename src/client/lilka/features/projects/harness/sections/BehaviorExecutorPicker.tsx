import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

export type BehaviorExecutorKind = 'model' | 'acp';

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
  return agent.type === 'acp' || Boolean(agent.acpCommand) || Boolean(agent.acpProviderId);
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
    <div style={{ display: 'grid', gap: 10 }}>
      <label>
        {uiText('projects.activity.messages.model.a1b2c3')}
        <select
          aria-label={uiText('projects.activity.messages.model.a1b2c3')}
          style={inputStyle}
          value={executorKind}
          onChange={(event) => onExecutorKindChange(event.target.value === 'acp' ? 'acp' : 'model')}
        >
          <option value="model">LLM</option>
          <option value="acp">ACP</option>
        </select>
      </label>
      {executorKind === 'model' ? (
        <label>
          {uiText('projects.select.a.model.a1b2c4')}
          <select
            aria-label={uiText('projects.select.a.model.a1b2c4')}
            style={inputStyle}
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
        </label>
      ) : (
        <label>
          {uiText('components.acp.type.f4ac3b')}
          <select
            aria-label={uiText('components.acp.type.f4ac3b')}
            style={inputStyle}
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
        </label>
      )}
    </div>
  );
}
