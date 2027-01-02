import type { CSSProperties, FormEvent } from 'react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 };
const labelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)' };
const textareaStyle: CSSProperties = { ...inputStyle, height: 'auto', minHeight: 64, paddingBlock: 8, resize: 'vertical' };
const TARGET_LABELS: Record<EvalTargetType, string> = {
  [EvalTargetType.MEMORY_ENGINE]: uiText('memory.engine.title'),
  [EvalTargetType.AGENT_PROMPT]: uiText('console.agent.prompt.e26643'),
  [EvalTargetType.SKILL]: 'Skill',
  [EvalTargetType.AGENCY]: uiText('components.agency.0a20ba'),
  [EvalTargetType.HOOK]: 'Hook',
  [EvalTargetType.TOOL]: 'Tool',
  [EvalTargetType.MEMORY]: uiText('processing.memory'),
};

interface CreateEvalProposalDialogProps {
  isOpen: boolean;
  projectId: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function CreateEvalProposalDialog({ isOpen, projectId, onClose, onSuccess }: CreateEvalProposalDialogProps) {
  const idBase = useId();
  const formId = useId();

  const [targetType, setTargetType] = useState<EvalTargetType>(EvalTargetType.AGENT_PROMPT);
  const [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState('');
  const [rationale, setRationale] = useState('');
  const [proposedChangeText, setProposedChangeText] = useState('');
  const [validationPlan, setValidationPlan] = useState('');
  const [riskAssessment, setRiskAssessment] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: isOpen && !projectId });
  const projectAgentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId: projectId ?? '' }, { enabled: isOpen && Boolean(projectId) });
  const agenciesQuery = trpc.lineRouter.queryLines.useQuery(undefined, { enabled: isOpen && !projectId });
  const projectAgenciesQuery = trpc.lineRouter.queryLinesByProject.useQuery({ projectId: projectId ?? '' }, { enabled: isOpen && Boolean(projectId) });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery({ metadataOnly: true }, { enabled: isOpen });

  const targetOptions = useMemo(() => {
    if (targetType === EvalTargetType.AGENT_PROMPT)
      return ((projectId ? projectAgentsQuery.data : agentsQuery.data) ?? []).map((a) => ({ id: a.id, name: a.name }));
    if (targetType === EvalTargetType.SKILL) return (skillsQuery.data ?? []).map((s) => ({ id: s.id, name: s.name }));
    if (targetType === EvalTargetType.AGENCY)
      return ((projectId ? projectAgenciesQuery.data : agenciesQuery.data) ?? []).map((a) => ({ id: a.id, name: a.name }));
    return [];
  }, [agenciesQuery.data, agentsQuery.data, projectAgenciesQuery.data, projectAgentsQuery.data, projectId, skillsQuery.data, targetType]);

  const selectedTargetName = targetOptions.find((o) => o.id === targetId)?.name ?? null;

  const createProposal = trpc.evalRouter.createProposal.useMutation({
    onSuccess: () => {
      resetForm();
      onSuccess();
    },
  });

  const resetForm = () => {
    setTargetType(EvalTargetType.AGENT_PROMPT);
    setTargetId('');
    setTitle('');
    setRationale('');
    setProposedChangeText('');
    setValidationPlan('');
    setRiskAssessment('');
    setParseError(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setParseError(null);
    let proposedChange: Record<string, unknown> | null = null;
    if (proposedChangeText.trim()) {
      try {
        proposedChange = JSON.parse(proposedChangeText);
      } catch {
        setParseError(uiText('evals.proposal.invalidJson'));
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

  useEffect(() => {
    setParseError(null);
    createProposal.reset();
  }, [createProposal.reset]);

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      pending={createProposal.isPending}
      title={uiText('evals.proposal.newTitle')}
      size="custom"
      width={560}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={createProposal.isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" type="submit" form={formId} disabled={!canSubmit}>
            {createProposal.isPending ? uiText('components.creating.64356c') : uiText('evals.proposal.create')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {createProposal.isError ? <InlineStatus tone="error">{createProposal.error.message}</InlineStatus> : null}
        {parseError ? <InlineStatus tone="error">{parseError}</InlineStatus> : null}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor={`${idBase}-targetType`}>
              {uiText('evals.proposal.targetType')}
            </label>
            <select
              className="lk-select lk-control-compact"
              id={`${idBase}-targetType`}
              value={targetType}
              onChange={(e) => {
                setTargetType(e.target.value as EvalTargetType);
                setTargetId('');
              }}
            >
              {Object.entries(TARGET_LABELS)
                .filter(([value]) => value !== EvalTargetType.MEMORY_ENGINE)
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
            {uiText('evals.proposal.titleLabel')}
          </label>
          <input
            id={`${idBase}-title`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={uiText('evals.proposal.titlePlaceholder')}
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
            placeholder={uiText('evals.proposal.rationalePlaceholder')}
            style={textareaStyle}
            rows={3}
          />
        </div>

        <div style={fieldStyle}>
          <label style={labelStyle} htmlFor={`${idBase}-proposedChange`}>
            {uiText('evals.proposal.proposedChangeJson')}
          </label>
          <textarea
            id={`${idBase}-proposedChange`}
            value={proposedChangeText}
            onChange={(e) => {
              setProposedChangeText(e.target.value);
              setParseError(null);
            }}
            placeholder='{"systemPromptDelta": "..."} | {"event": "tool_calling_before", "slug": "...", "source": "..."}'
            style={{ ...textareaStyle, fontFamily: 'var(--lk-ff-mono)', fontSize: 11 }}
            rows={4}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor={`${idBase}-validation`}>
              {uiText('evals.proposal.validationPlan')}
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
              {uiText('evals.proposal.riskAssessment')}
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
      </form>
    </Dialog>
  );
}
