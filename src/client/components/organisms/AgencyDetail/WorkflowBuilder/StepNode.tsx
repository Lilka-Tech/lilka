import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type React from 'react';
import { Badge } from '../../../atoms/Badge/Badge';
import { Typography } from '../../../atoms/Typography/Typography';
import './StepNode.css';

export interface StepNodeProps {
  id: string;
  name: string;
  isParallel?: boolean;
  isSelected?: boolean;
  isOverlay?: boolean;
  isDraggable?: boolean;
  agentName?: string;
  agencyName?: string;
  reexecutions?: number;
  onClick?: () => void;
  onDelete?: () => void;
}

export const StepNode: React.FC<StepNodeProps> = ({
  id,
  name,
  isParallel = false,
  isSelected = false,
  isOverlay = false,
  isDraggable = false,
  agentName,
  agencyName,
  reexecutions,
  onClick,
  onDelete,
}) => {
  const sortable = useSortable({ id, disabled: !isDraggable });
  const style = isDraggable
    ? {
        transform: CSS.Transform.toString(sortable.transform),
        transition: sortable.transition,
        opacity: sortable.isDragging ? 0.5 : 1,
      }
    : undefined;

  const ref = isDraggable ? sortable.setNodeRef : undefined;
  const listeners = isDraggable ? sortable.listeners : undefined;
  const attributes = isDraggable ? sortable.attributes : undefined;

  const classNames = [
    'step-node',
    isParallel && 'step-node--parallel',
    isSelected && 'step-node--selected',
    isOverlay && 'step-node--overlay',
    agencyName && 'step-node--subagency',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={ref}
      style={style}
      className={classNames}
      onClick={onClick}
      {...attributes}
      {...listeners}
    >
      <div className="step-node__header">
        <Typography variant="body" className="step-node__name">
          {name}
        </Typography>
        {onDelete && (
          <button
            className="step-node__delete"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            type="button"
            aria-label="Excluir step"
          >
            ×
          </button>
        )}
      </div>
      <div className="step-node__badges">
        {agentName && <Badge label={agentName} variant="secondary" size="sm" />}
        {agencyName && <Badge label={`Sub: ${agencyName}`} variant="primary" size="sm" />}
        {(reexecutions ?? 0) > 0 && (
          <Badge label={`×${reexecutions}`} variant="outline" size="sm" />
        )}
      </div>
    </div>
  );
};
