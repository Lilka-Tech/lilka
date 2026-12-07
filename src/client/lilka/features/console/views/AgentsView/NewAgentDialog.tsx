import { type CSSProperties, type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS, inputStyle, TEXTAREA_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import { groupModelsForPicker } from '@/client/lilka/utils/model-picker-groups';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import { Stack } from '@/client/lilka/components/ui/layout';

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

export interface NewAgentDialogProps {
  onClose: () => void;
  onCreated: (agentId: string, section?: string) => void;
  scopeProjectId?: string | null;
}

export function NewAgentDialog({ onClose, onCreated, scopeProjectId }: NewAgentDialogProps) {
  const utils = trpc.useUtils();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [backendKind, setBackendKind] = useState<'none' | 'model' | 'acp'>('none');
  const [selectedModelId, setSelectedModelId] = useState('');
  const [selectedAcpProviderId, setSelectedAcpProviderId] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const freeSetupQuery = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const lilkaFreeConfigured = isLilkaFreeConfigured(freeSetupQuery.data);
  const models = (modelsQuery.data ?? []) as Array<{
    id: string;
    name: string;
    interactionKind?: 'choice' | 'generative';
    provider?: { name?: string | null } | null;
  }>;
  const modelGroups = useMemo(() => groupModelsForPicker(models, { lilkaFreeConfigured }), [models, lilkaFreeConfigured]);
  const acpProvidersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const acpProviders = (acpProvidersQuery.data ?? []) as Array<{
    id: string;
    name: string;
    command: string;
  }>;
  const createAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: (agent) => {
      void utils.agentRouter.queryAgents.invalidate();
      if (scopeProjectId) {
        void utils.agentRouter.queryAgentsByProject.invalidate({
          projectId: scopeProjectId,
        });
        void utils.projectRouter.queryProjectById.invalidate({
          id: scopeProjectId,
        });
        void utils.projectRouter.queryProjects.invalidate();
      }
      onCreated(agent.id, models.find((model) => model.id === selectedModelId)?.interactionKind === 'choice' ? 'identity' : undefined);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message || uiText('console.could.not.create.the.agent.9ee99e'));
    },
  });

  useEffect(() => {
    if (!lilkaFreeConfigured || backendKind !== 'none' || selectedModelId) return;
    const lilkaFreeModel = models.find(isLilkaFreeModel);
    if (!lilkaFreeModel) return;
    setBackendKind('model');
    setSelectedModelId(lilkaFreeModel.id);
  }, [backendKind, lilkaFreeConfigured, models, selectedModelId]);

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
      ...(scopeProjectId ? { scopeProjectId } : {}),
      ...(trimmedSystemPrompt ? { systemPrompt: trimmedSystemPrompt } : {}),
      ...(backendKind === 'model' ? { temperature: 0.7, topP: 0.95, frequencyPenalty: 0 } : {}),
    });
  };

  const busy = createAgent.isPending;

  return (
    <Dialog
      open
      onClose={onClose}
      pending={busy}
      size="xl"
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <Icon name="Agents" size="sm" aria-hidden="true" />
          {uiText('agents.new.agent.768362')}
        </span>
      }
      description={uiText('console.configure.a.name.description.and.prompt.to.create.a.7623c1')}
      describedById={errorMessage ? 'new-agent-dialog-error' : undefined}
      initialFocusRef={nameInputRef}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={busy} type="button" style={dialogButtonStyle}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} type="submit" form={formId} disabled={busy} style={dialogButtonStyle}>
            {busy ? uiText('console.creating.agent.257286') : uiText('agents.create.agent.ba3b25')}
          </Button>
        </>
      }
    >
      <Stack id={formId} onSubmit={handleSubmit} as="form" gap={12}>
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
              {modelGroups.map((group) => (
                <optgroup key={group.providerName} label={group.displayName}>
                  {group.models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </optgroup>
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
            <span
              style={{
                fontSize: 11,
                color: 'var(--lk-fg-3)',
                lineHeight: 1.45,
              }}
            >
              {uiText('console.no.acp.provider.configured.create.one.on.the.acp.41e373')}
            </span>
          ) : null}
          {/* NOTE(Phase G — Decision Card v2): the System 1 Engine picker was removed. A System 1
              agent is created with the embedded single-Decision preset and edited in its own editor. */}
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
      </Stack>
    </Dialog>
  );
}
