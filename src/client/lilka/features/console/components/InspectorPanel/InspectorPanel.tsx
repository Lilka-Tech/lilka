// @ts-nocheck
import type React from 'react';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Field } from '@/client/lilka/components/molecules/Field';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { pickAgentAvatar, pickAgentColor, SYNTHETIC_END_ID, SYNTHETIC_START_ID } from '../../utils/agency-ui.helpers';

type StepKind = 'agent' | 'parallel' | 'condition' | 'subagency';
type BranchKind = 'agent' | 'subagency';

interface AddStepDraft {
  kind: StepKind;
  agentId: string;
  subAgencyId: string;
  task: string;
  returnToStepId: string;
  branchKind: BranchKind;
  branchAgentId: string;
  branchSubAgencyId: string;
  branchTask: string;
}

interface AddBranchDraft {
  kind: BranchKind;
  agentId: string;
  subAgencyId: string;
  task: string;
}

export interface InspectorPanelProps {
  agencyId: string;
  selectedStepId: string | null;
  onStepDeleted?: () => void;
  onStepCreated?: (stepId: string) => void;
}

const sectionLabel: CSSProperties = {
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: 0.8,
  color: 'var(--lk-fg-4)',
  fontWeight: 700,
  marginBottom: 16,
  marginTop: 8,
};

const panelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  overflow: 'hidden',
};

const scrollAreaStyle: CSSProperties = {
  padding: '16px 20px',
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  overflowY: 'auto',
  flex: 1,
};

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  paddingBottom: 20,
  borderBottom: '1px solid var(--lk-divider)',
};

const textareaStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 100,
  height: 'auto',
  padding: '10px 12px',
  resize: 'vertical',
  lineHeight: 1.5,
  fontSize: 13,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
};

const selectStyle: CSSProperties = {
  ...inputStyle,
  appearance: 'none',
  paddingRight: 32,
  height: 30,
  fontSize: 12.5,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
};

const hintStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-4)',
  marginTop: 4,
  lineHeight: 1.4,
};

const errorStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-err)',
  background: 'var(--lk-err-soft)',
  border: '1px solid var(--lk-err)',
  borderRadius: 6,
  padding: '8px 12px',
  marginBottom: 16,
};

const typeButtonStyle: CSSProperties = {
  height: 32,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '0 12px',
  fontSize: 11.5,
  fontWeight: 600,
  fontFamily: 'var(--lk-ff)',
  cursor: 'pointer',
  transition: 'all 0.12s',
};

function sortSteps(steps: StepResponse[]): StepResponse[] {
  return [...steps].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

function getStepKind(step: StepResponse, steps: StepResponse[]): StepKind {
  if (step.isQualityGate) return 'condition';
  if (steps.some((candidate) => candidate.parentId === step.id)) return 'parallel';
  if (step.subAgencyId) return 'subagency';
  return 'agent';
}

function getBranchKind(step: StepResponse): BranchKind {
  return step.subAgencyId ? 'subagency' : 'agent';
}

function stepKindLabel(kind: StepKind): string {
  if (kind === 'parallel') return 'Paralelo';
  if (kind === 'condition') return 'Condição';
  if (kind === 'subagency') return 'Subagência';
  return 'Agente';
}

function defaultAddDraft(agents: AgentResponse[], agencies: AgencyResponse[], currentAgencyId: string, returnToStepId = ''): AddStepDraft {
  const subAgencyId = agencies.find((agency) => agency.id !== currentAgencyId)?.id ?? '';
  return {
    kind: 'agent',
    agentId: agents[0]?.id ?? '',
    subAgencyId,
    task: '',
    returnToStepId,
    branchKind: 'agent',
    branchAgentId: agents[0]?.id ?? '',
    branchSubAgencyId: subAgencyId,
    branchTask: '',
  };
}

function defaultBranchDraft(agents: AgentResponse[], agencies: AgencyResponse[], currentAgencyId: string): AddBranchDraft {
  return {
    kind: 'agent',
    agentId: agents[0]?.id ?? '',
    subAgencyId: agencies.find((agency) => agency.id !== currentAgencyId)?.id ?? '',
    task: '',
  };
}

function SelectWrap({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ position: 'relative' }}>
      {children}
      <Icon name="Chev" size="sm" style={{ position: 'absolute', top: 8, right: 8, color: 'var(--lk-fg-3)', pointerEvents: 'none' }} />
    </div>
  );
}

