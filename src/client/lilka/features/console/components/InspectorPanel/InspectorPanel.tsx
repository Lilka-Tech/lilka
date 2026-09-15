import type React from 'react';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Field } from '@/client/lilka/components/molecules/Field';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { pickAgentAvatar, pickAgentColor, SYNTHETIC_END_ID, SYNTHETIC_START_ID } from '../../utils/agency-ui.helpers';

type StepKind = 'agent' | 'parallel' | 'subagency';
type BranchKind = 'agent' | 'subagency';

interface AddStepDraft {
  kind: StepKind;
  agentId: string;
  subAgencyId: string;
  task: string;
  allowedNextStepIds: string[];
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

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: 12,
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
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
  return [...steps].sort((a, b) => a.id.localeCompare(b.id));
}

function getStepKind(step: StepResponse, steps: StepResponse[]): StepKind {
  if (steps.some((candidate) => candidate.parentId === step.id)) return 'parallel';
  if (step.subAgencyId) return 'subagency';
  return 'agent';
}

function getBranchKind(step: StepResponse): BranchKind {
  return step.subAgencyId ? 'subagency' : 'agent';
}

function stepKindLabel(kind: StepKind): string {
  if (kind === 'parallel') return uiText('components.parallel.d4e975');
  if (kind === 'subagency') return uiText('console.subagency.d2f342');
  return uiText('components.agent.354b2d');
}

