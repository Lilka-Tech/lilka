import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Input } from '@/client/lilka/components/atoms/Input';
import { Select } from '@/client/lilka/components/atoms/Select';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { ModalityBadges } from '../../../atoms/ModalityBadges/ModalityBadges';
import './StepNode.css';

export interface StepNodeProps {
  id: string;
  name: string;
  description?: string;
  isSubAgency?: boolean;
  isSelected?: boolean;
  isOverlay?: boolean;
  isDraggable?: boolean;
  isEntrypoint?: boolean;
  isOutput?: boolean;
  isExecuting?: boolean;
  isParallel?: boolean;
  hasParallels?: boolean;
  agentId?: string;
  subAgencyId?: string;
  agentName?: string;
  agencyName?: string;
  reexecutions?: number;
  isQualityGate?: boolean;
  returnToStepName?: string;
  maxRetries?: number;
  agents?: { id: string; name: string }[];
  agencies?: { id: string; name: string }[];
  isPending?: boolean;
  agentInputModalities?: string[] | null;
  agentOutputModalities?: string[] | null;
  onClick?: () => void;
  onDelete?: () => void;
  onUpdate?: (data: {
    name?: string;
    description?: string;
    agentId?: string;
    subAgencyId?: string | null;
    numberOfReexecutions?: number;
  }) => void;
}

