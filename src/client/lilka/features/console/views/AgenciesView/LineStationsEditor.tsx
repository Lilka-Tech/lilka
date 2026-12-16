import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import styles from './LineStationsEditor.module.css';

export interface LineStationsEditorProps {
  steps: StepResponse[];
  agents: AgentResponse[];
  agencies: AgencyResponse[];
  activeStepId: string | null;
  entryStepId: string | null;
  invalidAggregatorStepIds: Set<string>;
  isSaving?: boolean;
  onStepClick: (stepId: string) => void;
  onAddStep: () => void;
  onUpdateStep: (
    id: string,
    data: {
      name?: string;
      description?: string;
      agentId?: string | null;
      subAgencyId?: string | null;
      maxRetries?: number;
      numberOfReexecutions?: number;
    },
  ) => void;
  onDeleteStep: (id: string) => void;
  onSetEntryStep: (id: string) => void;
  onConnect: (sourceId: string, targetId: string) => void;
  onDisconnect: (sourceId: string, targetId: string) => void;
}

function stationKindLabel(step: StepResponse, hasParallelChildren: boolean): string {
  if (step.stepKind === 'final') return 'Final';
  if (step.stepKind === 'fail') return 'Falha';
  if (step.stepKind === 'quality_gate') return 'Quality Gate';
  if (step.subAgencyId) return 'Sub-line';
  if (hasParallelChildren) return 'Paralela';
  return 'Station';
}

