import { type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS, inputStyle, TEXTAREA_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

const dialogBackdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.002 240 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 1200,
};

const dialogStyle: CSSProperties = {
  width: 'min(920px, 94vw)',
  height: 'min(760px, calc(100dvh - 32px))',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
  overflow: 'hidden',
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const dialogBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const dialogHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const dialogTitleStyle: CSSProperties = {
  fontWeight: 600,
  fontSize: 13,
  color: 'var(--lk-fg)',
  overflowWrap: 'anywhere',
};

const dialogDescriptionStyle: CSSProperties = {
  marginTop: 3,
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const dialogFooterStyle: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 8,
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
};

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  minWidth: 0,
};

const fieldLabelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
  overflowWrap: 'anywhere',
};

const controlStyle: CSSProperties = {
  ...inputStyle,
  overflowWrap: 'anywhere',
};

const textAreaStyle: CSSProperties = {
  ...controlStyle,
  padding: '8px 10px',
  minHeight: 60,
  height: 'auto',
  resize: 'vertical',
  fontSize: 12,
  lineHeight: 1.5,
};

const systemPromptStyle: CSSProperties = {
  ...textAreaStyle,
  minHeight: 120,
};

const dialogButtonStyle: CSSProperties = {
  minHeight: 32,
  minWidth: 80,
  maxWidth: '100%',
};

const getFocusableElements = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');

const focusFirstDialogControl = (container: HTMLElement | null, preferred?: HTMLElement | null) => {
  if (!container) return;
  const focusTarget = preferred ?? getFocusableElements(container)[0];
  focusTarget?.focus();
};

