import { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import styles from './LineStationsEditor.module.css';
import { computeStationLoopEdges, isTerminalStation, orderLineStations, resolveAgentModelName } from './lineStationsModel';

export interface StationSavePatch {
  name?: string;
  description?: string;
  stepKind?: 'normal' | 'quality_gate' | 'human_gate';
  agentId?: string | null;
  subAgencyId?: string | null;
  maxRetries?: number;
  allowedNextStepIds?: string[];
}

export interface LineStationsEditorProps {
  steps: StepResponse[];
  agents: AgentResponse[];
  agencies: AgencyResponse[];
  activeStepId: string | null;
  entryStepId: string | null;
  continuousLoop?: boolean;
  /** Hides the inner toolbar when the parent shell (e.g. AgencyEditorShell) already renders the unified header. */
  hideHeaderToolbar?: boolean;
  invalidAggregatorStepIds: Set<string>;
  isSaving?: boolean;
  onToggleContinuousLoop?: (enabled: boolean) => void;
  onStepClick: (stepId: string) => void;
  onAddStep: () => void;
  onSaveStep?: (id: string, patch: StationSavePatch) => void;
  onUpdateStep: (
    id: string,
    data: {
      name?: string;
      description?: string;
      stepKind?: 'normal' | 'quality_gate' | 'human_gate';
      agentId?: string | null;
      subAgencyId?: string | null;
      maxRetries?: number;
      numberOfReexecutions?: number;
    },
  ) => void;
  onDeleteStep: (id: string) => void;
  onSetEntryStep: (id: string) => void;
  onReorderStep?: (stationId: string, direction: 'up' | 'down', orderedWorkSteps: StepResponse[]) => void;
  onConnect: (sourceId: string, targetId: string) => void;
  onDisconnect: (sourceId: string, targetId: string) => void;
}

interface StationDraft {
  stepId: string;
  name: string;
  stepKind: 'normal' | 'quality_gate' | 'human_gate';
  agentId: string | null;
  subAgencyId: string | null;
  maxRetries: number;
  description: string;
  allowedNextStepIds: string[];
}

function stationKindLabel(step: StepResponse, hasParallelChildren: boolean): string {
  if (step.stepKind === 'final') return uiText('lines.stations.terminalBadge');
  if (step.stepKind === 'fail') return uiText('lines.stations.terminalBadge');
  if (step.stepKind === 'human_gate') return uiText('lines.stations.humanGateBadge');
  if (step.stepKind === 'quality_gate') return 'Quality Gate';
  if (step.subAgencyId) return 'Sub-line';
  if (hasParallelChildren) return 'Parallel';
  return 'Station';
}

function formatIndex(index: number): string {
  return String(index + 1).padStart(2, '0');
}

function draftFromStep(step: StepResponse): StationDraft {
  const stepKind: StationDraft['stepKind'] = step.stepKind === 'quality_gate' || step.stepKind === 'human_gate' ? step.stepKind : 'normal';
  return {
    stepId: step.id,
    name: step.name,
    stepKind,
    agentId: step.agentId ?? null,
    subAgencyId: step.subAgencyId ?? null,
    maxRetries: step.maxRetries ?? 3,
    description: step.description ?? '',
    allowedNextStepIds: [...(step.allowedNextStepIds ?? [])],
  };
}

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((id) => setB.has(id));
}

function isDraftDirty(draft: StationDraft | null, step: StepResponse | null): boolean {
  if (!draft || !step || draft.stepId !== step.id || isTerminalStation(step)) return false;
  const baseline = draftFromStep(step);
  return (
    draft.name.trim() !== baseline.name.trim() ||
    draft.stepKind !== baseline.stepKind ||
    draft.agentId !== baseline.agentId ||
    draft.subAgencyId !== baseline.subAgencyId ||
    draft.maxRetries !== baseline.maxRetries ||
    draft.description !== baseline.description ||
    !sameIdSet(draft.allowedNextStepIds, baseline.allowedNextStepIds)
  );
}