export const StepNode: React.FC<StepNodeProps> = ({
  id,
  name,
  isSubAgency = false,
  isSelected = false,
  isOverlay = false,
  isDraggable = false,
  isEntrypoint = false,
  isOutput = false,
  isExecuting = false,
  isParallel = false,
  hasParallels = false,
  agentId,
  subAgencyId,
  agentName,
  agencyName,
  reexecutions,
  isQualityGate = false,
  returnToStepName,
  maxRetries,
  agents = [],
  agencies = [],
  isPending = false,
  agentInputModalities,
  agentOutputModalities,
  onClick,
  onDelete,
  onUpdate,
}) => {
  const sortable = useSortable({ id, disabled: !isDraggable || isSelected });
  const style = isDraggable
    ? {
        transform: CSS.Transform.toString(sortable.transform),
        transition: sortable.transition,
        opacity: sortable.isDragging ? 0.5 : 1,
      }
    : undefined;

  const nodeRef = useRef<HTMLDivElement>(null);
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      (nodeRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
      if (isDraggable) sortable.setNodeRef(el);
    },
    [isDraggable, sortable],
  );

  const [form, setForm] = useState({
    name,
    description: '' as string,
    agentId: agentId || '',
    subAgencyId: subAgencyId || '',
    numberOfReexecutions: reexecutions || 0,
  });

  useEffect(() => {
    setForm({
      name,
      description: '',
      agentId: agentId || '',
      subAgencyId: subAgencyId || '',
      numberOfReexecutions: reexecutions || 0,
    });
  }, [name, agentId, subAgencyId, reexecutions]);

  const formIsSubAgency = !!form.subAgencyId;

  const handleSaveOnly = useCallback(() => {
    onUpdate?.({
      name: form.name,
      description: formIsSubAgency ? undefined : form.description || undefined,
      agentId: formIsSubAgency ? undefined : form.agentId || undefined,
      subAgencyId: form.subAgencyId || null,
      numberOfReexecutions: formIsSubAgency ? undefined : form.numberOfReexecutions || undefined,
    });
  }, [onUpdate, form, formIsSubAgency]);

  const handleSave = () => {
    handleSaveOnly();
    onClick?.();
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveOnly();
    }
  };

  useEffect(() => {
    if (!isSelected) return;
    const handler = (e: MouseEvent) => {
      if (nodeRef.current && !nodeRef.current.contains(e.target as Node)) {
        handleSaveOnly();
        onClick?.();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isSelected, handleSaveOnly, onClick]);

  const displayName = isEntrypoint
    ? 'Input'
    : isOutput
      ? 'Output'
      : isSubAgency && agencyName
        ? agencyName
        : name;

  const classNames = [
    'step-node',
    isSelected && 'step-node--selected',
    isOverlay && 'step-node--overlay',
    isSubAgency && 'step-node--subagency',
    isEntrypoint && 'step-node--entrypoint',
    isOutput && 'step-node--output',
    isExecuting && 'step-node--executing',
    isParallel && 'step-node--parallel',
    isQualityGate && 'step-node--quality-gate',
  ]
    .filter(Boolean)
    .join(' ');

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClick?.();
  };

  return (
    <div ref={setRefs} style={style} className={classNames} onClick={handleClick}>
      <div className="step-node__header">
        {isDraggable && !isSelected && (
          <span className="step-node__drag-handle" {...sortable.listeners} {...sortable.attributes}>
            <Icon name="menu" size={12} />
          </span>
        )}
        <Typography variant="body" className="step-node__name">
          {displayName}
        </Typography>
        {onDelete && !isEntrypoint && !isOutput && (
          <button
            className="step-node__delete"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            type="button"
            aria-label="Excluir step"
          >
            <Icon name="trash" size={12} />
          </button>
        )}
      </div>

      {!isSelected && !isOverlay && (
        <>
          {isSubAgency ? (
            <Typography variant="label" color="surface-variant" className="step-node__agent-name">
              Sub-agência
            </Typography>
          ) : agentName ? (
            <Typography variant="label" color="surface-variant" className="step-node__agent-name">
              {agentName}
            </Typography>
          ) : !isEntrypoint && !isOutput && !hasParallels ? (
            <Typography
              variant="label"
              color="surface-variant"
              className="step-node__agent-name step-node__agent-name--empty"
            >
              Sem agente
            </Typography>
          ) : null}
          <div className="step-node__badges">
            {isEntrypoint && <Badge label="Entrypoint" variant="outline" size="sm" />}
            {isOutput && <Badge label="Output" variant="outline" size="sm" />}
            {(reexecutions ?? 0) > 0 && (
              <Badge label={`×${reexecutions}`} variant="outline" size="sm" />
            )}
            {isQualityGate && <Badge label="QA" variant="outline" size="sm" />}
            {isQualityGate && returnToStepName && (
              <Typography
                variant="label"
                color="surface-variant"
                className="step-node__return-target"
              >
                ↩ {returnToStepName}
              </Typography>
            )}
            {isQualityGate && maxRetries && (
              <Badge label={`Max ${maxRetries}`} variant="outline" size="sm" />
            )}
          </div>
          {agentInputModalities && (
            <ModalityBadges
              inputModalities={agentInputModalities}
              outputModalities={agentOutputModalities ?? null}
              compact
            />
          )}
        </>
      )}

      {isSelected && !isOverlay && (
        <div className="step-node__edit" onClick={(e) => e.stopPropagation()}>
          {isSubAgency && !isParallel ? (
            <div className="step-edit-inline-field">
              <span className="step-edit-inline-label">Sub-agência</span>
              <Select
                fullWidth
                value={form.subAgencyId}
                onChange={(e) => setForm((f) => ({ ...f, subAgencyId: e.target.value }))}
              >
                <option value="">Nenhuma</option>
                {agencies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <>
              <div className="step-edit-inline-field">
                <span className="step-edit-inline-label">Nome</span>
                <Input
                  fullWidth
                  value={isEntrypoint ? 'Input' : isOutput ? 'Output' : form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  onKeyDown={handleEditKeyDown}
                  readOnly={isEntrypoint || isOutput}
                />
              </div>
              {!isEntrypoint && !isOutput && !hasParallels && (
                <>
                  <div className="step-edit-inline-field">
                    <span className="step-edit-inline-label">Descrição</span>
                    <textarea
                      className="step-edit-inline-textarea"
                      value={form.description || ''}
                      onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                      placeholder="Descreva o objetivo deste step"
                      rows={3}
                    />
                  </div>
                  <div className="step-edit-inline-field">
                    <span className="step-edit-inline-label">Agente</span>
                    <Select
                      fullWidth
                      value={form.agentId}
                      onChange={(e) => setForm((f) => ({ ...f, agentId: e.target.value }))}
                    >
                      <option value="">Nenhum</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="step-edit-inline-field">
                    <span className="step-edit-inline-label">Re-execuções</span>
                    <Input
                      type="number"
                      value={String(form.numberOfReexecutions)}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, numberOfReexecutions: Number(e.target.value) }))
                      }
                      onKeyDown={handleEditKeyDown}
                    />
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