function defaultAddDraft(agents: AgentResponse[], agencies: AgencyResponse[], currentAgencyId: string, allowedNextStepIds: string[] = []): AddStepDraft {
  const subAgencyId = agencies.find((agency) => agency.id !== currentAgencyId)?.id ?? '';
  return {
    kind: 'agent',
    agentId: agents[0]?.id ?? '',
    subAgencyId,
    task: '',
    allowedNextStepIds,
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

function AllowedNextStepCheckboxes({
  options,
  selectedIds,
  onChange,
  hint,
}: {
  options: StepResponse[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  hint?: string;
}) {
  return (
    <Field label={uiText('components.allowed.paths.optional.e71c31')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {options.map((candidate) => {
          const checked = selectedIds.includes(candidate.id);
          return (
            <label key={candidate.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--lk-fg-2)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => {
                  onChange(e.target.checked ? [...selectedIds, candidate.id] : selectedIds.filter((id) => id !== candidate.id));
                }}
              />
              {candidate.name}
            </label>
          );
        })}
        {options.length === 0 && <span style={{ fontSize: 11, color: 'var(--lk-fg-4)' }}>{uiText('console.no.steps.available.377279')}</span>}
        {hint ? <div style={hintStyle}>{hint}</div> : null}
      </div>
    </Field>
  );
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
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { enabled: !!agencyId, staleTime: 30_000 });
  const projectId = (agencyQuery.data as AgencyResponse | undefined)?.projectId ?? null;
  // biome-ignore lint/style/noNonNullAssertion: guarded by enabled: !!projectId
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId: projectId! }, { enabled: !!projectId });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const [name, setName] = useState('');
  const [task, setTask] = useState('');
  const [addDraft, setAddDraft] = useState<AddStepDraft>(() => defaultAddDraft([], [], agencyId));
  const [branchDraft, setBranchDraft] = useState<AddBranchDraft>(() => defaultBranchDraft([], [], agencyId));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const steps: StepResponse[] = (stepsQuery.data ?? []) as StepResponse[];
  const agents: AgentResponse[] = (agentsQuery.data ?? []) as AgentResponse[];
  const agencies: AgencyResponse[] = (agenciesQuery.data ?? []) as AgencyResponse[];
  const availableSubAgencies = useMemo(() => agencies.filter((agency) => agency.id !== agencyId), [agencies, agencyId]);
  const step = steps.find((item) => item.id === selectedStepId);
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

  const nextSequentialStep = useMemo(() => {
    if (!step) return null;
    const anchor = step.parentId ? steps.find((candidate) => candidate.id === step.parentId) : step;
    if (!anchor) return null;
    const anchorIndex = rootSteps.findIndex((candidate) => candidate.id === anchor.id);
    return rootSteps[anchorIndex + 1] ?? null;
  }, [rootSteps, step, steps]);

  useEffect(() => {
    if (!step) return;
    setName(step.name ?? '');
    setTask(step.description ?? '');
    setAddDraft(defaultAddDraft(agents, agencies, agencyId, [nextSequentialStep?.id].filter(Boolean) as string[]));
    setBranchDraft(defaultBranchDraft(agents, agencies, agencyId));
    setErrorMessage(null);
    setSavedMessage(null);
  }, [agencyId, agencies, agents, nextSequentialStep, step]);

  const invalidateFlow = () => {
    void utils.stepRouter.queryStepsByAgency.invalidate(agencyId);
    void utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
    void utils.agencyRouter.queryAgencies.invalidate();
  };

  const createStep = trpc.stepRouter.createStep.useMutation({
    onSuccess: invalidateFlow,
    onError: (error) => setErrorMessage(error.message || uiText('console.could.not.create.the.step.27d31b')),
  });

  const updateStep = trpc.stepRouter.updateStep.useMutation({
    onSuccess: invalidateFlow,
    onError: (error) => setErrorMessage(error.message || uiText('console.could.not.update.the.step.18286b')),
  });

  const deleteStep = trpc.stepRouter.deleteStep.useMutation({
    onSuccess: () => {
      invalidateFlow();
      onStepDeleted?.();
    },
    onError: (error) => setErrorMessage(error.message || uiText('console.could.not.remove.the.step.82522a')),
  });

  const applyModelConfig = trpc.stepRouter.applyModelConfigToAgencyAgents.useMutation({
    onSuccess: (result) => {
      invalidateFlow();
      if (projectId) void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      setErrorMessage(null);
      setSavedMessage(uiText('console.model.and.fallbacks.applied.to.agent.s.c033ed', { value0: result.updatedAgentIds.length }));
    },
    onError: (error) => setErrorMessage(error.message || uiText('console.could.not.apply.the.model.and.fallbacks.abd077')),
  });

  const assignedAgent = step?.agentId ? agentMap.get(step.agentId) : undefined;
  const assignedAgency = step?.subAgencyId ? agencyMap.get(step.subAgencyId) : undefined;
  const color = pickAgentColor(step?.agentId ?? step?.subAgencyId ?? step?.id ?? agencyId);
  const avatar = pickAgentAvatar(assignedAgent?.name ?? assignedAgency?.name ?? step?.name ?? 'P');
  const canDeleteStep = !!step && parallelChildren.length === 0;
  const canCreate = createStep.isPending || updateStep.isPending || deleteStep.isPending || applyModelConfig.isPending;

  const buildStepName = (kind: StepKind, draft: AddStepDraft): string => {
    if (kind === 'agent') return agentMap.get(draft.agentId)?.name ?? uiText('components.agent.354b2d');
    if (kind === 'subagency') return agencyMap.get(draft.subAgencyId)?.name ?? uiText('console.subagency.d2f342');
    return uiText('components.parallel.d4e975');
  };

  const createRootStep = async (draft: AddStepDraft) => {
    const base = { agencyId };
    if (draft.kind === 'agent') {
      if (!draft.agentId) return setErrorMessage(uiText('console.select.the.agent.for.the.new.step.df2978'));
      const created = await createStep.mutateAsync({
        ...base,
        name: buildStepName('agent', draft),
        agentId: draft.agentId,
        description: draft.task,
        allowedNextStepIds: draft.allowedNextStepIds,
      });
      onStepCreated?.(created.id);
      return;
    }
    if (draft.kind === 'subagency') {
      if (!draft.subAgencyId) return setErrorMessage(uiText('console.select.the.subagency.for.the.new.step.63e6fb'));
      const created = await createStep.mutateAsync({
        ...base,
        name: buildStepName('subagency', draft),
        subAgencyId: draft.subAgencyId,
        description: draft.task,
        allowedNextStepIds: draft.allowedNextStepIds,
      });
      onStepCreated?.(created.id);
      return;
    }
    if (draft.branchKind === 'agent' && !draft.branchAgentId) return setErrorMessage(uiText('console.select.the.agent.for.the.first.branch.63d37d'));
    if (draft.branchKind === 'subagency' && !draft.branchSubAgencyId)
      return setErrorMessage(uiText('console.select.the.subagency.for.the.first.branch.0c295d'));
    const parent = await createStep.mutateAsync({
      ...base,
      name: uiText('components.parallel.d4e975'),
      allowedNextStepIds: draft.allowedNextStepIds,
    });
    const branchPayload =
      draft.branchKind === 'subagency'
        ? {
            name: agencyMap.get(draft.branchSubAgencyId)?.name ?? uiText('console.parallel.subagency.cce329'),
            subAgencyId: draft.branchSubAgencyId,
          }
        : {
            name: agentMap.get(draft.branchAgentId)?.name ?? uiText('console.parallel.agent.a21cf4'),
            agentId: draft.branchAgentId,
          };
    await createStep.mutateAsync({
      agencyId,
      parentId: parent.id,
      description: draft.branchTask,
      ...branchPayload,
    });
    onStepCreated?.(parent.id);
  };

  const addRootStep = async () => {
    setErrorMessage(null);
    try {
      await createRootStep(addDraft);
    } catch {
      /* handled by mutation onError */
    }
  };

  if (!selectedStepId) {
    return (
      <PipelineEntryPanel
        title={rootSteps.length === 0 ? uiText('components.first.step.912e4e') : uiText('console.new.step.db32d2')}
        message={
          rootSteps.length === 0 ? uiText('components.define.who.runs.the.first.step.006377') : uiText('console.add.a.step.at.the.end.of.the.sequence.b0fe05')
        }
        actionLabel={rootSteps.length === 0 ? uiText('console.create.first.step.401b6f') : uiText('console.add.step.7047dc')}
        draft={addDraft}
        setDraft={setAddDraft}
        agents={agents}
        subAgencies={availableSubAgencies}
        allowedNextOptions={rootSteps}
        errorMessage={errorMessage}
        disabled={canCreate}
        onSubmit={() => void addRootStep()}
      />
    );
  }

  if (selectedStepId === SYNTHETIC_START_ID || selectedStepId === SYNTHETIC_END_ID) {
    const isStart = selectedStepId === SYNTHETIC_START_ID;
    return (
      <PipelineEntryPanel
        title={isStart ? uiText('components.input.73f831') : uiText('components.output.70db5e')}
        message={isStart ? uiText('console.execution.starting.point.47a2be') : uiText('console.final.result.of.the.sequence.ff9754')}
        actionLabel={isStart && rootSteps.length === 0 ? uiText('console.create.first.step.401b6f') : uiText('console.add.step.7047dc')}
        draft={addDraft}
        setDraft={setAddDraft}
        agents={agents}
        subAgencies={availableSubAgencies}
        allowedNextOptions={rootSteps}
        errorMessage={errorMessage}
        disabled={canCreate}
        onSubmit={() => void addRootStep()}
      />
    );
  }

  if (!step || !stepKind) {
    return <EmptyState message={uiText('console.step.not.found.in.this.agency.b6583e')} />;
  }

  const commitTextFields = () => {
    if (!name.trim()) {
      setName(step.name);
      return;
    }
    if (name === step.name && task === (step.description ?? '')) return;
    updateStep.mutate({ id: step.id, name: name.trim(), description: task });
  };

  const changeKind = (nextKind: StepKind) => {
    if (nextKind === stepKind) return;
    if (parallelChildren.length > 0 && nextKind !== 'parallel') {
      setErrorMessage(uiText('console.remove.the.parallel.branches.before.changing.this.step.s.5ca1af'));
      return;
    }
    setErrorMessage(null);
    if (nextKind === 'agent') {
      if (!agents[0]?.id) return setErrorMessage(uiText('console.create.an.agent.before.changing.this.step.to.an.7132e4'));
      updateStep.mutate({ id: step.id, name: name.trim() || uiText('components.agent.354b2d'), agentId: agents[0].id, subAgencyId: null });
      return;
    }
    if (nextKind === 'subagency') {
      if (!availableSubAgencies[0]?.id) return setErrorMessage(uiText('console.create.another.agency.before.changing.this.step.to.a.787c04'));
      updateStep.mutate({
        id: step.id,
        name: name.trim() || uiText('console.subagency.d2f342'),
        agentId: null,
        subAgencyId: availableSubAgencies[0].id,
      });
      return;
    }
    updateStep.mutate({ id: step.id, name: name.trim() || uiText('components.parallel.d4e975'), agentId: null, subAgencyId: null });
  };

  const updateAgentStep = (agentId: string) => {
    const agent = agentMap.get(agentId);
    updateStep.mutate({ id: step.id, agentId, subAgencyId: null, name: name.trim() || agent?.name || uiText('components.agent.354b2d') });
  };

  const updateSubAgencyStep = (subAgencyId: string) => {
    const subAgency = agencyMap.get(subAgencyId);
    updateStep.mutate({
      id: step.id,
      agentId: null,
      subAgencyId,
      name: name.trim() || subAgency?.name || uiText('console.subagency.d2f342'),
    });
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

  const getParallelParent = (): StepResponse => (step.parentId ? (steps.find((candidate) => candidate.id === step.parentId) ?? step) : step);

  const addNextStep = async () => {
    setErrorMessage(null);
    const base = { agencyId };
    try {
      if (addDraft.kind === 'agent') {
        if (!addDraft.agentId) return setErrorMessage(uiText('console.select.the.agent.for.the.next.step.82622b'));
        const created = await createStep.mutateAsync({
          ...base,
          name: buildStepName('agent', addDraft),
          agentId: addDraft.agentId,
          description: addDraft.task,
          allowedNextStepIds: addDraft.allowedNextStepIds,
        });
        onStepCreated?.(created.id);
        return;
      }
      if (addDraft.kind === 'subagency') {
        if (!addDraft.subAgencyId) return setErrorMessage(uiText('console.select.the.subagency.for.the.next.step.127707'));
        const created = await createStep.mutateAsync({
          ...base,
          name: buildStepName('subagency', addDraft),
          subAgencyId: addDraft.subAgencyId,
          description: addDraft.task,
          allowedNextStepIds: addDraft.allowedNextStepIds,
        });
        onStepCreated?.(created.id);
        return;
      }
      if (addDraft.branchKind === 'agent' && !addDraft.branchAgentId) return setErrorMessage(uiText('console.select.the.agent.for.the.first.branch.63d37d'));
      if (addDraft.branchKind === 'subagency' && !addDraft.branchSubAgencyId)
        return setErrorMessage(uiText('console.select.the.subagency.for.the.first.branch.0c295d'));
      const parent = getParallelParent();
      const branchPayload =
        addDraft.branchKind === 'subagency'
          ? {
              name: agencyMap.get(addDraft.branchSubAgencyId)?.name ?? uiText('console.parallel.subagency.cce329'),
              subAgencyId: addDraft.branchSubAgencyId,
            }
          : {
              name: agentMap.get(addDraft.branchAgentId)?.name ?? uiText('console.parallel.agent.a21cf4'),
              agentId: addDraft.branchAgentId,
            };
      await createStep.mutateAsync({
        agencyId,
        parentId: parent.id,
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
    const payload =
      branchDraft.kind === 'subagency'
        ? {
            name: agencyMap.get(branchDraft.subAgencyId)?.name ?? uiText('console.parallel.subagency.cce329'),
            subAgencyId: branchDraft.subAgencyId,
          }
        : {
            name: agentMap.get(branchDraft.agentId)?.name ?? uiText('console.parallel.agent.a21cf4'),
            agentId: branchDraft.agentId,
          };
    if (branchDraft.kind === 'agent' && !branchDraft.agentId) return setErrorMessage(uiText('console.select.the.branch.agent.ccd35c'));
    if (branchDraft.kind === 'subagency' && !branchDraft.subAgencyId) return setErrorMessage(uiText('console.select.the.branch.subagency.6307d6'));
    try {
      const branch = await createStep.mutateAsync({
        agencyId,
        parentId: step.id,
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
        {savedMessage && <div style={{ fontSize: 12, color: 'var(--lk-ok)', lineHeight: 1.5 }}>{savedMessage}</div>}

        <div style={sectionStyle}>
          <div style={sectionLabel}>{uiText('chat.settings.cfe85a')}</div>
          <Field label={uiText('console.step.type.e36f0a')}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              {(['agent', 'parallel', 'subagency'] as StepKind[]).map((kind) => (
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

          <Field label={uiText('console.identity.name.7737ea')}>
            <input
              aria-label={uiText('console.step.name.b9fe22')}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onBlur={commitTextFields}
              style={inputStyle}
            />
          </Field>
        </div>

        <div style={sectionStyle}>
          <div style={sectionLabel}>{uiText('console.execution.52a6ac')}</div>
          {stepKind === 'agent' && (
            <>
              <Field label={uiText('console.responsible.agent.06aeaf')}>
                <SelectWrap>
                  <select
                    className="lk-select lk-control-compact"
                    aria-label={uiText('console.step.agent.e190e8')}
                    value={step.agentId ?? ''}
                    onChange={(event) => updateAgentStep(event.target.value)}
                  >
                    <option value="">{uiText('console.select.an.agent.203cc6')}</option>
                    {agents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </SelectWrap>
              </Field>
              {step.agentId ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={applyModelConfig.isPending}
                  onClick={() =>
                    applyModelConfig.mutate({
                      agencyId,
                      sourceAgentId: step.agentId as string,
                    })
                  }
                >
                  {applyModelConfig.isPending ? uiText('components.applying.4a4306') : uiText('console.apply.model.and.fallbacks.to.all.agents.98aa54')}
                </Button>
              ) : null}
              <Field label={uiText('console.instructions.task.9851f8')}>
                <textarea
                  aria-label={uiText('console.agent.task.5e88c3')}
                  value={task}
                  onChange={(event) => setTask(event.target.value)}
                  onBlur={commitTextFields}
                  style={textareaStyle}
                  placeholder={uiText('console.describe.what.this.agent.should.do.in.this.step.526009')}
                />
              </Field>
            </>
          )}

          {stepKind === 'subagency' && (
            <>
              <Field label={uiText('console.target.subagency.d753e6')}>
                <SelectWrap>
                  <select
                    className="lk-select lk-control-compact"
                    aria-label={uiText('console.step.subagency.d5832d')}
                    value={step.subAgencyId ?? ''}
                    onChange={(event) => updateSubAgencyStep(event.target.value)}
                  >
                    <option value="">{uiText('console.select.a.subagency.d7c2cd')}</option>
                    {availableSubAgencies.map((agency) => (
                      <option key={agency.id} value={agency.id}>
                        {agency.name}
                      </option>
                    ))}
                  </select>
                </SelectWrap>
              </Field>
              <Field label={uiText('console.subagency.goal.298379')}>
                <textarea
                  aria-label={uiText('console.subagency.task.2e9fc0')}
                  value={task}
                  onChange={(event) => setTask(event.target.value)}
                  onBlur={commitTextFields}
                  style={textareaStyle}
                  placeholder={uiText('console.describe.what.this.team.should.deliver.093800')}
                />
              </Field>
            </>
          )}

          {stepKind === 'parallel' && (
            <div style={{ display: 'grid', gap: 16 }}>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>
                {uiText('console.these.members.will.execute.their.tasks.simultaneously.6c0032')}
              </div>
              {parallelChildren.length === 0 ? <div style={hintStyle}>{uiText('console.no.parallel.members.added.256392')}</div> : null}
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
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--lk-fg-4)' }}>
                  {uiText('console.new.parallel.member.446a72')}
                </div>
                <Field label={uiText('console.type.6cc619')}>
                  <SelectWrap>
                    <select
                      className="lk-select lk-control-compact"
                      aria-label={uiText('console.type.of.branch.to.add.c78984')}
                      value={branchDraft.kind}
                      onChange={(event) => setBranchDraft((current) => ({ ...current, kind: event.target.value as BranchKind }))}
                    >
                      <option value="agent">{uiText('components.agent.354b2d')}</option>
                      <option value="subagency">{uiText('console.subagency.d2f342')}</option>
                    </select>
                  </SelectWrap>
                </Field>
                {branchDraft.kind === 'agent' ? (
                  <Field label={uiText('components.agent.354b2d')}>
                    <SelectWrap>
                      <select
                        className="lk-select lk-control-compact"
                        aria-label={uiText('console.agent.for.the.new.branch.420301')}
                        value={branchDraft.agentId}
                        onChange={(event) => setBranchDraft((current) => ({ ...current, agentId: event.target.value }))}
                      >
                        <option value="">{uiText('console.select.an.agent.203cc6')}</option>
                        {agents.map((agent) => (
                          <option key={agent.id} value={agent.id}>
                            {agent.name}
                          </option>
                        ))}
                      </select>
                    </SelectWrap>
                  </Field>
                ) : (
                  <Field label={uiText('console.subagency.d2f342')}>
                    <SelectWrap>
                      <select
                        className="lk-select lk-control-compact"
                        aria-label={uiText('console.subagency.for.the.new.branch.675546')}
                        value={branchDraft.subAgencyId}
                        onChange={(event) => setBranchDraft((current) => ({ ...current, subAgencyId: event.target.value }))}
                      >
                        <option value="">{uiText('console.select.a.subagency.d7c2cd')}</option>
                        {availableSubAgencies.map((agency) => (
                          <option key={agency.id} value={agency.id}>
                            {agency.name}
                          </option>
                        ))}
                      </select>
                    </SelectWrap>
                  </Field>
                )}
                <Field label={uiText('components.task.839905')}>
                  <textarea
                    aria-label={uiText('console.branch.task.to.add.ecf863')}
                    value={branchDraft.task}
                    onChange={(event) => setBranchDraft((current) => ({ ...current, task: event.target.value }))}
                    style={{ ...textareaStyle, minHeight: 60 }}
                  />
                </Field>
                <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => void addParallelBranch()} disabled={canCreate}>
                  {uiText('console.add.to.parallel.75b9ad')}
                </Button>
              </div>
            </div>
          )}

          {stepKind !== 'parallel' ? (
            <AllowedNextStepCheckboxes
              options={rootSteps.filter((candidate) => candidate.id !== step.id)}
              selectedIds={step.allowedNextStepIds ?? []}
              onChange={(newIds) => updateStep.mutate({ id: step.id, allowedNextStepIds: newIds })}
              hint={uiText('console.if.none.is.selected.the.flow.continues.sequentially.unless.928fa6')}
            />
          ) : (
            <AllowedNextStepCheckboxes
              options={rootSteps.filter((candidate) => candidate.id !== step.id)}
              selectedIds={step.allowedNextStepIds ?? []}
              onChange={(newIds) => updateStep.mutate({ id: step.id, allowedNextStepIds: newIds })}
              hint={uiText('console.allowed.destinations.after.this.parallel.group.completes.1c1a52')}
            />
          )}
        </div>

        <div style={sectionStyle}>
          <div style={sectionLabel}>{uiText('components.structure.c582a1')}</div>
          <div style={{ padding: 12, background: 'var(--lk-bg-2)', borderRadius: 8, border: '1px solid var(--lk-border)', display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name="Plus" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
              <div style={{ fontSize: 13, fontWeight: 700 }}>{uiText('console.insert.next.step.03cd55')}</div>
            </div>
            <Field label={uiText('console.type.6cc619')}>
              <SelectWrap>
                <select
                  className="lk-select lk-control-compact"
                  aria-label={uiText('console.new.step.type.bbf9b5')}
                  value={addDraft.kind}
                  onChange={(event) => setAddDraft((current) => ({ ...current, kind: event.target.value as StepKind }))}
                >
                  <option value="agent">{uiText('components.agent.354b2d')}</option>
                  <option value="parallel">{uiText('components.parallel.d4e975')}</option>
                  <option value="subagency">{uiText('console.subagency.d2f342')}</option>
                </select>
              </SelectWrap>
            </Field>
            <AddStepFields draft={addDraft} setDraft={setAddDraft} agents={agents} subAgencies={availableSubAgencies} allowedNextOptions={rootSteps} />
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Icon name="Plus" size="sm" />}
              onClick={() => void addNextStep()}
              disabled={canCreate}
              style={{ width: '100%' }}
            >
              {uiText('console.add.step.a16098')}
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
            {uiText('console.remove.this.step.5508ca')}
          </Button>
          {!canDeleteStep ? <div style={hintStyle}>{uiText('console.remove.the.internal.members.before.deleting.this.parallel.group.75003f')}</div> : null}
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
  allowedNextOptions,
}: {
  draft: AddStepDraft;
  setDraft: React.Dispatch<React.SetStateAction<AddStepDraft>>;
  agents: AgentResponse[];
  subAgencies: AgencyResponse[];
  allowedNextOptions: StepResponse[];
}) {
  const allowedPathsHint = uiText('console.if.none.is.selected.the.flow.continues.sequentially.ba9459');

  if (draft.kind === 'agent') {
    return (
      <>
        <Field label={uiText('components.agent.354b2d')}>
          <SelectWrap>
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('console.new.step.agent.d7de4b')}
              value={draft.agentId}
              onChange={(event) => setDraft((current) => ({ ...current, agentId: event.target.value }))}
            >
              <option value="">{uiText('console.select.an.agent.203cc6')}</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
        <Field label={uiText('components.task.839905')}>
          <textarea
            aria-label={uiText('console.new.step.task.4a8bb5')}
            value={draft.task}
            onChange={(event) => setDraft((current) => ({ ...current, task: event.target.value }))}
            style={textareaStyle}
          />
        </Field>
        <AllowedNextStepCheckboxes
          options={allowedNextOptions}
          selectedIds={draft.allowedNextStepIds}
          onChange={(allowedNextStepIds) => setDraft((current) => ({ ...current, allowedNextStepIds }))}
          hint={allowedPathsHint}
        />
      </>
    );
  }
  if (draft.kind === 'subagency') {
    return (
      <>
        <Field label={uiText('console.subagency.d2f342')}>
          <SelectWrap>
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('console.new.step.subagency.e749b7')}
              value={draft.subAgencyId}
              onChange={(event) => setDraft((current) => ({ ...current, subAgencyId: event.target.value }))}
            >
              <option value="">{uiText('console.select.a.subagency.d7c2cd')}</option>
              {subAgencies.map((agency) => (
                <option key={agency.id} value={agency.id}>
                  {agency.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
        <Field label={uiText('components.task.839905')}>
          <textarea
            aria-label={uiText('console.new.step.task.4a8bb5')}
            value={draft.task}
            onChange={(event) => setDraft((current) => ({ ...current, task: event.target.value }))}
            style={textareaStyle}
          />
        </Field>
        <AllowedNextStepCheckboxes
          options={allowedNextOptions}
          selectedIds={draft.allowedNextStepIds}
          onChange={(allowedNextStepIds) => setDraft((current) => ({ ...current, allowedNextStepIds }))}
          hint={allowedPathsHint}
        />
      </>
    );
  }
  return (
    <>
      <Field label={uiText('components.first.branch.03df54')}>
        <SelectWrap>
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('console.first.branch.type.abacf5')}
            value={draft.branchKind}
            onChange={(event) => setDraft((current) => ({ ...current, branchKind: event.target.value as BranchKind }))}
          >
            <option value="agent">{uiText('components.agent.354b2d')}</option>
            <option value="subagency">{uiText('console.subagency.d2f342')}</option>
          </select>
        </SelectWrap>
      </Field>
      {draft.branchKind === 'agent' ? (
        <Field label={uiText('components.agent.354b2d')}>
          <SelectWrap>
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('console.first.branch.agent.8014ca')}
              value={draft.branchAgentId}
              onChange={(event) => setDraft((current) => ({ ...current, branchAgentId: event.target.value }))}
            >
              <option value="">{uiText('console.select.an.agent.203cc6')}</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
      ) : (
        <Field label={uiText('console.subagency.d2f342')}>
          <SelectWrap>
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('console.first.branch.subagency.dfecaf')}
              value={draft.branchSubAgencyId}
              onChange={(event) => setDraft((current) => ({ ...current, branchSubAgencyId: event.target.value }))}
            >
              <option value="">{uiText('console.select.a.subagency.d7c2cd')}</option>
              {subAgencies.map((agency) => (
                <option key={agency.id} value={agency.id}>
                  {agency.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        </Field>
      )}
      <Field label={uiText('components.branch.task.870c72')}>
        <textarea
          aria-label={uiText('components.first.branch.task.ef5496')}
          value={draft.branchTask}
          onChange={(event) => setDraft((current) => ({ ...current, branchTask: event.target.value }))}
          style={textareaStyle}
        />
      </Field>
      <AllowedNextStepCheckboxes
        options={allowedNextOptions}
        selectedIds={draft.allowedNextStepIds}
        onChange={(allowedNextStepIds) => setDraft((current) => ({ ...current, allowedNextStepIds }))}
        hint={allowedPathsHint}
      />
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
          aria-label={uiText('console.remove.branch.8891f7')}
          onClick={onRemove}
          disabled={disabled}
        />
      </div>
      <Field label="Executor">
        <SelectWrap>
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('components.branch.executor.3d76ec')}
            value={value}
            onChange={(event) => onExecutorChange(event.target.value)}
          >
            <optgroup label={uiText('components.agents.9930c6')}>
              {agents.map((agent) => (
                <option key={agent.id} value={`agent:${agent.id}`}>
                  {agent.name}
                </option>
              ))}
            </optgroup>
            <optgroup label={uiText('console.subagencies.b5122f')}>
              {agencies.map((agency) => (
                <option key={agency.id} value={`agency:${agency.id}`}>
                  {agency.name}
                </option>
              ))}
            </optgroup>
          </select>
        </SelectWrap>
      </Field>
      <Field label={uiText('components.task.839905')}>
        <textarea
          aria-label={uiText('components.branch.task.870c72')}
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
      {message ?? uiText('console.select.a.step.in.the.flow.to.edit.its.455ca5')}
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
  allowedNextOptions,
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
  allowedNextOptions: StepResponse[];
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
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{uiText('console.input.steps.output.e96395')}</div>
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
        <Field label={uiText('console.step.type.866c69')}>
          <SelectWrap>
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('console.new.step.type.bbf9b5')}
              value={draft.kind}
              onChange={(event) => setDraft((current) => ({ ...current, kind: event.target.value as StepKind }))}
            >
              <option value="agent">{uiText('components.agent.354b2d')}</option>
              <option value="parallel">{uiText('components.parallel.d4e975')}</option>
              <option value="subagency">{uiText('console.subagency.d2f342')}</option>
            </select>
          </SelectWrap>
        </Field>
        <AddStepFields draft={draft} setDraft={setDraft} agents={agents} subAgencies={subAgencies} allowedNextOptions={allowedNextOptions} />
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onSubmit} disabled={disabled}>
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}