export function InspectorPanel({ agencyId, selectedStepId, onStepDeleted, onStepCreated }: InspectorPanelProps) {
  const utils = trpc.useUtils();
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { enabled: !!agencyId });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const [name, setName] = useState('');
  const [task, setTask] = useState('');
  const [maxRetries, setMaxRetries] = useState('3');
  const [addDraft, setAddDraft] = useState<AddStepDraft>(() => defaultAddDraft([], [], agencyId));
  const [branchDraft, setBranchDraft] = useState<AddBranchDraft>(() => defaultBranchDraft([], [], agencyId));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const steps: StepResponse[] = (stepsQuery.data ?? []) as StepResponse[];
  const agents: AgentResponse[] = (agentsQuery.data ?? []) as AgentResponse[];
  const agencies: AgencyResponse[] = (agenciesQuery.data ?? []) as AgencyResponse[];
  const availableSubAgencies = useMemo(() => agencies.filter((agency) => agency.id !== agencyId), [agencies, agencyId]);
  const step = steps.find((item) => item.id === selectedStepId);
  const sortedSteps = useMemo(() => sortSteps(steps), [steps]);
  const rootSteps = useMemo(() => sortSteps(steps.filter((candidate) => !candidate.parentId)), [steps]);
  const parallelChildren = useMemo(() => (step ? sortSteps(steps.filter((candidate) => candidate.parentId === step.id)) : []), [step, steps]);
  const stepKind = step ? getStepKind(step, steps) : null;

  const agentMap = useMemo(() => {
    const map = new Map<string, AgentResponse>();
    for (const agent of agents) map.set(agent.id, agent);
    return map;
  }, [agents]);

  const agencyMap = useMemo(() => {
    const map = new Map<string, AgencyResponse>();
    for (const agency of agencies) map.set(agency.id, agency);
    return map;
  }, [agencies]);

  const returnOptions = useMemo(() => {
    if (!step) return [];
    const anchor = step.parentId ? steps.find((candidate) => candidate.id === step.parentId) : step;
    const anchorOrder = anchor?.order ?? step.order;
    return rootSteps.filter((candidate) => candidate.id !== step.id && candidate.order < anchorOrder);
  }, [rootSteps, step, steps]);

  const nextStepReturnOptions = useMemo(() => {
    if (!step) return [];
    const anchor = step.parentId ? steps.find((candidate) => candidate.id === step.parentId) : step;
    const anchorOrder = anchor?.order ?? step.order;
    return rootSteps.filter((candidate) => candidate.order <= anchorOrder);
  }, [rootSteps, step, steps]);

  useEffect(() => {
    if (!step) return;
    setName(step.name ?? '');
    setTask(step.description ?? '');
    setMaxRetries(String(step.maxRetries ?? 3));
    setAddDraft(defaultAddDraft(agents, agencies, agencyId, nextStepReturnOptions.at(-1)?.id ?? ''));
    setBranchDraft(defaultBranchDraft(agents, agencies, agencyId));
    setErrorMessage(null);
  }, [agencyId, agencies, agents, nextStepReturnOptions, step]);

  const invalidateFlow = () => {
    void utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
    void utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
    void utils.agencyRouter.queryAgencies.invalidate();
  };

  const createStep = trpc.stepRouter.createStep.useMutation({
    onSuccess: invalidateFlow,
    onError: (error) => setErrorMessage(error.message || 'Erro ao criar passo.'),
  });

  const updateStep = trpc.stepRouter.updateStep.useMutation({
    onSuccess: invalidateFlow,
    onError: (error) => setErrorMessage(error.message || 'Erro ao atualizar passo.'),
  });

  const deleteStep = trpc.stepRouter.deleteStep.useMutation({
    onSuccess: () => {
      invalidateFlow();
      onStepDeleted?.();
    },
    onError: (error) => setErrorMessage(error.message || 'Erro ao remover passo.'),
  });

  const assignedAgent = step?.agentId ? agentMap.get(step.agentId) : undefined;
  const assignedAgency = step?.subAgencyId ? agencyMap.get(step.subAgencyId) : undefined;
  const color = pickAgentColor(step?.agentId ?? step?.subAgencyId ?? step?.id ?? agencyId);
  const avatar = pickAgentAvatar(assignedAgent?.name ?? assignedAgency?.name ?? step?.name ?? 'P');
  const canDeleteStep = !!step && parallelChildren.length === 0;
  const canCreate = createStep.isPending || updateStep.isPending || deleteStep.isPending;

  const buildStepName = (kind: StepKind, draft: AddStepDraft): string => {
    if (kind === 'agent') return agentMap.get(draft.agentId)?.name ?? 'Agente';
    if (kind === 'condition') return 'Condição';
    if (kind === 'subagency') return agencyMap.get(draft.subAgencyId)?.name ?? 'Subagência';
    return 'Paralelo';
  };

  const createRootStep = async (order: number, draft: AddStepDraft) => {
    const base = { agencyId, order };
    if (draft.kind === 'agent') {
      if (!draft.agentId) return setErrorMessage('Selecione o agente do novo passo.');
      const created = await createStep.mutateAsync({
        ...base,
        name: buildStepName('agent', draft),
        agentId: draft.agentId,
        description: draft.task,
      });
      onStepCreated?.(created.id);
      return;
    }
    if (draft.kind === 'subagency') {
      if (!draft.subAgencyId) return setErrorMessage('Selecione a subagência do novo passo.');
      const created = await createStep.mutateAsync({
        ...base,
        name: buildStepName('subagency', draft),
        subAgencyId: draft.subAgencyId,
        description: draft.task,
      });
      onStepCreated?.(created.id);
      return;
    }
    if (draft.kind === 'condition') {
      if (!draft.agentId) return setErrorMessage('Selecione o agente que avaliará a condição.');
      if (!draft.returnToStepId) return setErrorMessage('Selecione para qual passo a condição deve voltar.');
      const created = await createStep.mutateAsync({
        ...base,
        name: 'Condição',
        agentId: draft.agentId,
        description: draft.task,
        isQualityGate: true,
        returnToStepId: draft.returnToStepId,
      });
      onStepCreated?.(created.id);
      return;
    }
    if (draft.branchKind === 'agent' && !draft.branchAgentId) return setErrorMessage('Selecione o agente do primeiro branch.');
    if (draft.branchKind === 'subagency' && !draft.branchSubAgencyId) return setErrorMessage('Selecione a subagência do primeiro branch.');
    const parent = await createStep.mutateAsync({
      ...base,
      name: 'Paralelo',
    });
    const branchPayload =
      draft.branchKind === 'subagency'
        ? {
            name: agencyMap.get(draft.branchSubAgencyId)?.name ?? 'Subagência paralela',
            subAgencyId: draft.branchSubAgencyId,
          }
        : {
            name: agentMap.get(draft.branchAgentId)?.name ?? 'Agente paralelo',
            agentId: draft.branchAgentId,
          };
    await createStep.mutateAsync({
      agencyId,
      parentId: parent.id,
      order: 1,
      description: draft.branchTask,
      ...branchPayload,
    });
    onStepCreated?.(parent.id);
  };

  const addRootStepAtEnd = async () => {
    setErrorMessage(null);
    const lastOrder = rootSteps.at(-1)?.order ?? 0;
    try {
      await createRootStep(lastOrder + 1, addDraft);
    } catch {
      /* handled by mutation onError */
    }
  };

  if (!selectedStepId) {
    return (
      <PipelineEntryPanel
        title={rootSteps.length === 0 ? 'Primeiro passo' : 'Novo passo'}
        message={rootSteps.length === 0 ? 'Defina quem executa a primeira etapa.' : 'Adicione uma etapa ao fim da sequência.'}
        actionLabel={rootSteps.length === 0 ? 'Criar primeiro passo' : 'Adicionar passo'}
        draft={addDraft}
        setDraft={setAddDraft}
        agents={agents}
        subAgencies={availableSubAgencies}
        returnOptions={rootSteps}
        errorMessage={errorMessage}
        disabled={canCreate}
        onSubmit={() => void addRootStepAtEnd()}
      />
    );
  }

  if (selectedStepId === SYNTHETIC_START_ID || selectedStepId === SYNTHETIC_END_ID) {
    const isStart = selectedStepId === SYNTHETIC_START_ID;
    return (
      <PipelineEntryPanel
        title={isStart ? 'Entrada' : 'Saída'}
        message={isStart ? 'Ponto de início da execução.' : 'Resultado final da sequência.'}
        actionLabel={isStart && rootSteps.length === 0 ? 'Criar primeiro passo' : 'Adicionar passo'}
        draft={addDraft}
        setDraft={setAddDraft}
        agents={agents}
        subAgencies={availableSubAgencies}
        returnOptions={rootSteps}
        errorMessage={errorMessage}
        disabled={canCreate}
        onSubmit={() => void addRootStepAtEnd()}
      />
    );
  }

  if (!step || !stepKind) {
    return <EmptyState message="Etapa não encontrada nesta agência." />;
  }

  const commitTextFields = () => {
    if (!name.trim()) {
      setName(step.name);
      return;
    }
    if (name === step.name && task === (step.description ?? '')) return;
    updateStep.mutate({ id: step.id, name: name.trim(), description: task });
  };

  const commitMaxRetries = () => {
    const parsed = Number(maxRetries);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
      setMaxRetries(String(step.maxRetries ?? 3));
      return;
    }
    if (parsed === (step.maxRetries ?? 3)) return;
    updateStep.mutate({ id: step.id, maxRetries: parsed });
  };

  const changeKind = (nextKind: StepKind) => {
    if (nextKind === stepKind) return;
    if (parallelChildren.length > 0 && nextKind !== 'parallel') {
      setErrorMessage('Remova os branches paralelos antes de trocar o tipo deste step.');
      return;
    }
    setErrorMessage(null);
    if (nextKind === 'agent') {
      if (!agents[0]?.id) return setErrorMessage('Crie um agente antes de transformar este step em agente.');
      updateStep.mutate({ id: step.id, name: name.trim() || 'Agente', agentId: agents[0].id, subAgencyId: null, isQualityGate: false, returnToStepId: null });
      return;
    }
    if (nextKind === 'subagency') {
      if (!availableSubAgencies[0]?.id) return setErrorMessage('Crie outra agência antes de transformar este step em subagência.');
      updateStep.mutate({
        id: step.id,
        name: name.trim() || 'Subagência',
        agentId: null,
        subAgencyId: availableSubAgencies[0].id,
        isQualityGate: false,
        returnToStepId: null,
      });
      return;
    }
    if (nextKind === 'condition') {
      if (!agents[0]?.id) return setErrorMessage('Crie um agente antes de transformar este step em condição.');
      if (!returnOptions[0]?.id) return setErrorMessage('Condição precisa de um step anterior para retorno.');
      updateStep.mutate({
        id: step.id,
        name: name.trim() || 'Condição',
        agentId: agents[0].id,
        subAgencyId: null,
        isQualityGate: true,
        returnToStepId: step.returnToStepId ?? returnOptions.at(-1)?.id ?? null,
        maxRetries: step.maxRetries ?? 3,
      });
      return;
    }
    updateStep.mutate({ id: step.id, name: name.trim() || 'Paralelo', agentId: null, subAgencyId: null, isQualityGate: false, returnToStepId: null });
  };

  const updateAgentStep = (agentId: string) => {
    const agent = agentMap.get(agentId);
    updateStep.mutate({ id: step.id, agentId, subAgencyId: null, isQualityGate: false, returnToStepId: null, name: name.trim() || agent?.name || 'Agente' });
  };

  const updateSubAgencyStep = (subAgencyId: string) => {
    const subAgency = agencyMap.get(subAgencyId);
    updateStep.mutate({
      id: step.id,
      agentId: null,
      subAgencyId,
      isQualityGate: false,
      returnToStepId: null,
      name: name.trim() || subAgency?.name || 'Subagência',
    });
  };

  const updateConditionAgent = (agentId: string) => {
    updateStep.mutate({
      id: step.id,
      agentId,
      subAgencyId: null,
      isQualityGate: true,
      returnToStepId: step.returnToStepId ?? returnOptions.at(-1)?.id ?? null,
    });
  };

  const updateConditionReturn = (returnToStepId: string) => {
    updateStep.mutate({ id: step.id, agentId: step.agentId ?? agents[0]?.id, subAgencyId: null, isQualityGate: true, returnToStepId: returnToStepId || null });
  };

  const saveBranchExecutor = (branch: StepResponse, value: string) => {
    if (value.startsWith('agent:')) {
      const agentId = value.slice('agent:'.length);
      const agent = agentMap.get(agentId);
      updateStep.mutate({ id: branch.id, agentId, subAgencyId: null, name: agent?.name ?? branch.name });
      return;
    }
    if (value.startsWith('agency:')) {
      const subAgencyId = value.slice('agency:'.length);
      const subAgency = agencyMap.get(subAgencyId);
      updateStep.mutate({ id: branch.id, agentId: null, subAgencyId, name: subAgency?.name ?? branch.name });
    }
  };

  const saveBranchTask = (branch: StepResponse, description: string) => {
    if (description === (branch.description ?? '')) return;
    updateStep.mutate({ id: branch.id, description });
  };

  const getInsertOrder = (): number => {
    const anchor = step.parentId ? steps.find((candidate) => candidate.id === step.parentId) : step;
    if (!anchor) return rootSteps.length + 1;
    const anchorIndex = rootSteps.findIndex((candidate) => candidate.id === anchor.id);
    const next = anchorIndex >= 0 ? rootSteps[anchorIndex + 1] : undefined;
    if (!next) return anchor.order + 1;
    return anchor.order + (next.order - anchor.order) / 2;
  };

  const getParallelParent = (): StepResponse => (step.parentId ? (steps.find((candidate) => candidate.id === step.parentId) ?? step) : step);

  const addNextStep = async () => {
    setErrorMessage(null);
    const order = getInsertOrder();
    const base = { agencyId, order };
    try {
      if (addDraft.kind === 'agent') {
        if (!addDraft.agentId) return setErrorMessage('Selecione o agente do próximo step.');
        const created = await createStep.mutateAsync({
          ...base,
          name: buildStepName('agent', addDraft),
          agentId: addDraft.agentId,
          description: addDraft.task,
        });
        onStepCreated?.(created.id);
        return;
      }
      if (addDraft.kind === 'subagency') {
        if (!addDraft.subAgencyId) return setErrorMessage('Selecione a subagência do próximo step.');
        const created = await createStep.mutateAsync({
          ...base,
          name: buildStepName('subagency', addDraft),
          subAgencyId: addDraft.subAgencyId,
          description: addDraft.task,
        });
        onStepCreated?.(created.id);
        return;
      }
      if (addDraft.kind === 'condition') {
        if (!addDraft.agentId) return setErrorMessage('Selecione o agente que avaliará a condição.');
        if (!addDraft.returnToStepId) return setErrorMessage('Selecione para qual step a condição deve voltar.');
        const created = await createStep.mutateAsync({
          ...base,
          name: 'Condição',
          agentId: addDraft.agentId,
          description: addDraft.task,
          isQualityGate: true,
          returnToStepId: addDraft.returnToStepId,
        });
        onStepCreated?.(created.id);
        return;
      }
      if (addDraft.branchKind === 'agent' && !addDraft.branchAgentId) return setErrorMessage('Selecione o agente do primeiro branch.');
      if (addDraft.branchKind === 'subagency' && !addDraft.branchSubAgencyId) return setErrorMessage('Selecione a subagência do primeiro branch.');
      const parent = getParallelParent();
      const siblingBranches = steps.filter((candidate) => candidate.parentId === parent.id);
      const branchPayload =
        addDraft.branchKind === 'subagency'
          ? {
              name: agencyMap.get(addDraft.branchSubAgencyId)?.name ?? 'Subagência paralela',
              subAgencyId: addDraft.branchSubAgencyId,
            }
          : {
              name: agentMap.get(addDraft.branchAgentId)?.name ?? 'Agente paralelo',
              agentId: addDraft.branchAgentId,
            };
      await createStep.mutateAsync({
        agencyId,
        parentId: parent.id,
        order: siblingBranches.length + 1,
        description: addDraft.branchTask,
        ...branchPayload,
      });
      onStepCreated?.(parent.id);
    } catch {
      /* handled by mutation onError */
    }
  };

  const addParallelBranch = async () => {
    if (stepKind !== 'parallel') return;
    setErrorMessage(null);
    const order = parallelChildren.length + 1;
    const payload =
      branchDraft.kind === 'subagency'
        ? {
            name: agencyMap.get(branchDraft.subAgencyId)?.name ?? 'Subagência paralela',
            subAgencyId: branchDraft.subAgencyId,
          }
        : {
            name: agentMap.get(branchDraft.agentId)?.name ?? 'Agente paralelo',
            agentId: branchDraft.agentId,
          };
    if (branchDraft.kind === 'agent' && !branchDraft.agentId) return setErrorMessage('Selecione o agente do branch.');
    if (branchDraft.kind === 'subagency' && !branchDraft.subAgencyId) return setErrorMessage('Selecione a subagência do branch.');
    try {
      const branch = await createStep.mutateAsync({
        agencyId,
        parentId: step.id,
        order,
        description: branchDraft.task,
        ...payload,
      });
      setBranchDraft(defaultBranchDraft(agents, agencies, agencyId));
      onStepCreated?.(branch.id);
    } catch {
      /* handled by mutation onError */
    }
  };

  return (
    <div style={panelStyle}>
      <div style={scrollAreaStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 24, borderBottom: '1px solid var(--lk-divider)' }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: color,
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontSize: 24,
              fontFamily: 'var(--lk-ff-mono)',
              flexShrink: 0,
              border: '1px solid rgba(0,0,0,0.05)',
            }}
          >
            {avatar}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {step.name}
            </div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', fontWeight: 500 }}>{stepKindLabel(stepKind)}</div>
          </div>
        </div>

        {errorMessage && <div style={errorStyle}>{errorMessage}</div>}

        <div style={sectionStyle}>
          <div style={sectionLabel}>Configuração</div>
          <Field label="Tipo do Passo">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              {(['agent', 'parallel', 'condition', 'subagency'] as StepKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => changeKind(kind)}
                  style={{
                    ...typeButtonStyle,
                    background: stepKind === kind ? 'oklch(0.95 0.03 300)' : typeButtonStyle.background,
                    color: stepKind === kind ? 'oklch(0.58 0.16 300)' : typeButtonStyle.color,
                    borderColor: stepKind === kind ? 'oklch(0.58 0.16 300)' : 'var(--lk-border)',
                  }}
                >
                  {stepKindLabel(kind)}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Identificação (Nome)">
            <input aria-label="Nome do step" value={name} onChange={(event) => setName(event.target.value)} onBlur={commitTextFields} style={inputStyle} />
          </Field>
        </div>

        <div style={sectionStyle}>
          <div style={sectionLabel}>Execução</div>
          {stepKind === 'agent' && (
            <>
              <Field label="Agente Responsável">
                <SelectWrap>
                  <select aria-label="Agente do step" value={step.agentId ?? ''} onChange={(event) => updateAgentStep(event.target.value)} style={selectStyle}>
                    <option value="">Selecione um agente</option>
                    {agents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </SelectWrap>
              </Field>
              <Field label="Instruções / Tarefa">
                <textarea
                  aria-label="Tarefa do agente"
                  value={task}
                  onChange={(event) => setTask(event.target.value)}
                  onBlur={commitTextFields}
                  style={textareaStyle}
                  placeholder="Descreva o que este agente deve fazer nesta etapa..."
                />
              </Field>
            </>
          )}

          {stepKind === 'condition' && (
            <>
              <Field label="Agente Avaliador">
                <SelectWrap>
                  <select
                    aria-label="Agente avaliador da condição"
                    value={step.agentId ?? ''}
                    onChange={(event) => updateConditionAgent(event.target.value)}
                    style={selectStyle}
                  >
                    <option value="">Selecione o agente avaliador</option>
                    {agents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </SelectWrap>
              </Field>
              <Field label="Critério de Aceite / Condição">
                <textarea
                  aria-label="Condição que o agente avaliará"
                  value={task}
                  onChange={(event) => setTask(event.target.value)}
                  onBlur={commitTextFields}
                  style={textareaStyle}
                  placeholder="Ex: Verifique se o código segue os padrões..."
                />
              </Field>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px', gap: 12 }}>
                <Field label="Em caso de falha, volte para">
                  <SelectWrap>
                    <select
                      aria-label="Step de retorno da condição"
                      value={step.returnToStepId ?? ''}
                      onChange={(event) => updateConditionReturn(event.target.value)}
                      style={selectStyle}
                    >
                      <option value="">Selecione um step anterior</option>
                      {returnOptions.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name}
                        </option>
                      ))}
                    </select>
                  </SelectWrap>
                  {returnOptions.length === 0 ? <div style={hintStyle}>Nenhum passo anterior disponível para retorno.</div> : null}
                </Field>
                <Field label="Tentativas">
                  <input
                    aria-label="Máximo de retries da condição"
                    type="number"
                    min={1}
                    max={10}
                    value={maxRetries}
                    onChange={(event) => setMaxRetries(event.target.value)}
                    onBlur={commitMaxRetries}
                    style={inputStyle}
                  />
                </Field>
              </div>
            </>
          )}

          {stepKind === 'subagency' && (
            <>
              <Field label="Subagência Destino">
                <SelectWrap>
                  <select
                    aria-label="Subagência do step"
                    value={step.subAgencyId ?? ''}
                    onChange={(event) => updateSubAgencyStep(event.target.value)}
                    style={selectStyle}
                  >
                    <option value="">Selecione uma subagência</option>
                    {availableSubAgencies.map((agency) => (
                      <option key={agency.id} value={agency.id}>
                        {agency.name}
                      </option>
                    ))}
                  </select>
                </SelectWrap>
              </Field>
              <Field label="Objetivo para a Subagência">
                <textarea
                  aria-label="Tarefa da subagência"
                  value={task}
                  onChange={(event) => setTask(event.target.value)}
                  onBlur={commitTextFields}
                  style={textareaStyle}
                  placeholder="Descreva o que este time deve entregar..."
                />
              </Field>
            </>
          )}

          {stepKind === 'parallel' && (
            <div style={{ display: 'grid', gap: 16 }}>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>Estes membros executarão suas tarefas simultaneamente.</div>
              {parallelChildren.length === 0 ? <div style={hintStyle}>Nenhum membro paralelo adicionado.</div> : null}
              {parallelChildren.map((branch) => (
                <ParallelBranchEditor
                  key={branch.id}
                  branch={branch}
                  agents={agents}
                  agencies={availableSubAgencies}
                  agentMap={agentMap}
                  agencyMap={agencyMap}
                  onExecutorChange={(value) => saveBranchExecutor(branch, value)}
                  onTaskBlur={(value) => saveBranchTask(branch, value)}
                  onRemove={() => deleteStep.mutate(branch.id)}
                  disabled={canCreate}
                />
              ))}

              <div style={{ padding: 12, background: 'var(--lk-bg-2)', borderRadius: 8, border: '1px dashed var(--lk-border)', display: 'grid', gap: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--lk-fg-4)' }}>Novo Membro Paralelo</div>
                <Field label="Tipo">
                  <SelectWrap>
                    <select
                      aria-label="Tipo do branch a adicionar"
                      value={branchDraft.kind}
                      onChange={(event) => setBranchDraft((current) => ({ ...current, kind: event.target.value as BranchKind }))}
                      style={selectStyle}
                    >
                      <option value="agent">Agente</option>
                      <option value="subagency">Subagência</option>
                    </select>
                  </SelectWrap>
                </Field>
                {branchDraft.kind === 'agent' ? (
                  <Field label="Agente">
                    <SelectWrap>
                      <select
                        aria-label="Agente do branch a adicionar"
                        value={branchDraft.agentId}
                        onChange={(event) => setBranchDraft((current) => ({ ...current, agentId: event.target.value }))}
                        style={selectStyle}
                      >
                        <option value="">Selecione um agente</option>
                        {agents.map((agent) => (
                          <option key={agent.id} value={agent.id}>
                            {agent.name}
                          </option>
                        ))}
                      </select>
                    </SelectWrap>
                  </Field>
                ) : (
                  <Field label="Subagência">
                    <SelectWrap>
                      <select
                        aria-label="Subagência do branch a adicionar"
                        value={branchDraft.subAgencyId}
                        onChange={(event) => setBranchDraft((current) => ({ ...current, subAgencyId: event.target.value }))}
                        style={selectStyle}
                      >
                        <option value="">Selecione uma subagência</option>
                        {availableSubAgencies.map((agency) => (
                          <option key={agency.id} value={agency.id}>
                            {agency.name}
                          </option>
                        ))}
                      </select>
                    </SelectWrap>
                  </Field>
                )}
                <Field label="Tarefa">
                  <textarea
                    aria-label="Tarefa do branch a adicionar"
                    value={branchDraft.task}
                    onChange={(event) => setBranchDraft((current) => ({ ...current, task: event.target.value }))}
                    style={{ ...textareaStyle, minHeight: 60 }}
                  />
                </Field>
                <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => void addParallelBranch()} disabled={canCreate}>
                  Adicionar ao Paralelo
                </Button>
              </div>
            </div>
          )}
        </div>

        <div style={sectionStyle}>
          <div style={sectionLabel}>Estrutura</div>
          <div style={{ padding: 12, background: 'var(--lk-bg-2)', borderRadius: 8, border: '1px solid var(--lk-border)', display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name="Plus" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
              <div style={{ fontSize: 13, fontWeight: 700 }}>Inserir Próximo Passo</div>
            </div>
            <Field label="Tipo">
              <SelectWrap>
                <select
                  aria-label="Tipo do novo step"
                  value={addDraft.kind}
                  onChange={(event) => setAddDraft((current) => ({ ...current, kind: event.target.value as StepKind }))}
                  style={selectStyle}
                >
                  <option value="agent">Agente</option>
                  <option value="parallel">Paralelo</option>
                  <option value="condition">Condição</option>
                  <option value="subagency">Subagência</option>
                </select>
              </SelectWrap>
            </Field>
            <AddStepFields draft={addDraft} setDraft={setAddDraft} agents={agents} subAgencies={availableSubAgencies} returnOptions={nextStepReturnOptions} />
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Icon name="Plus" size="sm" />}
              onClick={() => void addNextStep()}
              disabled={canCreate}
              style={{ width: '100%' }}
            >
              Adicionar Passo
            </Button>
          </div>

          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Icon name="Trash" size="sm" />}
            disabled={deleteStep.isPending || !canDeleteStep}
            onClick={() => deleteStep.mutate(step.id)}
            style={{ color: 'var(--lk-err)', justifyContent: 'center', marginTop: 8 }}
          >
            Remover Este Passo
          </Button>
          {!canDeleteStep ? <div style={hintStyle}>Remova os membros internos antes de apagar este grupo paralelo.</div> : null}
        </div>
      </div>
    </div>
  );
}