export function LineStationsEditor({
  steps,
  agents,
  agencies,
  activeStepId,
  entryStepId,
  continuousLoop = false,
  hideHeaderToolbar = false,
  invalidAggregatorStepIds,
  isSaving = false,
  onToggleContinuousLoop,
  onStepClick,
  onAddStep,
  onSaveStep,
  onUpdateStep,
  onDeleteStep,
  onSetEntryStep,
  onReorderStep,
  onConnect,
  onDisconnect,
}: LineStationsEditorProps) {
  const fieldIdPrefix = useId();

  const { orderedSteps, workSteps, terminalSteps, childrenByParent } = useMemo(() => {
    const children = new Map<string, StepResponse[]>();
    const roots: StepResponse[] = [];
    for (const step of steps) {
      if (step.parentId) {
        const list = children.get(step.parentId) ?? [];
        list.push(step);
        children.set(step.parentId, list);
      } else {
        roots.push(step);
      }
    }
    const ordered = orderLineStations(roots, entryStepId);
    return {
      orderedSteps: ordered,
      workSteps: ordered.filter((step) => !isTerminalStation(step)),
      terminalSteps: ordered.filter((step) => isTerminalStation(step)),
      childrenByParent: children,
    };
  }, [steps, entryStepId]);

  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    for (let idx = 0; idx < orderedSteps.length; idx += 1) {
      map.set(orderedSteps[idx].id, idx);
    }
    return map;
  }, [orderedSteps]);

  const agentById = useMemo(() => new Map<string, AgentResponse>(agents.map((agent) => [agent.id, agent])), [agents]);
  const loopEdges = useMemo(() => computeStationLoopEdges(workSteps), [workSteps]);

  const resolvedSelectedId = useMemo(() => {
    if (activeStepId && orderedSteps.some((step) => step.id === activeStepId)) return activeStepId;
    if (entryStepId && orderedSteps.some((step) => step.id === entryStepId)) return entryStepId;
    return workSteps[0]?.id ?? orderedSteps[0]?.id ?? null;
  }, [activeStepId, entryStepId, orderedSteps, workSteps]);

  const selectedStep = useMemo(() => orderedSteps.find((step) => step.id === resolvedSelectedId) ?? null, [orderedSteps, resolvedSelectedId]);

  const [draft, setDraft] = useState<StationDraft | null>(() => (selectedStep ? draftFromStep(selectedStep) : null));

  // Reset inspector draft whenever the selected station or its persisted server snapshot changes.
  const selectedStepFingerprint = selectedStep
    ? JSON.stringify([
        selectedStep.id,
        selectedStep.name,
        selectedStep.stepKind,
        selectedStep.agentId ?? null,
        selectedStep.subAgencyId ?? null,
        selectedStep.maxRetries ?? 3,
        selectedStep.description ?? '',
        selectedStep.allowedNextStepIds ?? [],
      ])
    : '';

  useEffect(() => {
    if (!selectedStepFingerprint || !selectedStep) {
      setDraft(null);
      return;
    }
    setDraft(draftFromStep(selectedStep));
  }, [selectedStepFingerprint, selectedStep]);

  const activeDraft = selectedStep && draft?.stepId === selectedStep.id ? draft : selectedStep ? draftFromStep(selectedStep) : null;
  const dirty = isDraftDirty(activeDraft, selectedStep);

  const handleSaveDraft = () => {
    if (!selectedStep || !activeDraft || !dirty) return;
    const trimmedName = activeDraft.name.trim() || selectedStep.name;
    const patch: StationSavePatch = {
      name: trimmedName,
      description: activeDraft.description,
      stepKind: activeDraft.stepKind,
      agentId: activeDraft.stepKind === 'human_gate' ? null : activeDraft.agentId,
      subAgencyId: activeDraft.subAgencyId,
      maxRetries: activeDraft.maxRetries,
      allowedNextStepIds: activeDraft.allowedNextStepIds,
    };

    if (onSaveStep) {
      onSaveStep(selectedStep.id, patch);
      return;
    }

    onUpdateStep(selectedStep.id, {
      name: patch.name,
      description: patch.description,
      stepKind: patch.stepKind,
      agentId: patch.agentId,
      subAgencyId: patch.subAgencyId,
      maxRetries: patch.maxRetries,
    });
    const prevTargets = new Set(selectedStep.allowedNextStepIds ?? []);
    const nextTargets = new Set(activeDraft.allowedNextStepIds);
    for (const targetId of nextTargets) {
      if (!prevTargets.has(targetId)) onConnect(selectedStep.id, targetId);
    }
    for (const targetId of prevTargets) {
      if (!nextTargets.has(targetId)) onDisconnect(selectedStep.id, targetId);
    }
  };

  const handleCancelDraft = () => {
    if (selectedStep) setDraft(draftFromStep(selectedStep));
  };

  const toggleDraftTarget = (targetId: string) => {
    if (!activeDraft) return;
    const exists = activeDraft.allowedNextStepIds.includes(targetId);
    const nextTargets = exists ? activeDraft.allowedNextStepIds.filter((id) => id !== targetId) : [...activeDraft.allowedNextStepIds, targetId];
    setDraft({ ...activeDraft, allowedNextStepIds: nextTargets });
  };

  const renderInspector = () => {
    if (!selectedStep || !activeDraft) {
      return (
        <aside className={styles.inspector} aria-label={uiText('lines.stations.inspectorTitle')}>
          <div className={styles.inspectorEmpty}>{uiText('lines.stations.selectStationHint')}</div>
        </aside>
      );
    }

    const idx = indexById.get(selectedStep.id) ?? 0;
    const isEntry = entryStepId === selectedStep.id;
    const isTerminal = isTerminalStation(selectedStep);
    const isInvalid = invalidAggregatorStepIds.has(selectedStep.id);
    const parallelChildren = childrenByParent.get(selectedStep.id) ?? [];
    const allowedTargets = new Set(activeDraft.allowedNextStepIds);

    const forwardTargets = orderedSteps.filter((candidate) => {
      if (candidate.id === selectedStep.id) return false;
      if (candidate.stepKind === 'fail') return false;
      if (candidate.stepKind === 'final') return !continuousLoop;
      return (indexById.get(candidate.id) ?? 0) > idx;
    });
    const returnTargets = orderedSteps.filter((candidate) => {
      if (candidate.id === selectedStep.id || isTerminalStation(candidate)) return false;
      return (indexById.get(candidate.id) ?? 0) < idx;
    });
    const failureTargets = orderedSteps.filter((candidate) => candidate.id !== selectedStep.id && candidate.stepKind === 'fail');

    const assignedAgent = activeDraft.agentId ? agentById.get(activeDraft.agentId) : undefined;
    const assignedModelName = resolveAgentModelName(assignedAgent);

    const nameInputId = `${fieldIdPrefix}-name-${selectedStep.id}`;
    const kindSelectId = `${fieldIdPrefix}-kind-${selectedStep.id}`;
    const agentSelectId = `${fieldIdPrefix}-agent-${selectedStep.id}`;
    const subLineSelectId = `${fieldIdPrefix}-subline-${selectedStep.id}`;
    const retriesInputId = `${fieldIdPrefix}-retries-${selectedStep.id}`;
    const descInputId = `${fieldIdPrefix}-desc-${selectedStep.id}`;

    const renderTargetGroup = (label: string, targets: StepResponse[], mode: 'forward' | 'return' | 'failure') => {
      if (targets.length === 0) return null;
      const glyph = mode === 'return' ? '↩' : mode === 'failure' ? '×' : '→';
      return (
        <div className={styles.targetGroup}>
          <span className={styles.targetGroupLabel}>{label}</span>
          <div className={styles.targetChips}>
            {targets.map((target) => {
              const targetIdx = indexById.get(target.id) ?? 0;
              const isConnected = allowedTargets.has(target.id);
              const activeClass =
                mode === 'return' ? styles.targetChipReturnActive : mode === 'failure' ? styles.targetChipFailureActive : styles.targetChipForwardActive;
              return (
                <button
                  key={target.id}
                  type="button"
                  className={[styles.targetChip, isConnected ? activeClass : ''].filter(Boolean).join(' ')}
                  aria-pressed={isConnected}
                  disabled={isSaving}
                  onClick={() => toggleDraftTarget(target.id)}
                >
                  <span aria-hidden="true" className={styles.targetGlyph}>
                    {glyph}
                  </span>
                  <span>
                    {formatIndex(targetIdx)} {target.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );
    };

    return (
      <aside className={styles.inspector} aria-label={uiText('lines.stations.inspectorTitle')}>
        <div className={styles.inspectorHeader}>
          <div className={styles.inspectorTitleGroup}>
            <span className={styles.indexCode}>{formatIndex(idx)}</span>
            <span className={styles.inspectorHeading}>{selectedStep.name}</span>
            <span className={styles.inlineTag}>{stationKindLabel(selectedStep, parallelChildren.length > 0)}</span>
            {isEntry ? <span className={styles.entryTag}>{uiText('lines.stations.entryBadge')}</span> : null}
          </div>

          <div className={styles.headerActions}>
            {!isEntry && !isTerminal ? (
              <Button variant="ghost" size="sm" disabled={isSaving} onClick={() => onSetEntryStep(selectedStep.id)}>
                {uiText('decisionFlow.setEntry')}
              </Button>
            ) : null}
            {!isTerminal ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={`Remover station ${selectedStep.name}`}
                disabled={isSaving}
                onClick={() => onDeleteStep(selectedStep.id)}
              >
                <Icon name="Trash" size="sm" />
              </Button>
            ) : null}
          </div>
        </div>

        {isTerminal ? (
          <div className={styles.terminalInspectorBody}>
            <p className={styles.terminalHint}>
              {continuousLoop && selectedStep.stepKind === 'final'
                ? uiText('lines.stations.continuousLoopHint')
                : selectedStep.description || uiText('lines.stations.terminalReadOnlyHint')}
            </p>
          </div>
        ) : (
          <>
            <div className={styles.inspectorBody}>
              <div className={styles.field}>
                <label htmlFor={nameInputId} className={styles.fieldLabel}>
                  {uiText('lines.stations.nameLabel')}
                </label>
                <input
                  id={nameInputId}
                  type="text"
                  className={styles.textControl}
                  value={activeDraft.name}
                  disabled={isSaving}
                  onChange={(event) => setDraft({ ...activeDraft, name: event.target.value })}
                />
              </div>

              <div className={styles.fieldsGrid}>
                {!activeDraft.subAgencyId && parallelChildren.length === 0 ? (
                  <div className={styles.field}>
                    <label htmlFor={kindSelectId} className={styles.fieldLabel}>
                      {uiText('lines.stations.kindLabel')}
                    </label>
                    <select
                      id={kindSelectId}
                      className={styles.selectControl}
                      value={activeDraft.stepKind}
                      disabled={isSaving}
                      onChange={(event) => {
                        const nextKind = event.target.value as StationDraft['stepKind'];
                        setDraft({
                          ...activeDraft,
                          stepKind: nextKind,
                          agentId: nextKind === 'human_gate' ? null : (activeDraft.agentId ?? agents[0]?.id ?? null),
                        });
                      }}
                    >
                      <option value="normal">{uiText('lines.stations.kindNormal')}</option>
                      <option value="quality_gate">{uiText('lines.stations.kindQualityGate')}</option>
                      <option value="human_gate">{uiText('lines.stations.kindHumanGate')}</option>
                    </select>
                  </div>
                ) : null}

                <div className={styles.field}>
                  <label htmlFor={retriesInputId} className={styles.fieldLabel}>
                    Max retries
                  </label>
                  <input
                    id={retriesInputId}
                    type="number"
                    min={1}
                    max={10}
                    className={styles.numberControl}
                    value={activeDraft.maxRetries}
                    disabled={isSaving}
                    onChange={(event) => {
                      const next = Number.parseInt(event.target.value, 10);
                      if (Number.isFinite(next) && next >= 1 && next <= 10) {
                        setDraft({ ...activeDraft, maxRetries: next });
                      }
                    }}
                  />
                </div>
              </div>

              {!activeDraft.subAgencyId && parallelChildren.length === 0 && activeDraft.stepKind !== 'human_gate' ? (
                <div className={styles.field}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor={agentSelectId} className={styles.fieldLabel}>
                      {uiText('console.responsible.agent.06aeaf')}
                    </label>
                    {assignedModelName ? <span className={styles.modelMeta}>{assignedModelName}</span> : null}
                  </div>
                  <select
                    id={agentSelectId}
                    className={styles.selectControl}
                    value={activeDraft.agentId ?? ''}
                    disabled={isSaving}
                    onChange={(event) => setDraft({ ...activeDraft, agentId: event.target.value || null })}
                  >
                    <option value="">{uiText('lines.stations.noAgentAssigned')}</option>
                    {agents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {activeDraft.subAgencyId ? (
                <div className={styles.field}>
                  <label htmlFor={subLineSelectId} className={styles.fieldLabel}>
                    {uiText('lines.stations.linkedSubLine')}
                  </label>
                  <select
                    id={subLineSelectId}
                    className={styles.selectControl}
                    value={activeDraft.subAgencyId}
                    disabled={isSaving}
                    onChange={(event) => setDraft({ ...activeDraft, subAgencyId: event.target.value || null })}
                  >
                    {agencies.map((agency) => (
                      <option key={agency.id} value={agency.id}>
                        {agency.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className={styles.field}>
                <label htmlFor={descInputId} className={styles.fieldLabel}>
                  {uiText('lines.stations.objectiveLabel')}
                </label>
                <textarea
                  id={descInputId}
                  className={styles.descriptionArea}
                  placeholder={uiText('lines.stations.objectivePlaceholder')}
                  value={activeDraft.description}
                  disabled={isSaving}
                  onChange={(event) => setDraft({ ...activeDraft, description: event.target.value })}
                />
              </div>

              {parallelChildren.length > 0 ? (
                <div className={styles.parallelChildrenBox}>
                  <span className={styles.fieldLabel}>
                    {uiText('lines.stations.parallelTracksPrefix')}
                    {parallelChildren.length})
                  </span>
                  {parallelChildren.map((child) => {
                    const childAgent = child.agentId ? agentById.get(child.agentId) : undefined;
                    return (
                      <div key={child.id} className={styles.parallelChildRow}>
                        <span>
                          <strong>{child.name}</strong>
                          {child.description ? ` — ${child.description}` : ''}
                        </span>
                        <span className={styles.inlineTag}>{childAgent?.name ?? 'Sem agente'}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              <div className={styles.routesSection}>
                <span className={styles.fieldLabel}>{uiText('lines.stations.allowedTargetsLabel')}</span>
                <div className={styles.targetGroups}>
                  {renderTargetGroup(uiText('lines.stations.groupForward'), forwardTargets, 'forward')}
                  {renderTargetGroup(uiText('lines.stations.groupReturn'), returnTargets, 'return')}
                  {renderTargetGroup(uiText('lines.stations.groupFailure'), failureTargets, 'failure')}
                </div>
              </div>

              {isInvalid ? (
                <div role="alert" className={styles.validationHint}>
                  {uiText('lines.stations.singleExitHint')}
                </div>
              ) : null}
            </div>

            <div className={styles.inspectorFooter}>
              <span className={styles.dirtyHint}>{dirty ? uiText('lines.stations.unsavedChanges') : ''}</span>
              <div className={styles.footerActions}>
                <Button variant="ghost" size="sm" disabled={!dirty || isSaving} onClick={handleCancelDraft}>
                  {uiText('lines.stations.cancelChanges')}
                </Button>
                <Button variant="primary" size="sm" disabled={!dirty || isSaving} onClick={handleSaveDraft}>
                  {uiText('lines.stations.saveChanges')}
                </Button>
              </div>
            </div>
          </>
        )}
      </aside>
    );
  };

  return (
    <div className={styles.root}>
      {!hideHeaderToolbar ? (
        <div className={styles.toolbar}>
          <div className={styles.toolbarMeta}>
            <Text as="strong" size={13}>
              {orderedSteps.length} {uiText('lines.stations.stationsMetaCount')}
            </Text>
            {onToggleContinuousLoop ? (
              <button
                type="button"
                className={styles.inlineLoopToggle}
                aria-pressed={continuousLoop}
                disabled={isSaving}
                onClick={() => onToggleContinuousLoop(!continuousLoop)}
              >
                <span aria-hidden="true">{continuousLoop ? '↩' : '→'}</span>
                <span>{continuousLoop ? uiText('lines.stations.continuousLoopCap') : 'Finite flow'}</span>
              </button>
            ) : null}
          </div>
          <Button variant="default" size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled={isSaving} onClick={onAddStep}>
            {uiText('lines.stations.add')}
          </Button>
        </div>
      ) : null}

      {orderedSteps.length === 0 ? (
        <div className={styles.emptyState}>{uiText('lines.stations.empty')}</div>
      ) : (
        <>
          {/* 1. Minimalist Horizontal Production Line Track */}
          <nav className={styles.railPanel} aria-label={uiText('lines.stations.railAria')}>
            <ol className={styles.railTrack}>
              {workSteps.map((step, idx) => {
                const isEntry = entryStepId === step.id;
                const isSelected = resolvedSelectedId === step.id;
                const isInvalid = invalidAggregatorStepIds.has(step.id);
                const nextWorkStep = workSteps[idx + 1];
                const connectsForward = Boolean(nextWorkStep && (step.allowedNextStepIds ?? []).includes(nextWorkStep.id));

                return (
                  <li key={step.id} className={styles.railItem}>
                    <button
                      type="button"
                      className={[
                        styles.railStep,
                        isSelected ? styles.railStepSelected : '',
                        step.stepKind === 'quality_gate' ? styles.railStepGate : '',
                        isEntry ? styles.railStepEntry : '',
                        isInvalid ? styles.railStepInvalid : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-pressed={isSelected}
                      onClick={() => onStepClick(step.id)}
                    >
                      <span className={styles.railIndex}>{formatIndex(idx)}</span>
                      <span className={styles.railName}>{step.name}</span>
                    </button>
                    {nextWorkStep ? (
                      <span aria-hidden="true" className={connectsForward ? styles.railArrow : styles.railArrowMuted}>
                        →
                      </span>
                    ) : null}
                  </li>
                );
              })}

              {terminalSteps.length > 0 ? (
                <li className={styles.railItem}>
                  <span aria-hidden="true" className={styles.railArrowMuted}>
                    →
                  </span>
                  <div className={styles.railTerminals}>
                    {terminalSteps.map((step, tIdx) => {
                      const idx = indexById.get(step.id) ?? 0;
                      const isSelected = resolvedSelectedId === step.id;
                      const muted = continuousLoop && step.stepKind === 'final';
                      return (
                        <span key={step.id} className={styles.railTerminalPair}>
                          {tIdx > 0 ? (
                            <span aria-hidden="true" className={styles.railSlash}>
                              /
                            </span>
                          ) : null}
                          <button
                            type="button"
                            className={[
                              styles.railStep,
                              styles.railStepTerminal,
                              isSelected ? styles.railStepSelected : '',
                              muted ? styles.railStepDisabledLoop : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            aria-pressed={isSelected}
                            onClick={() => onStepClick(step.id)}
                          >
                            <span className={styles.railIndex}>{formatIndex(idx)}</span>
                            <span className={styles.railName}>{step.name}</span>
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </li>
              ) : null}
            </ol>

            {loopEdges.length > 0 ? (
              <div className={styles.railReturnLine}>
                {loopEdges.map((edge, edgeIdx) => (
                  <span key={`${edge.fromId}-${edge.toId}`} className={styles.railReturnEntry}>
                    {edgeIdx > 0 ? (
                      <span aria-hidden="true" className={styles.railReturnSep}>
                        ·
                      </span>
                    ) : null}
                    <button type="button" className={styles.railReturnLink} onClick={() => onStepClick(edge.fromId)}>
                      <span aria-hidden="true">↩</span>
                      <span>
                        {formatIndex(edge.fromIndex)} {edge.fromName} → {formatIndex(edge.toIndex)} {edge.toName}
                      </span>
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </nav>

          {/* 2. Bottom Split: Compact Station List (01–06) + Side Inspector */}
          <div className={styles.workspace}>
            <div className={styles.listPane}>
              <ol className={styles.compactList}>
                {workSteps.map((step, idx) => {
                  const isEntry = entryStepId === step.id;
                  const isSelected = resolvedSelectedId === step.id;
                  const isInvalid = invalidAggregatorStepIds.has(step.id);
                  const assignedAgent = step.agentId ? agentById.get(step.agentId) : undefined;
                  const assignedModelName = resolveAgentModelName(assignedAgent);
                  const visibleRoutes = (step.allowedNextStepIds ?? []).filter((targetId) => {
                    const target = orderedSteps.find((s) => s.id === targetId);
                    return Boolean(target && (!continuousLoop || target.stepKind !== 'final'));
                  });

                  return (
                    <li
                      key={step.id}
                      className={[styles.compactRow, isSelected ? styles.compactRowSelected : '', isInvalid ? styles.compactRowInvalid : '']
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <button
                        type="button"
                        className={styles.compactRowMain}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => onStepClick(step.id)}
                      >
                        <div className={styles.compactRowTop}>
                          <span className={styles.indexCode}>{formatIndex(idx)}</span>
                          <span className={styles.compactRowName}>{step.name}</span>
                          {isEntry ? <span className={styles.entryTag}>{uiText('lines.stations.entryBadge')}</span> : null}
                          {step.stepKind === 'quality_gate' ? <span className={styles.inlineTag}>Gate</span> : null}
                          {visibleRoutes.length > 0 ? (
                            <span className={styles.compactRoutes}>
                              {visibleRoutes.map((targetId) => {
                                const targetIdx = indexById.get(targetId) ?? 0;
                                const isReturn = targetIdx < idx;
                                return (
                                  <span key={targetId} className={styles.compactRouteItem}>
                                    {isReturn ? '↩' : '→'} {formatIndex(targetIdx)}
                                  </span>
                                );
                              })}
                            </span>
                          ) : null}
                        </div>
                        <div className={styles.compactRowSub}>
                          <span className={styles.metaAgent}>
                            {assignedAgent?.name ?? uiText('lines.stations.noAgentAssigned')}
                            {assignedModelName ? ` · ${assignedModelName}` : ''}
                          </span>
                        </div>
                      </button>

                      {onReorderStep && workSteps.length > 1 ? (
                        <div className={styles.reorderGroup}>
                          <button
                            type="button"
                            className={styles.reorderBtn}
                            aria-label={`${uiText('lines.stations.moveUp')}: ${step.name}`}
                            disabled={isSaving || idx === 0}
                            onClick={() => onReorderStep(step.id, 'up', workSteps)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className={styles.reorderBtn}
                            aria-label={`${uiText('lines.stations.moveDown')}: ${step.name}`}
                            disabled={isSaving || idx === workSteps.length - 1}
                            onClick={() => onReorderStep(step.id, 'down', workSteps)}
                          >
                            ↓
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}

                {terminalSteps.map((step, tIdx) => {
                  const idx = indexById.get(step.id) ?? 0;
                  const isSelected = resolvedSelectedId === step.id;
                  const disabledByLoop = continuousLoop && step.stepKind === 'final';
                  return (
                    <li
                      key={step.id}
                      className={[
                        styles.compactRow,
                        styles.compactRowTerminal,
                        tIdx === 0 ? styles.compactRowTerminalFirst : '',
                        isSelected ? styles.compactRowSelected : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <button
                        type="button"
                        className={styles.compactRowMain}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => onStepClick(step.id)}
                      >
                        <div className={styles.compactRowTop}>
                          <span className={styles.indexCode}>{formatIndex(idx)}</span>
                          <span className={styles.compactRowName}>{step.name}</span>
                          <span className={styles.inlineTag}>{uiText('lines.stations.terminalBadge')}</span>
                          {disabledByLoop ? <span className={styles.mutedText}>{uiText('lines.stations.completedDisabledInLoop')}</span> : null}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>

            {renderInspector()}
          </div>
        </>
      )}
    </div>
  );
}
