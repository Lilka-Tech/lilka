import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { Typography } from '@/client/lilka/components/ui/typography';
import { Select } from '@/client/lilka/components/molecules/Select';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Input } from '@/client/lilka/components/ui/input';
import { cn } from '@/client/lilka/lib/utils';
import { ModalityBadges } from '@client/lilka/features/cowork/components/ModalityBadges/ModalityBadges';

const stepNodeBase = cn(
  'group/step-node',
  'min-w-[220px] max-w-[280px] min-h-[72px]',
  'px-[var(--spacing-4)] py-[var(--spacing-3)]',
  'bg-[var(--surface-container)] border-2 border-[var(--outline-variant)]',
  'rounded-[var(--radius-md)] cursor-pointer select-none relative',
  'transition-[border-color,box-shadow] duration-150',
  'border-l-[3px] border-l-[#22d3ee]',
  'hover:border-[var(--outline)]',
);

const stepNodeSelected = 'border-[var(--secondary-container)] shadow-[0_0_0_1px_var(--secondary-container)] max-w-[400px] min-w-[320px] cursor-default';
const stepNodeOverlay = 'shadow-[0_8px_24px_rgba(0,0,0,0.4)] cursor-grabbing';
const stepNodeSubagency = 'border-l-[3px] border-l-[#10b981]';
const stepNodeEntrypoint = 'border-[hsl(var(--accent))]';
const stepNodeExecuting = cn(
  'border-[hsl(var(--accent))]',
  'shadow-[0_0_0_2px_hsl(var(--accent)),0_0_12px_rgba(100,140,255,0.3)]',
  'motion-safe:animate-pulse-execute',
);
const stepNodeParallel = 'border-l-[3px] border-l-[#3b82f6] min-w-[220px] max-w-[280px]';
const stepNodeOutput = 'border-[var(--outline)]';
const stepNodeQualityGate = 'border-[hsl(var(--color-warning))] bg-[color-mix(in_srgb,hsl(var(--color-warning))_6%,var(--surface-container))]';

const stepNodeHeader = 'flex justify-between items-center gap-[var(--spacing-2)]';
const dragHandle = cn(
  'cursor-grab text-[var(--on-surface-variant)] opacity-40 flex items-center shrink-0 p-0.5',
  'transition-opacity duration-150',
  'group-hover/step-node:opacity-80 active:cursor-grabbing',
);
const stepName = 'font-medium whitespace-nowrap overflow-hidden text-ellipsis flex-1';
const deleteBtn = cn(
  'bg-transparent border-0 text-[var(--on-surface-variant)] cursor-pointer p-0.5 rounded-sm',
  'flex items-center opacity-0 transition-[opacity,color] duration-150',
  'group-hover/step-node:opacity-100 hover:text-[var(--error)]',
);
const badges = 'flex gap-[var(--spacing-1)] flex-wrap mt-[var(--spacing-2)]';

const editContainer = cn('flex flex-col gap-[var(--spacing-2)]', 'mt-[var(--spacing-3)] pt-[var(--spacing-3)]', 'border-t border-[var(--outline-variant)]');
const inlineField = 'flex flex-col gap-0.5';
const inlineLabel = 'text-[11px] text-[var(--on-surface-variant)]';
const inlineTextarea = cn(
  'w-full min-h-[64px] resize-y box-border',
  'bg-[var(--surface-container-high)] border border-[var(--outline-variant)]',
  'rounded-sm p-[var(--spacing-2)]',
  'text-[var(--on-surface)] font-sans text-sm',
  'focus:outline-none focus:border-[hsl(var(--accent))]',
);