export function LineStationsEditor({
  steps,
  agents,
  agencies,
  activeStepId,
  entryStepId,
  invalidAggregatorStepIds,
  isSaving = false,
  onStepClick,
  onAddStep,
  onUpdateStep,
  onDeleteStep,
  onSetEntryStep,
  onConnect,
  onDisconnect,
}: LineStationsEditorProps) {
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [draftDescriptions, setDraftDescriptions] = useState<Record<string, string>>({});

  const { topLevelSteps, childrenByParent } = useMemo(() => {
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
    return { topLevelSteps: roots, childrenByParent: children };
  }, [steps]);

  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    for (let idx = 0; idx < topLevelSteps.length; idx += 1) {
      map.set(topLevelSteps[idx].id, idx);
    }
    return map;
  }, [topLevelSteps]);

  const agentById = useMemo(() => new Map<string, AgentResponse>(agents.map((agent) => [agent.id, agent])), [agents]);

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarTitle}>
          <Text as="strong" size={13}>
            Stations da Line ({topLevelSteps.length})
          </Text>
          <Text as="span" size={11} tone="muted">
            Cada station executa com contexto limpo e encaminha via send_task para os destinos permitidos.
          </Text>
        </div>
        <Button variant="default" size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled={isSaving} onClick={onAddStep}>
          Adicionar Station
        </Button>
      </div>

      {topLevelSteps.length === 0 ? (
        <div className={styles.emptyState}>Nenhuma station configurada ainda. Adicione a primeira station para estruturar esta Line.</div>
      ) : (
        <div className={styles.track}>
          {topLevelSteps.map((step, idx) => {
            const isEntry = entryStepId === step.id;
            const isSelected = activeStepId === step.id;
            const isInvalid = invalidAggregatorStepIds.has(step.id);
            const parallelChildren = childrenByParent.get(step.id) ?? [];
            const isTerminal = step.stepKind === 'final' || step.stepKind === 'fail';
            const allowedTargets = new Set(step.allowedNextStepIds ?? []);
            const possibleTargets = topLevelSteps.filter((candidate) => candidate.id !== step.id);
            const hasReturnTarget = [...allowedTargets].some((targetId) => {
              const targetIdx = indexById.get(targetId);
              return targetIdx !== undefined && targetIdx <= idx;
            });
            const assignedAgent = step.agentId ? agentById.get(step.agentId) : undefined;
            const nameValue = draftNames[step.id] ?? step.name;
            const descriptionValue = draftDescriptions[step.id] ?? step.description ?? '';

            const cardClass = [styles.stationCard, isSelected ? styles.stationCardSelected : '', isInvalid ? styles.stationCardInvalid : '']
              .filter(Boolean)
              .join(' ');

            return (
              <article key={step.id} className={cardClass} onFocus={() => onStepClick(step.id)}>
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <span className={styles.indexBadge}>{String(idx + 1).padStart(2, '0')}</span>
                    <input
                      type="text"
                      aria-label={`Nome da station ${idx + 1}`}
                      className={styles.nameInput}
                      value={nameValue}
                      onChange={(event) => setDraftNames((prev) => ({ ...prev, [step.id]: event.target.value }))}
                      onBlur={() => {
                        const trimmed = nameValue.trim();
                        if (trimmed && trimmed !== step.name) onUpdateStep(step.id, { name: trimmed });
                      }}
                    />
                    <span className={styles.kindBadge}>{stationKindLabel(step, parallelChildren.length > 0)}</span>
                    {isEntry ? <span className={styles.entryBadge}>Entrada</span> : null}
                  </div>

                  <div className={styles.headerActions}>
                    {!isEntry && !isTerminal ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isSaving}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSetEntryStep(step.id);
                        }}
                      >
                        Definir entrada
                      </Button>
                    ) : null}
                    {!isTerminal ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        aria-label={`Remover station ${step.name}`}
                        disabled={isSaving}
                        onClick={(event) => {
                          event.stopPropagation();
                          onDeleteStep(step.id);
                        }}
                      >
                        <Icon name="Trash" size="sm" />
                      </Button>
                    ) : null}
                  </div>
                </div>

                {!isTerminal ? (
                  <div className={styles.fieldsGrid}>
                    {!step.subAgencyId && parallelChildren.length === 0 ? (
                      <label className={styles.field}>
                        <span className={styles.fieldLabel}>Agente responsável{assignedAgent?.model ? ` · ${assignedAgent.model}` : ''}</span>
                        <select
                          className={styles.selectControl}
                          value={step.agentId ?? ''}
                          disabled={isSaving}
                          onChange={(event) => onUpdateStep(step.id, { agentId: event.target.value || null })}
                        >
                          <option value="">Sem agente atribuído</option>
                          {agents.map((agent) => (
                            <option key={agent.id} value={agent.id}>
                              {agent.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    {step.subAgencyId ? (
                      <label className={styles.field}>
                        <span className={styles.fieldLabel}>Sub-line vinculada</span>
                        <select
                          className={styles.selectControl}
                          value={step.subAgencyId}
                          disabled={isSaving}
                          onChange={(event) => onUpdateStep(step.id, { subAgencyId: event.target.value || null })}
                        >
                          {agencies.map((agency) => (
                            <option key={agency.id} value={agency.id}>
                              {agency.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    <label className={styles.field}>
                      <span className={styles.fieldLabel}>{hasReturnTarget ? 'Limite de tentativas / loops' : 'Máx. tentativas'}</span>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        className={styles.numberControl}
                        value={step.maxRetries ?? 3}
                        disabled={isSaving}
                        onChange={(event) => {
                          const next = Number.parseInt(event.target.value, 10);
                          if (Number.isFinite(next) && next >= 1 && next <= 10) {
                            onUpdateStep(step.id, { maxRetries: next });
                          }
                        }}
                      />
                    </label>
                  </div>
                ) : null}

                <label className={styles.field}>
                  <span className={styles.fieldLabel}>Objetivo / Instruções da Station</span>
                  <textarea
                    className={styles.descriptionArea}
                    placeholder="Descreva a responsabilidade exata desta station..."
                    value={descriptionValue}
                    disabled={isSaving}
                    onChange={(event) => setDraftDescriptions((prev) => ({ ...prev, [step.id]: event.target.value }))}
                    onBlur={() => {
                      if (descriptionValue !== (step.description ?? '')) {
                        onUpdateStep(step.id, { description: descriptionValue });
                      }
                    }}
                  />
                </label>

                {parallelChildren.length > 0 ? (
                  <div className={styles.parallelChildrenBox}>
                    <span className={styles.fieldLabel}>Tracks paralelas ({parallelChildren.length})</span>
                    {parallelChildren.map((child) => {
                      const childAgent = child.agentId ? agentById.get(child.agentId) : undefined;
                      return (
                        <div key={child.id} className={styles.parallelChildRow}>
                          <span>
                            <strong>{child.name}</strong>
                            {child.description ? ` — ${child.description}` : ''}
                          </span>
                          <span className={styles.kindBadge}>{childAgent?.name ?? 'Sem agente'}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {!isTerminal && possibleTargets.length > 0 ? (
                  <div className={styles.routesSection}>
                    <div className={styles.routesHeader}>
                      <span className={styles.fieldLabel}>Destinos permitidos de send_task</span>
                      <Text as="span" size={10} tone="muted">
                        Avanço → · Retorno / Revisão ↩
                      </Text>
                    </div>
                    <div className={styles.routesList}>
                      {possibleTargets.map((target) => {
                        const targetIdx = indexById.get(target.id) ?? 0;
                        const isReturn = targetIdx < idx;
                        const isConnected = allowedTargets.has(target.id);
                        const chipClass = [styles.routeChip, isConnected ? (isReturn ? styles.routeChipReturnActive : styles.routeChipForwardActive) : '']
                          .filter(Boolean)
                          .join(' ');
                        return (
                          <button
                            key={target.id}
                            type="button"
                            className={chipClass}
                            aria-pressed={isConnected}
                            disabled={isSaving}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (isConnected) onDisconnect(step.id, target.id);
                              else onConnect(step.id, target.id);
                            }}
                          >
                            <span aria-hidden="true">{isReturn ? '↩' : '→'}</span>
                            <span>
                              {String(targetIdx + 1).padStart(2, '0')} · {target.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {isInvalid ? (
                  <div role="alert" className={styles.validationHint}>
                    Stations paralelas ou sub-lines precisam ter exatamente 1 destino de saída configurado.
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
