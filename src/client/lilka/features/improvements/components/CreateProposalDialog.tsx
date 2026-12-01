import type { CSSProperties } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useModalFocus } from '@/client/lilka/hooks/useModalFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 300,
  display: 'grid',
  placeItems: 'center',
  overflow: 'auto',
  padding: 16,
  background: 'oklch(0.12 0.01 300 / 0.62)',
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  flexDirection: 'column',
  width: 'min(560px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  overflow: 'hidden',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  background: 'var(--lk-panel-solid, var(--lk-bg))',
  color: 'var(--lk-fg)',
  boxShadow: 'var(--lk-sh-pop)',
  outline: 'none',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '14px 16px',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 };
const labelStyle: CSSProperties = { fontSize: 11.5, fontWeight: 600, color: 'var(--lk-fg-2)' };
const textareaStyle: CSSProperties = { ...inputStyle, height: 'auto', minHeight: 64, paddingBlock: 8, resize: 'vertical' };
const TARGET_LABELS: Record<ImprovementTargetType, string> = {
  [ImprovementTargetType.MEMORY_ENGINE]: uiText('memory.engine.title'),
  [ImprovementTargetType.AGENT_PROMPT]: uiText('console.agent.prompt.e26643'),
  [ImprovementTargetType.SKILL]: 'Skill',
  [ImprovementTargetType.AGENCY]: uiText('components.agency.0a20ba'),
  [ImprovementTargetType.MEMORY]: uiText('processing.memory'),
};

