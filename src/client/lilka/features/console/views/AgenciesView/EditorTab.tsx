import { useState } from 'react';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import styles from './EditorTab.module.css';
import { LineStationsEditor, type StationSavePatch } from './LineStationsEditor';
import { buildReorderStationsPlan } from './lineStationsModel';

export interface EditorTabProps {
  agencyId: string;
  selectedStepId?: string | null;
  onSelectStepId?: (stepId: string | null) => void;
  hideHeaderToolbar?: boolean;
}

/** Structured Production-Line + Side Inspector Stations editor for a Line. */
export function EditorTab({ agencyId, selectedStepId, onSelectStepId, hideHeaderToolbar = false }: EditorTabProps) {
  const [localSelectedNodeId, setLocalSelectedNodeId] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const activeNodeId = onSelectStepId ? (selectedStepId ?? null) : localSelectedNodeId;
  const setActiveNodeId = (next: string | null) => {
    if (onSelectStepId) onSelectStepId(next);
    else setLocalSelectedNodeId(next);
  };

  const utils = trpc.useUtils();
  const stepsQuery = trpc.stationRouter.queryStationsByLine.useQuery(agencyId, { enabled: Boolean(agencyId) });
  const agencyQuery = trpc.lineRouter.queryLineById.useQuery({ id: agencyId }, { enabled: Boolean(agencyId), staleTime: 30_000 });
  const projectId = (agencyQuery.data as AgencyResponse | undefined)?.projectId ?? null;
  const entryStepId = (agencyQuery.data as AgencyResponse | undefined)?.entryStepId ?? null;
  const continuousLoop = Boolean((agencyQuery.data as AgencyResponse | undefined)?.continuousLoop);
  // biome-ignore lint/style/noNonNullAssertion: guarded by enabled: !!projectId
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId: projectId! }, { enabled: !!projectId });
  const agenciesQuery = trpc.lineRouter.queryLinesByProject.useQuery(
    // biome-ignore lint/style/noNonNullAssertion: guarded by enabled: Boolean(projectId)
    { projectId: projectId! },
    { enabled: Boolean(projectId) },
  );
  const invalidate = () => void utils.stationRouter.queryStationsByLine.invalidate(agencyId);
  const invalidateAgency = () => void utils.lineRouter.queryLineById.invalidate({ id: agencyId });
  const createStep = trpc.stationRouter.createStation.useMutation({
    onSuccess: (step) => {
      invalidate();
      invalidateAgency();
      setActiveNodeId(step.id);
    },
  });
  const updateStep = trpc.stationRouter.updateStation.useMutation({
    onSuccess: () => {
      invalidate();
      invalidateAgency();
    },
  });
  const updateAgency = trpc.lineRouter.updateLine.useMutation({
    onSuccess: () => {
      invalidateAgency();
      invalidate();
    },
  });
  const deleteStep = trpc.stationRouter.deleteStation.useMutation({
    onSuccess: () => {
      invalidate();
      invalidateAgency();
      setActiveNodeId(null);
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

  const handleSaveStep = async (id: string, patch: StationSavePatch) => {
    const source = steps.find((step) => step.id === id);
    if (!source) return;
    const isAggregator = Boolean(patch.subAgencyId ?? source.subAgencyId) || parallelParentIds.has(source.id);
    if (isAggregator && patch.allowedNextStepIds && patch.allowedNextStepIds.length > 1) {
      setConnectionError(uiText('console.step.accepts.only.one.output.remove.the.current.80b8b4', { value0: source.name }));
      return;
    }
    setConnectionError(null);
    try {
      await updateStep.mutateAsync({ id, ...patch });
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleReorderStep = async (stationId: string, direction: 'up' | 'down', orderedWorkSteps: StepResponse[]) => {
    const plan = buildReorderStationsPlan(orderedWorkSteps, stationId, direction, entryStepId);
    if (!plan) return;
    setConnectionError(null);
    try {
      for (const update of plan.stepUpdates) {
        await updateStep.mutateAsync({ id: update.id, allowedNextStepIds: update.allowedNextStepIds });
      }
      if (plan.nextEntryStepId) {
        await updateAgency.mutateAsync({ id: agencyId, entryStepId: plan.nextEntryStepId });
      }
      invalidate();
      invalidateAgency();
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className={styles.root}>
      {connectionError ? (
        <Text role="alert" as="div" tone="err" className={styles.connectionError}>
          {connectionError}
        </Text>
      ) : null}
      <LineStationsEditor
        steps={steps}
        agents={agents}
        agencies={agencies}
        activeStepId={activeNodeId}
        entryStepId={entryStepId}
        continuousLoop={continuousLoop}
        hideHeaderToolbar={hideHeaderToolbar}
        invalidAggregatorStepIds={invalidAggregatorStepIds}
        onToggleContinuousLoop={(enabled) => updateAgency.mutate({ id: agencyId, continuousLoop: enabled })}
        onStepClick={setActiveNodeId}
        onAddStep={() =>
          createStep.mutate({
            agencyId,
            name: 'Nova Station',
            description: 'Descreva a responsabilidade desta station.',
            agentId: agents[0]?.id,
            allowedNextStepIds: [],
            maxRetries: 3,
          })
        }
        onSaveStep={(id, patch) => void handleSaveStep(id, patch)}
        onUpdateStep={(id, data) => updateStep.mutate({ id, ...data })}
        onDeleteStep={(id) => deleteStep.mutate(id)}
        onSetEntryStep={(id) => updateAgency.mutate({ id: agencyId, entryStepId: id })}
        onReorderStep={(stationId, direction, orderedWorkSteps) => void handleReorderStep(stationId, direction, orderedWorkSteps)}
        onConnect={(sourceId, targetId) => {
          const source = steps.find((step) => step.id === sourceId);
          if (!source) return;
          const aggregator = Boolean(source.subAgencyId) || parallelParentIds.has(source.id);
          if (aggregator && (source.allowedNextStepIds?.length ?? 0) >= 1 && !source.allowedNextStepIds?.includes(targetId)) {
            setConnectionError(uiText('console.step.accepts.only.one.output.remove.the.current.80b8b4', { value0: source.name }));
            return;
          }
          setConnectionError(null);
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