function AddStepFields({
  draft,
  setDraft,
  agents,
  subAgencies,
  returnOptions,
}: {
  draft: AddStepDraft;
  setDraft: React.Dispatch<React.SetStateAction<AddStepDraft>>;
  agents: AgentResponse[];
  subAgencies: AgencyResponse[];
  returnOptions: StepResponse[];
}) {
  if (draft.kind === 'agent') {
    return (
      <>
        <Field label="Agente">
          <SelectWrap>
            <select
              aria-label="Agente do novo step"
              value={draft.agentId}
              onChange={(event) => setDraft((current) => ({ ...current, agentId: event.target.value }))}
              style={selectStyle}
            >
              <option value="">Selecione um agente</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
        <Field label="Tarefa">
          <textarea
            aria-label="Tarefa do novo step"
            value={draft.task}
            onChange={(event) => setDraft((current) => ({ ...current, task: event.target.value }))}
            style={textareaStyle}
          />
        </Field>
      </>
    );
  }
  if (draft.kind === 'subagency') {
    return (
      <Field label="Subagência">
        <SelectWrap>
          <select
            aria-label="Subagência do novo step"
            value={draft.subAgencyId}
            onChange={(event) => setDraft((current) => ({ ...current, subAgencyId: event.target.value }))}
            style={selectStyle}
          >
            <option value="">Selecione uma subagência</option>
            {subAgencies.map((agency) => (
              <option key={agency.id} value={agency.id}>
                {agency.name}
              </option>
            ))}
          </select>
        </SelectWrap>
      </Field>
    );
  }
  if (draft.kind === 'condition') {
    return (
      <>
        <Field label="Agente avaliador">
          <SelectWrap>
            <select
              aria-label="Agente avaliador do novo step"
              value={draft.agentId}
              onChange={(event) => setDraft((current) => ({ ...current, agentId: event.target.value }))}
              style={selectStyle}
            >
              <option value="">Selecione o agente avaliador</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
        <Field label="Condição">
          <textarea
            aria-label="Condição do novo step"
            value={draft.task}
            onChange={(event) => setDraft((current) => ({ ...current, task: event.target.value }))}
            style={textareaStyle}
          />
        </Field>
        <Field label="Voltar para">
          <SelectWrap>
            <select
              aria-label="Step de retorno do novo step"
              value={draft.returnToStepId}
              onChange={(event) => setDraft((current) => ({ ...current, returnToStepId: event.target.value }))}
              style={selectStyle}
            >
              <option value="">Selecione um step anterior</option>
              {returnOptions.map((step) => (
                <option key={step.id} value={step.id}>
                  {step.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
      </>
    );
  }
  return (
    <>
      <Field label="Primeiro branch">
        <SelectWrap>
          <select
            aria-label="Tipo do primeiro branch"
            value={draft.branchKind}
            onChange={(event) => setDraft((current) => ({ ...current, branchKind: event.target.value as BranchKind }))}
            style={selectStyle}
          >
            <option value="agent">Agente</option>
            <option value="subagency">Subagência</option>
          </select>
        </SelectWrap>
      </Field>
      {draft.branchKind === 'agent' ? (
        <Field label="Agente">
          <SelectWrap>
            <select
              aria-label="Agente do primeiro branch"
              value={draft.branchAgentId}
              onChange={(event) => setDraft((current) => ({ ...current, branchAgentId: event.target.value }))}
              style={selectStyle}
            >
              <option value="">Selecione um agente</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
      ) : (
        <Field label="Subagência">
          <SelectWrap>
            <select
              aria-label="Subagência do primeiro branch"
              value={draft.branchSubAgencyId}
              onChange={(event) => setDraft((current) => ({ ...current, branchSubAgencyId: event.target.value }))}
              style={selectStyle}
            >
              <option value="">Selecione uma subagência</option>
              {subAgencies.map((agency) => (
                <option key={agency.id} value={agency.id}>
                  {agency.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
      )}
      <Field label="Tarefa do branch">
        <textarea
          aria-label="Tarefa do primeiro branch"
          value={draft.branchTask}
          onChange={(event) => setDraft((current) => ({ ...current, branchTask: event.target.value }))}
          style={textareaStyle}
        />
      </Field>
    </>
  );
}

function ParallelBranchEditor({
  branch,
  agents,
  agencies,
  agentMap,
  agencyMap,
  onExecutorChange,
  onTaskBlur,
  onRemove,
  disabled,
}: {
  branch: StepResponse;
  agents: AgentResponse[];
  agencies: AgencyResponse[];
  agentMap: Map<string, AgentResponse>;
  agencyMap: Map<string, AgencyResponse>;
  onExecutorChange: (value: string) => void;
  onTaskBlur: (value: string) => void;
  onRemove: () => void;
  disabled: boolean;
}) {
  const [description, setDescription] = useState(branch.description ?? '');
  useEffect(() => setDescription(branch.description ?? ''), [branch.description]);
  const branchKind = getBranchKind(branch);
  const value = branchKind === 'subagency' ? `agency:${branch.subAgencyId ?? ''}` : `agent:${branch.agentId ?? ''}`;
  const label = branchKind === 'subagency' ? agencyMap.get(branch.subAgencyId ?? '')?.name : agentMap.get(branch.agentId ?? '')?.name;

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Icon name={branchKind === 'subagency' ? 'Layers' : 'Agents'} size="sm" style={{ color: 'var(--lk-fg-3)' }} />
        <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label ?? branch.name}
        </div>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Trash" size="sm" />}
          aria-label="Remover branch"
          onClick={onRemove}
          disabled={disabled}
        />
      </div>
      <Field label="Executor">
        <SelectWrap>
          <select aria-label="Executor do branch" value={value} onChange={(event) => onExecutorChange(event.target.value)} style={selectStyle}>
            <optgroup label="Agentes">
              {agents.map((agent) => (
                <option key={agent.id} value={`agent:${agent.id}`}>
                  {agent.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Subagências">
              {agencies.map((agency) => (
                <option key={agency.id} value={`agency:${agency.id}`}>
                  {agency.name}
                </option>
              ))}
            </optgroup>
          </select>
        </SelectWrap>
      </Field>
      <Field label="Tarefa">
        <textarea
          aria-label="Tarefa do branch"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          onBlur={() => onTaskBlur(description)}
          style={textareaStyle}
        />
      </Field>
    </div>
  );
}

function EmptyState({ message }: { message?: string }) {
  return (
    <div style={{ padding: 20, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
      <div style={sectionLabel}>Step</div>
      {message ?? 'Selecione um step no fluxo para editar as opções daquele item.'}
    </div>
  );
}

function PipelineEntryPanel({
  title,
  message,
  actionLabel,
  draft,
  setDraft,
  agents,
  subAgencies,
  returnOptions,
  errorMessage,
  disabled,
  onSubmit,
}: {
  title: string;
  message: string;
  actionLabel: string;
  draft: AddStepDraft;
  setDraft: React.Dispatch<React.SetStateAction<AddStepDraft>>;
  agents: AgentResponse[];
  subAgencies: AgencyResponse[];
  returnOptions: StepResponse[];
  errorMessage: string | null;
  disabled: boolean;
  onSubmit: () => void;
}) {
  return (
    <div style={panelStyle}>
      <div style={sectionLabel}>Pipeline</div>
      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              background: 'var(--lk-accent-soft)',
              color: 'var(--lk-accent)',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <Icon name="Branch" size="md" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{title}</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{'Entrada -> passos -> saída'}</div>
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>{message}</div>
      </div>

      {errorMessage ? <div style={errorStyle}>{errorMessage}</div> : null}

      <div style={{ ...cardStyle, background: 'var(--lk-panel)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="Plus" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>{actionLabel}</div>
        </div>
        <Field label="Tipo do passo">
          <SelectWrap>
            <select
              aria-label="Tipo do passo a criar"
              value={draft.kind}
              onChange={(event) => setDraft((current) => ({ ...current, kind: event.target.value as StepKind }))}
              style={selectStyle}
            >
              <option value="agent">Agente</option>
              <option value="parallel">Paralelo</option>
              <option value="condition">Condição</option>
              <option value="subagency">Subagência</option>
            </select>
          </SelectWrap>
        </Field>
        <AddStepFields draft={draft} setDraft={setDraft} agents={agents} subAgencies={subAgencies} returnOptions={returnOptions} />
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onSubmit} disabled={disabled}>
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}

function _TerminalDetail({ label, subtitle }: { label: string; subtitle: string }) {
  return (
    <div style={{ padding: 20, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
      <div style={sectionLabel}>Flow</div>
      <div style={{ fontWeight: 600, color: 'var(--lk-fg)', fontSize: 14, marginBottom: 4 }}>{label}</div>
      <div>{subtitle}</div>
    </div>
  );
}