const trapDialogFocus = (event: ReactKeyboardEvent<HTMLElement>, container: HTMLElement | null) => {
  if (event.key !== 'Tab' || !container) return;
  const focusableElements = getFocusableElements(container);
  if (focusableElements.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const firstElement = focusableElements[0];
  const lastElement = focusableElements.at(-1);
  if (!lastElement) return;
  if (event.shiftKey && document.activeElement === firstElement) {
    event.preventDefault();
    lastElement.focus();
  } else if (!event.shiftKey && document.activeElement === lastElement) {
    event.preventDefault();
    firstElement.focus();
  }
};

export interface NewAgentDialogProps {
  onClose: () => void;
  onCreated: (agentId: string, section?: string) => void;
  scopeProjectId?: string | null;
}

export function NewAgentDialog({ onClose, onCreated, scopeProjectId }: NewAgentDialogProps) {
  const utils = trpc.useUtils();
  const dialogRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [backendKind, setBackendKind] = useState<'none' | 'model' | 'acp'>('none');
  const [selectedModelId, setSelectedModelId] = useState('');
  const [selectedAcpProviderId, setSelectedAcpProviderId] = useState('');
  const [selectedDecisionEngineId, setSelectedDecisionEngineId] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = (modelsQuery.data ?? []) as Array<{
    id: string;
    name: string;
    interactionKind?: 'choice' | 'generative';
    provider?: { name?: string | null } | null;
  }>;
  const acpProvidersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const acpProviders = (acpProvidersQuery.data ?? []) as Array<{ id: string; name: string; command: string }>;
  const systemOneSelected = backendKind === 'model' && models.some((model) => model.id === selectedModelId && model.interactionKind === 'choice');
  const enginesQuery = trpc.decisionEngineRouter.list.useQuery(
    { projectId: scopeProjectId ?? '00000000-0000-4000-8000-000000000000' },
    { enabled: systemOneSelected },
  );
  const engines = enginesQuery.data ?? [];
  const effectiveEngineId = selectedDecisionEngineId || engines.find((engine) => engine.isDefault)?.id;

  const createAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: (agent) => {
      void utils.agentRouter.queryAgents.invalidate();
      if (scopeProjectId) void utils.agentRouter.queryAgentsByProject.invalidate({ projectId: scopeProjectId });
      onCreated(agent.id, systemOneSelected ? 'runtime' : undefined);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message || uiText('console.could.not.create.the.agent.9ee99e'));
    },
  });

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => focusFirstDialogControl(dialogRef.current, nameInputRef.current));
    return () => {
      cancelAnimationFrame(frame);
      const previousFocus = previousFocusRef.current;
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
      previousFocusRef.current = null;
    };
  }, []);

  const handleSubmit = (event?: FormEvent) => {
    event?.preventDefault();
    if (createAgent.isPending) return;
    setErrorMessage(null);
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    const trimmedSystemPrompt = systemPrompt.trim();

    if (!trimmedName) {
      setErrorMessage(uiText('console.enter.a.name.to.create.the.agent.4b5353'));
      nameInputRef.current?.focus();
      return;
    }
    const executionSequence =
      backendKind === 'model' && selectedModelId
        ? [{ type: 'model' as const, id: selectedModelId }]
        : backendKind === 'acp' && selectedAcpProviderId
          ? [{ type: 'acp' as const, id: selectedAcpProviderId }]
          : [];

    createAgent.mutate({
      name: trimmedName,
      description: trimmedDescription,
      executionSequence,
      ...(systemOneSelected && effectiveEngineId ? { decisionEngineId: effectiveEngineId } : {}),
      ...(scopeProjectId ? { scopeProjectId } : {}),
      ...(trimmedSystemPrompt ? { systemPrompt: trimmedSystemPrompt } : {}),
      ...(backendKind === 'model' ? { temperature: 0.7, topP: 0.95, frequencyPenalty: 0 } : {}),
    });
  };

  const busy = createAgent.isPending;
  const describedBy = errorMessage ? 'new-agent-dialog-description new-agent-dialog-error' : 'new-agent-dialog-description';

  return (
    <div style={dialogBackdropStyle}>
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={() => !busy && onClose()} disabled={busy} style={backdropButtonStyle} />
      <form
        ref={dialogRef}
        onSubmit={handleSubmit}
        style={dialogStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-agent-dialog-title"
        aria-describedby={describedBy}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            onClose();
            return;
          }
          trapDialogFocus(event, dialogRef.current);
        }}
      >
        <div style={dialogHeaderStyle}>
          <Icon name="Agents" size="sm" aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="new-agent-dialog-title" style={dialogTitleStyle}>
              {uiText('agents.new.agent.768362')}
            </div>
            <div id="new-agent-dialog-description" style={dialogDescriptionStyle}>
              {uiText('console.configure.a.name.description.and.prompt.to.create.a.7623c1')}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={uiText('components.close.dialog.ae0b45')}
            onClick={onClose}
            disabled={busy}
            type="button"
            style={dialogButtonStyle}
          >
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={dialogBodyStyle}>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>{uiText('account.name.13030d')}</span>
            <input
              ref={nameInputRef}
              className={INPUT_CLASS}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={uiText('console.e.g.technical.writer.a02865')}
              disabled={busy}
              aria-invalid={errorMessage && !name.trim() ? true : undefined}
              style={controlStyle}
              maxLength={160}
            />
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>
              {uiText('components.description.469768')} {uiText('components.optional.qualifier')}
            </span>
            <textarea
              className={TEXTAREA_CLASS}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={uiText('console.e.g.reviews.prs.writes.documentation.and.suggests.tests.6da4ed')}
              disabled={busy}
              style={textAreaStyle}
              maxLength={1200}
            />
          </label>

          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>{uiText('components.system.prompt.optional.36b1d7')}</span>
            <textarea
              className={TEXTAREA_CLASS}
              rows={6}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              disabled={busy}
              placeholder={uiText('console.initial.instructions.that.guide.the.agent.s.behavior.you.4f7786')}
              style={systemPromptStyle}
            />
          </label>

          <div style={fieldStyle}>
            <span style={fieldLabelStyle}>{uiText('components.initial.backend.optional.e163b4')}</span>
            <select
              className="lk-select lk-control-compact"
              value={backendKind}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'model' || value === 'acp' || value === 'none') {
                  setBackendKind(value);
                  setSelectedModelId('');
                  setSelectedAcpProviderId('');
                }
              }}
              disabled={busy}
              style={controlStyle}
              aria-label={uiText('components.initial.backend.optional.e163b4')}
            >
              <option value="none">{uiText('console.none.configure.later.00abff')}</option>
              <option value="model">{uiText('agents.type.llm')}</option>
              <option value="acp">{uiText('agents.type.acp')}</option>
            </select>
            {backendKind === 'model' ? (
              <select
                className="lk-select lk-control-compact"
                value={selectedModelId}
                onChange={(event) => setSelectedModelId(event.target.value)}
                disabled={busy}
                style={controlStyle}
                aria-label={uiText('projects.select.a.model.a1b2c4')}
              >
                <option value="">{uiText('projects.select.a.model.a1b2c4')}</option>
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                    {model.provider?.name ? ` (${model.provider.name})` : ''}
                    {model.interactionKind === 'choice' ? ' · System 1 (choice)' : ''}
                  </option>
                ))}
              </select>
            ) : null}
            {backendKind === 'acp' ? (
              <select
                className="lk-select lk-control-compact"
                value={selectedAcpProviderId}
                onChange={(event) => setSelectedAcpProviderId(event.target.value)}
                disabled={busy}
                style={controlStyle}
                aria-label={uiText('console.select.an.acp.provider.to.add.to.the.sequence.785527')}
              >
                <option value="">{uiText('console.select.an.acp.provider.to.add.to.the.sequence.785527')}</option>
                {acpProviders.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name} — {provider.command}
                  </option>
                ))}
              </select>
            ) : null}
            {backendKind === 'acp' && !acpProvidersQuery.isLoading && acpProviders.length === 0 ? (
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
                {uiText('console.no.acp.provider.configured.create.one.on.the.acp.41e373')}
              </span>
            ) : null}
            {systemOneSelected ? (
              <label style={fieldStyle}>
                <span style={fieldLabelStyle}>{uiText('console.newAgent.engineSystem1')}</span>
                <select
                  className="lk-select lk-control-compact"
                  value={effectiveEngineId ?? ''}
                  onChange={(event) => setSelectedDecisionEngineId(event.target.value)}
                  style={controlStyle}
                >
                  {engines.map((engine) => (
                    <option key={engine.id} value={engine.id}>
                      {engine.name}
                      {engine.isDefault ? uiText('console.newAgent.engineDefaultSuffix') : ''}
                    </option>
                  ))}
                </select>
                <span>{uiText('console.newAgent.engineHelp')}</span>
              </label>
            ) : null}
          </div>

          {errorMessage && (
            <div
              id="new-agent-dialog-error"
              role="alert"
              style={{
                color: 'var(--lk-err)',
                background: 'var(--lk-err-soft)',
                border: '1px solid color-mix(in oklab, var(--lk-err) 35%, transparent)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12,
                lineHeight: 1.45,
                overflowWrap: 'anywhere',
              }}
            >
              {errorMessage}
            </div>
          )}
        </div>

        <div style={dialogFooterStyle}>
          <Button size="sm" onClick={onClose} disabled={busy} type="button" style={dialogButtonStyle}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} type="submit" disabled={busy} style={dialogButtonStyle}>
            {busy ? uiText('console.creating.agent.257286') : uiText('agents.create.agent.ba3b25')}
          </Button>
        </div>
      </form>
    </div>
  );
}
