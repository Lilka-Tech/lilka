import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type React from 'react';
import { useEffect, useState } from 'react';
import { Badge } from '../../../atoms/Badge/Badge';
import { Button } from '../../../atoms/Button/Button';
import { Icon } from '../../../atoms/Icon/Icon';
import { Input } from '../../../atoms/Input/Input';
import { Select } from '../../../atoms/Select/Select';
import { Typography } from '../../../atoms/Typography/Typography';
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
  agentId?: string;
  subAgencyId?: string;
  agentName?: string;
  agencyName?: string;
  reexecutions?: number;
  agents?: { id: string; name: string }[];
  agencies?: { id: string; name: string }[];
  isPending?: boolean;
  onClick?: () => void;
  onDelete?: () => void;
  onUpdate?: (data: {
    name?: string;
    description?: string;
    agentId?: string;
    subAgencyId?: string;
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
  agentId,
  subAgencyId,
  agentName,
  agencyName,
  reexecutions,
  agents = [],
  agencies = [],
  isPending = false,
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

  const ref = isDraggable ? sortable.setNodeRef : undefined;

  const [form, setForm] = useState({
    name,
    description: '' as string,
    agentId: agentId || '',
    numberOfReexecutions: reexecutions || 0,
  });

  useEffect(() => {
    setForm({
      name,
      description: '',
      agentId: agentId || '',
      numberOfReexecutions: reexecutions || 0,
    });
  }, [name, agentId, reexecutions]);

  const handleSave = () => {
    onUpdate?.({
      name: form.name,
      description: form.description || undefined,
      agentId: form.agentId || undefined,
      numberOfReexecutions: form.numberOfReexecutions || undefined,
    });
    onClick?.();
  };

  const displayName = isEntrypoint ? 'Input' : isOutput ? 'Output' : isSubAgency ? agencyName || name : name;

  const classNames = [
    'step-node',
    isSelected && 'step-node--selected',
    isOverlay && 'step-node--overlay',
    isSubAgency && 'step-node--subagency',
    isEntrypoint && 'step-node--entrypoint',
    isOutput && 'step-node--output',
    isExecuting && 'step-node--executing',
    isParallel && 'step-node--parallel',
  ]
    .filter(Boolean)
    .join(' ');

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClick?.();
  };

  return (
    <div ref={ref} style={style} className={classNames} onClick={handleClick}>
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
          {agentName && !isSubAgency && (
            <Typography variant="label" color="surface-variant" className="step-node__agent-name">
              {agentName}
            </Typography>
          )}
          <div className="step-node__badges">
            {isEntrypoint && <Badge label="Entrypoint" variant="outline" size="sm" />}
            {isOutput && <Badge label="Output" variant="outline" size="sm" />}
            {isSubAgency && <Badge label="Sub-agência" variant="primary" size="sm" />}
            {!isSubAgency && (reexecutions ?? 0) > 0 && (
              <Badge label={`×${reexecutions}`} variant="outline" size="sm" />
            )}
          </div>
        </>
      )}

      {isSelected && !isOverlay && (
        <div className="step-node__edit" onClick={(e) => e.stopPropagation()}>
          <div className="step-edit-inline-field">
            <span className="step-edit-inline-label">Nome</span>
            <Input
              fullWidth
              value={isEntrypoint ? 'Input' : isOutput ? 'Output' : form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              readOnly={isEntrypoint || isOutput}
            />
          </div>
          <div className="step-edit-inline-field">
            <span className="step-edit-inline-label">Descrição</span>
            <Input
              fullWidth
              value={form.description || ''}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Descreva o objetivo deste step"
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
            />
          </div>
          <div className="step-edit-inline-actions">
            <Button variant="primary" size="sm" onClick={handleSave} disabled={isPending}>
              Salvar
            </Button>
            <Button variant="ghost" size="sm" onClick={handleClick}>
              Fechar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