const agentNameClass = 'mt-[var(--spacing-1)] text-xs opacity-70';
const agentNameEmpty = 'opacity-40 italic';
const returnTarget = 'text-xs opacity-70';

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
  onUpdate?: (data: { name?: string; description?: string; agentId?: string; subAgencyId?: string | null; numberOfReexecutions?: number }) => void;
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
  isPending: _isPending = false,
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

  const _handleSave = () => {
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

  const displayName = isEntrypoint ? 'Input' : isOutput ? 'Output' : isSubAgency && agencyName ? agencyName : name;

  const classNames = cn(
    stepNodeBase,
    isParallel && stepNodeParallel,
    isSubAgency && stepNodeSubagency,
    isEntrypoint && stepNodeEntrypoint,
    isOutput && stepNodeOutput,
    isQualityGate && stepNodeQualityGate,
    isExecuting && stepNodeExecuting,
    isSelected && stepNodeSelected,
    isOverlay && stepNodeOverlay,
  );

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClick?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onClick?.();
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: dnd-kit setRefs requires a div; role="button" preserves semantics
    <div ref={setRefs} role="button" tabIndex={0} style={style} className={classNames} onClick={handleClick} onKeyDown={handleKeyDown}>
      <div className={stepNodeHeader}>
        {isDraggable && !isSelected && (
          <span className={dragHandle} {...sortable.listeners} {...sortable.attributes}>
            <Icon name="menu" size={12} />
          </span>
        )}
        <Typography variant="body" className={stepName}>
          {displayName}
        </Typography>
        {onDelete && !isEntrypoint && !isOutput && (
          <button
            className={deleteBtn}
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
            <Typography variant="label" color="surface-variant" className={agentNameClass}>
              Sub-agência
            </Typography>
          ) : agentName ? (
            <Typography variant="label" color="surface-variant" className={agentNameClass}>
              {agentName}
            </Typography>
          ) : !isEntrypoint && !isOutput && !hasParallels ? (
            <Typography variant="label" color="surface-variant" className={cn(agentNameClass, agentNameEmpty)}>
              Sem agente
            </Typography>
          ) : null}
          <div className={badges}>
            {isEntrypoint && <Badge label="Entrypoint" variant="outline" size="sm" />}
            {isOutput && <Badge label="Output" variant="outline" size="sm" />}
            {(reexecutions ?? 0) > 0 && <Badge label={`×${reexecutions}`} variant="outline" size="sm" />}
            {isQualityGate && <Badge label="QA" variant="outline" size="sm" />}
            {isQualityGate && returnToStepName && (
              <Typography variant="label" color="surface-variant" className={returnTarget}>
                ↩ {returnToStepName}
              </Typography>
            )}
            {isQualityGate && maxRetries && <Badge label={`Max ${maxRetries}`} variant="outline" size="sm" />}
          </div>
          {agentInputModalities && <ModalityBadges inputModalities={agentInputModalities} outputModalities={agentOutputModalities ?? null} compact />}
        </>
      )}

      {isSelected && !isOverlay && (
        // biome-ignore lint/a11y/noStaticElementInteractions: stopPropagation prevents parent click; inner inputs handle their own interactions
        // biome-ignore lint/a11y/useKeyWithClickEvents: no keyboard-only action here; child controls receive keyboard events
        <div className={editContainer} onClick={(e) => e.stopPropagation()}>
          {isSubAgency && !isParallel ? (
            <div className={inlineField}>
              <span className={inlineLabel}>Sub-agência</span>
              <Select
                fullWidth
                value={form.subAgencyId}
                onValueChange={(val) => setForm((f) => ({ ...f, subAgencyId: val }))}
                placeholder="Nenhuma"
                options={agencies.map((a) => ({ value: a.id, label: a.name }))}
              />
            </div>
          ) : (
            <>
              <div className={inlineField}>
                <span className={inlineLabel}>Nome</span>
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
                  <div className={inlineField}>
                    <span className={inlineLabel}>Descrição</span>
                    <textarea
                      className={inlineTextarea}
                      value={form.description || ''}
                      onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                      placeholder="Descreva o objetivo deste step"
                      rows={3}
                    />
                  </div>
                  <div className={inlineField}>
                    <span className={inlineLabel}>Agente</span>
                    <Select
                      fullWidth
                      value={form.agentId}
                      onValueChange={(val) => setForm((f) => ({ ...f, agentId: val }))}
                      placeholder="Nenhum"
                      options={agents.map((a) => ({ value: a.id, label: a.name }))}
                    />
                  </div>
                  <div className={inlineField}>
                    <span className={inlineLabel}>Re-execuções</span>
                    <Input
                      type="number"
                      value={String(form.numberOfReexecutions)}
                      onChange={(e) => setForm((f) => ({ ...f, numberOfReexecutions: Number(e.target.value) }))}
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
