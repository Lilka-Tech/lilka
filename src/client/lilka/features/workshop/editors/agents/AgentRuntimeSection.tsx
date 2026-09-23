import { useEffect, useState } from 'react';
import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { AgentRuntimeMatrix } from '@/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { DecisionGraphEditor } from './DecisionGraphEditor';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
};

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery({ agentId: agent.id, projectId }, { enabled: Boolean(agent.id && projectId) });
  const utils = trpc.useUtils();
  const [graph, setGraph] = useState<DecisionGraphV1 | null>(agent.decisionGraph ?? null);
  const [savedRevision, setSavedRevision] = useState(agent.decisionGraph?.revision ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  useEffect(() => {
    setGraph(agent.decisionGraph ?? null);
    setSavedRevision(agent.decisionGraph?.revision ?? null);
  }, [agent.decisionGraph]);
  const saveGraph = async () => {
    if (!graph) return;
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
      return;
    }
    try {
      const saved = await save.mutateAsync({ id: agent.id, decisionGraph: parsed.data });
      setSavedRevision(saved.decisionGraph?.revision ?? null);
      setGraph(saved.decisionGraph ?? null);
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'Could not save decision flow']);
    }
  };
  return (
    <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 920, margin: '0 auto', width: '100%', boxSizing: 'border-box', display: 'grid', gap: 16 }}>
      {graph ? (
        <section>
          <DecisionGraphEditor
            graph={graph}
            availableTools={runtime.data?.operations.flatMap((operation) => operation.capabilityScope.allowed) ?? undefined}
            onChange={(next) => {
              setGraph(next);
              setErrors([]);
            }}
            errors={errors}
          />
          <p>
            {uiText('decisionFlow.savedRevision', { revision: savedRevision ?? uiText('decisionFlow.none') })}
            {graph.revision !== savedRevision ? uiText('decisionFlow.unsavedChanges') : ''}
          </p>
          <button type="button" onClick={() => void saveGraph()} disabled={save.isPending || graph.revision === savedRevision}>
            {uiText('decisionFlow.save')}
          </button>
        </section>
      ) : (
        <p>{uiText('decisionFlow.unconfigured')}</p>
      )}
      {runtime.data ? (
        <AgentRuntimeMatrix
          operations={runtime.data.operations}
          effectivePolicyHash={runtime.data.effectivePolicyHash}
          decisionGraph={runtime.data.decisionGraph}
        />
      ) : null}
      <ScopedHookConfiguration owner={{ type: 'agent', id: agent.id }} inheritedScopes={projectId ? ['user', 'project'] : ['user']} />
    </div>
  );
}
