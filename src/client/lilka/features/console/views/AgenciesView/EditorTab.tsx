import type { CSSProperties } from 'react';
import { useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { AgencyDagView } from './DagView';
import { Text } from '@/client/lilka/components/ui/text';

const rootStyle: CSSProperties = { flex: 1, height: '100%', display: 'flex', minHeight: 0, minWidth: 0, width: '100%', background: 'var(--lk-bg)' };

/** Graph editor. Layout follows the routes configured between steps. */
export function EditorTab({ agencyId }: { agencyId: string }) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const utils = trpc.useUtils();
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { enabled: Boolean(agencyId) });
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { enabled: Boolean(agencyId), staleTime: 30_000 });
  const projectId = (agencyQuery.data as AgencyResponse | undefined)?.projectId ?? null;
  const entryStepId = (agencyQuery.data as AgencyResponse | undefined)?.entryStepId ?? null;
  // biome-ignore lint/style/noNonNullAssertion: guarded by enabled: !!projectId
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId: projectId! }, { enabled: !!projectId });
  const agenciesQuery = trpc.agencyRouter.queryAgenciesByProject.useQuery(
    // biome-ignore lint/style/noNonNullAssertion: guarded by enabled: Boolean(projectId)
    { projectId: projectId! },
    { enabled: Boolean(projectId) },
  );
  const invalidate = () => void utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
  const invalidateAgency = () => void utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
  const createStep = trpc.stepRouter.createStep.useMutation({
    onSuccess: (step) => {
      invalidate();
      invalidateAgency();
      setSelectedNodeId(step.id);
    },
  });
  const updateStep = trpc.stepRouter.updateStep.useMutation({ onSuccess: invalidate });
  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: invalidateAgency,
  });
  const deleteStep = trpc.stepRouter.deleteStep.useMutation({
    onSuccess: () => {
      invalidate();
      invalidateAgency();
      setSelectedNodeId(null);
    },
  });
  const steps = (stepsQuery.data ?? []) as StepResponse[];
  const agents = (agentsQuery.data ?? []) as AgentResponse[];
  const agencies = ((agenciesQuery.data ?? []) as AgencyResponse[]).filter((agency) => agency.id !== agencyId);
  const parallelParentIds = new Set(steps.filter((step) => step.parentId).map((step) => step.parentId as string));
  const invalidAggregatorStepIds = new Set(
    steps
      .filter((step) => !step.parentId && (Boolean(step.subAgencyId) || parallelParentIds.has(step.id)) && (step.allowedNextStepIds?.length ?? 0) !== 1)
      .map((step) => step.id),
  );

  return (
    <div style={{ ...rootStyle, position: 'relative' }}>
      {connectionError ? (
        <Text
          role="alert"
          as="div" tone="err" style={{
            position: 'absolute',
            top: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '8px 12px',
            borderRadius: 7,
            border: '1px solid var(--lk-err)',
            background: 'var(--lk-panel)',
            fontSize: 12.5,
          }}
        >
          {connectionError}
        </Text>
      ) : null}
      <AgencyDagView
        steps={steps}
        agents={agents}
        agencies={agencies}
        activeStepId={selectedNodeId}
        entryStepId={entryStepId}
        invalidAggregatorStepIds={invalidAggregatorStepIds}
        onStepClick={setSelectedNodeId}
        onAddStep={() =>
          createStep.mutate({
            agencyId,
            name: uiText('console.new.step.db32d2'),
            description: uiText('components.describe.the.goal.of.this.step.08cc42'),
            agentId: agents[0]?.id,
            allowedNextStepIds: [],
            maxRetries: 3,
          })
        }
        onUpdateStep={(id, data) => updateStep.mutate({ id, ...data })}
        onDeleteStep={(id) => deleteStep.mutate(id)}
        onSetEntryStep={(id) => updateAgency.mutate({ id: agencyId, entryStepId: id })}
        onConnect={(sourceId, targetId) => {
          const source = steps.find((step) => step.id === sourceId);
          if (!source) return;
          const aggregator = Boolean(source.subAgencyId) || parallelParentIds.has(source.id);
          if (aggregator && (source.allowedNextStepIds?.length ?? 0) >= 1 && !source.allowedNextStepIds?.includes(targetId)) {
            setConnectionError(uiText('console.step.accepts.only.one.output.remove.the.current.80b8b4', { value0: source.name }));
            return;
          }
          setConnectionError(null);
          // Multiple arrows are workflow-owned fan-out. The server forwards
          // the output to every connected step instead of asking an agent to
          // choose a destination.
          updateStep.mutate({ id: sourceId, allowedNextStepIds: [...new Set([...(source.allowedNextStepIds ?? []), targetId])] });
        }}
        onDisconnect={(sourceId, targetId) => {
          setConnectionError(null);
          const source = steps.find((step) => step.id === sourceId);
          if (!source) return;
          updateStep.mutate({ id: sourceId, allowedNextStepIds: (source.allowedNextStepIds ?? []).filter((id) => id !== targetId) });
        }}
        isSaving={createStep.isPending || updateStep.isPending || updateAgency.isPending || deleteStep.isPending}
      />
    </div>
  );
}