interface CreateProposalDialogProps {
  isOpen: boolean;
  projectId: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function CreateProposalDialog({ isOpen, projectId, onClose, onSuccess }: CreateProposalDialogProps) {
  const modalRef = useModalFocus(isOpen, onClose);
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const [targetType, setTargetType] = useState<ImprovementTargetType>(ImprovementTargetType.AGENT_PROMPT);
  const [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState('');
  const [rationale, setRationale] = useState('');
  const [proposedChangeText, setProposedChangeText] = useState('');
  const [validationPlan, setValidationPlan] = useState('');
  const [riskAssessment, setRiskAssessment] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: isOpen && !projectId });
  const projectAgentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId: projectId ?? '' }, { enabled: isOpen && Boolean(projectId) });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { enabled: isOpen && !projectId });
  const projectAgenciesQuery = trpc.agencyRouter.queryAgenciesByProject.useQuery({ projectId: projectId ?? '' }, { enabled: isOpen && Boolean(projectId) });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery({ metadataOnly: true }, { enabled: isOpen });

  const targetOptions = useMemo(() => {
    if (targetType === ImprovementTargetType.AGENT_PROMPT)
      return ((projectId ? projectAgentsQuery.data : agentsQuery.data) ?? []).map((a) => ({ id: a.id, name: a.name }));
    if (targetType === ImprovementTargetType.SKILL) return (skillsQuery.data ?? []).map((s) => ({ id: s.id, name: s.name }));
    if (targetType === ImprovementTargetType.AGENCY)
      return ((projectId ? projectAgenciesQuery.data : agenciesQuery.data) ?? []).map((a) => ({ id: a.id, name: a.name }));
    return [];
  }, [agenciesQuery.data, agentsQuery.data, projectAgenciesQuery.data, projectAgentsQuery.data, projectId, skillsQuery.data, targetType]);

  const selectedTargetName = targetOptions.find((o) => o.id === targetId)?.name ?? null;

  const createProposal = trpc.improvementRouter.createProposal.useMutation({
    onSuccess: () => {
      resetForm();
      onSuccess();
    },
  });

  const resetForm = () => {
    setTargetType(ImprovementTargetType.AGENT_PROMPT);
    setTargetId('');
    setTitle('');
    setRationale('');
    setProposedChangeText('');
    setValidationPlan('');
    setRiskAssessment('');
    setParseError(null);
  };

  const handleSubmit = () => {
    setParseError(null);
    let proposedChange: Record<string, unknown> | null = null;
    if (proposedChangeText.trim()) {
      try {
        proposedChange = JSON.parse(proposedChangeText);
      } catch {
        setParseError(uiText('improvements.invalid.json.in.the.proposed.change.check.the.syntax.e118ab'));
        return;
      }
    }

    createProposal.mutate({
      targetType,
      targetId: targetId || null,
      targetName: selectedTargetName,
      projectId: projectId ?? null,
      title,
      rationale: rationale || null,
      proposedChange,
      validationPlan: validationPlan || null,
      riskAssessment: riskAssessment || null,
    });
  };

  const canSubmit = title.trim().length > 0 && !createProposal.isPending;

  // Reset error state when dialog opens or closes
  useEffect(() => {
    setParseError(null);
    createProposal.reset();
  }, [createProposal.reset]); // eslint-disable-line react-hooks/exhaustive-deps

  // Focus management
  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !createProposal.isPending) onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, createProposal.isPending, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div style={overlayStyle}>
      <button
        type="button"
        style={{ position: 'absolute', inset: 0, cursor: 'default', border: 0, background: 'transparent' }}
        aria-label={uiText('improvements.close.form.d176ab')}
        tabIndex={-1}
        onClick={onClose}
        disabled={createProposal.isPending}
      />
      <section style={dialogStyle} ref={modalRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px 12px', borderBottom: '1px solid var(--lk-divider)' }}>
          <h2 id={titleId} style={{ margin: 0, fontSize: 15, fontWeight: 700, flex: 1 }}>
            {uiText('improvements.new.improvement.proposal.9724e7')}
          </h2>
          <Button
            ref={closeButtonRef}
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={uiText('components.close.7b2006')}
            onClick={onClose}
            disabled={createProposal.isPending}
          >
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={bodyStyle}>
          {createProposal.isError ? <InlineStatus tone="error">{createProposal.error.message}</InlineStatus> : null}
          {parseError ? <InlineStatus tone="error">{parseError}</InlineStatus> : null}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor={`${idBase}-targetType`}>
                {uiText('improvements.target.type.732692')}
              </label>
              <select
                className="lk-select lk-control-compact"
                id={`${idBase}-targetType`}
                value={targetType}
                onChange={(e) => {
                  setTargetType(e.target.value as ImprovementTargetType);
                  setTargetId('');
                }}
              >
                {Object.entries(TARGET_LABELS)
                  .filter(([value]) => value !== ImprovementTargetType.MEMORY_ENGINE)
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </select>
            </div>

            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor={`${idBase}-targetId`}>
                {uiText('components.target.optional.e89f70')}
              </label>
              <select className="lk-select lk-control-compact" id={`${idBase}-targetId`} value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                <option value="">{uiText('components.select.5b9c7b')}</option>
                {targetOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor={`${idBase}-title`}>
              {uiText('improvements.title.6f5f9c')}
            </label>
            <input
              id={`${idBase}-title`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={uiText('improvements.descriptive.technical.proposal.title.c05b6a')}
              style={inputStyle}
              maxLength={200}
            />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor={`${idBase}-rationale`}>
              {uiText('components.rationale.45c169')}
            </label>
            <textarea
              id={`${idBase}-rationale`}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder={uiText('improvements.evidence.supporting.the.change.9ddcbb')}
              style={textareaStyle}
              rows={3}
            />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor={`${idBase}-proposedChange`}>
              {uiText('improvements.proposed.change.json.f7d8a7')}
            </label>
            <textarea
              id={`${idBase}-proposedChange`}
              value={proposedChangeText}
              onChange={(e) => {
                setProposedChangeText(e.target.value);
                setParseError(null);
              }}
              placeholder='{"systemPrompt": "...", "action": "update"}'
              style={{ ...textareaStyle, fontFamily: 'var(--lk-ff-mono)', fontSize: 11 }}
              rows={4}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor={`${idBase}-validation`}>
                {uiText('improvements.validation.plan.33bb0a')}
              </label>
              <textarea
                id={`${idBase}-validation`}
                value={validationPlan}
                onChange={(e) => setValidationPlan(e.target.value)}
                placeholder={uiText('components.how.to.verify.it.worked.f7a5fe')}
                style={textareaStyle}
                rows={2}
              />
            </div>
            <div style={fieldStyle}>
              <label style={labelStyle} htmlFor={`${idBase}-risk`}>
                {uiText('improvements.risk.assessment.fc9083')}
              </label>
              <textarea
                id={`${idBase}-risk`}
                value={riskAssessment}
                onChange={(e) => setRiskAssessment(e.target.value)}
                placeholder={uiText('components.potential.risks.and.conflicts.e91d60')}
                style={textareaStyle}
                rows={2}
              />
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '12px 16px 14px',
            borderTop: '1px solid var(--lk-divider)',
            background: 'var(--lk-bg-2)',
          }}
        >
          <Button variant="ghost" size="sm" onClick={onClose} disabled={createProposal.isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" onClick={handleSubmit} disabled={!canSubmit}>
            {createProposal.isPending ? uiText('components.creating.64356c') : uiText('improvements.create.proposal.f25d4f')}
          </Button>
        </div>
      </section>
    </div>
  );
}
