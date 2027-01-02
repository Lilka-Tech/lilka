import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS, TEXTAREA_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { formatModelPipelineSummary } from '@/client/lilka/features/console/modelPresentation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type AgentCognitiveKind, isChoiceModel } from '@/client/lilka/utils/agent-cognitive-kind';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import { groupModelsForPicker } from '@/client/lilka/utils/model-picker-groups';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import styles from './NewAgentDialog.module.css';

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
  const [cognitiveKind, setCognitiveKind] = useState<AgentCognitiveKind>('system2');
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
    interactionKind?: 'choice' | 'generative' | 'embedding' | 'transcription' | 'media';
    inputModalities?: string[] | null;
    outputModalities?: string[] | null;
    pipelineTag?: string | null;
    provider?: { name?: string | null } | null;
  }>;
  const modelGroups = useMemo(
    () =>
      groupModelsForPicker(models, {
        lilkaFreeConfigured: cognitiveKind === 'system2' && lilkaFreeConfigured,
        filter: (model) =>
          cognitiveKind === 'system1'
            ? isChoiceModel(model as { id: string; interactionKind?: 'generative' | 'choice' | 'embedding' | 'transcription' | 'media' | null })
            : !isChoiceModel(model as { id: string; interactionKind?: 'generative' | 'choice' | 'embedding' | 'transcription' | 'media' | null }),
      }),
    [models, cognitiveKind, lilkaFreeConfigured],
  );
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
      onCreated(agent.id, cognitiveKind === 'system1' ? 'identity' : undefined);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message || uiText('console.could.not.create.the.agent.9ee99e'));
    },
  });

  useEffect(() => {
    if (cognitiveKind === 'system1' || !lilkaFreeConfigured || backendKind !== 'none' || selectedModelId) return;
    const lilkaFreeModel = models.find(isLilkaFreeModel);
    if (!lilkaFreeModel) return;
    setBackendKind('model');
    setSelectedModelId(lilkaFreeModel.id);
  }, [backendKind, cognitiveKind, lilkaFreeConfigured, models, selectedModelId]);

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
      cognitiveKind === 'system1'
        ? selectedModelId
          ? [{ type: 'model' as const, id: selectedModelId }]
          : []
        : backendKind === 'model' && selectedModelId
          ? [{ type: 'model' as const, id: selectedModelId }]
          : backendKind === 'acp' && selectedAcpProviderId
            ? [{ type: 'acp' as const, id: selectedAcpProviderId }]
            : [];

    createAgent.mutate({
      name: trimmedName,
      description: trimmedDescription,
      cognitiveKind,
      executionSequence,
      ...(scopeProjectId ? { scopeProjectId } : {}),
      ...(trimmedSystemPrompt ? { systemPrompt: trimmedSystemPrompt } : {}),
      ...(cognitiveKind === 'system2' && backendKind === 'model' ? { temperature: 0.7, topP: 0.95, frequencyPenalty: 0 } : {}),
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
        <span className={styles.title}>
          <Icon name="Agents" size="sm" aria-hidden="true" />
          {uiText('agents.new.agent.768362')}
        </span>
      }
      description={uiText('console.configure.a.name.description.and.prompt.to.create.a.7623c1')}
      describedById={errorMessage ? 'new-agent-dialog-error' : undefined}
      initialFocusRef={nameInputRef}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={busy} type="button" className={styles.dialogButton}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            type="submit"
            form={formId}
            disabled={busy}
            className={styles.dialogButton}
          >
            {busy ? uiText('console.creating.agent.257286') : uiText('agents.create.agent.ba3b25')}
          </Button>
        </>
      }
    >
      <Stack id={formId} onSubmit={handleSubmit} as="form" gap={12}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{uiText('account.name.13030d')}</span>
          <input
            ref={nameInputRef}
            className={`${INPUT_CLASS} ${styles.control}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={uiText('console.e.g.technical.writer.a02865')}
            disabled={busy}
            aria-invalid={errorMessage && !name.trim() ? true : undefined}
            maxLength={160}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>
            {uiText('components.description.469768')} {uiText('components.optional.qualifier')}
          </span>
          <textarea
            className={`${TEXTAREA_CLASS} ${styles.textarea}`}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={uiText('console.e.g.reviews.prs.writes.documentation.and.suggests.tests.6da4ed')}
            disabled={busy}
            maxLength={1200}
          />
        </label>

        <div className={styles.field}>
          <span className={styles.fieldLabel}>{uiText('agents.new.cognitiveKind')}</span>
          <select
            className={`lk-select lk-control-compact ${styles.control}`}
            value={cognitiveKind}
            onChange={(event) => {
              const nextKind = event.target.value as AgentCognitiveKind;
              setCognitiveKind(nextKind);
              setBackendKind('none');
              setSelectedModelId('');
              setSelectedAcpProviderId('');
            }}
            disabled={busy}
            aria-label={uiText('agents.new.cognitiveKind')}
          >
            <option value="system2">{uiText('agents.cognitive.badge.system2')}</option>
            <option value="system1">{uiText('agents.cognitive.badge.system1')}</option>
          </select>
          {cognitiveKind === 'system1' ? (
            <Text as="span" size={11} tone="muted" leading={1.45}>
              {uiText('agents.new.system1Hint')}
            </Text>
          ) : null}
        </div>

        <label className={styles.field}>
          <span className={styles.fieldLabel}>
            {cognitiveKind === 'system1' ? uiText('agents.prompt.system1Title') : uiText('components.system.prompt.optional.36b1d7')}
          </span>
          <textarea
            className={`${TEXTAREA_CLASS} ${styles.textarea} ${styles.systemPrompt}`}
            rows={6}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            disabled={busy}
            placeholder={
              cognitiveKind === 'system1'
                ? uiText('agents.prompt.system1Placeholder')
                : uiText('console.initial.instructions.that.guide.the.agent.s.behavior.you.4f7786')
            }
          />
        </label>

        {cognitiveKind === 'system1' ? (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{uiText('agents.new.system1ModelOptional')}</span>
            <select
              className={`lk-select lk-control-compact ${styles.control}`}
              value={selectedModelId}
              onChange={(event) => setSelectedModelId(event.target.value)}
              disabled={busy}
              aria-label={uiText('agentRuntime.system1.modelLabel')}
            >
              <option value="">{uiText('agentRuntime.system1.inheritDefault')}</option>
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
          </div>
        ) : (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{uiText('components.initial.backend.optional.e163b4')}</span>
            <select
              className={`lk-select lk-control-compact ${styles.control}`}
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
              aria-label={uiText('components.initial.backend.optional.e163b4')}
            >
              <option value="none">{uiText('console.none.configure.later.00abff')}</option>
              <option value="model">{uiText('agents.type.llm')}</option>
              <option value="acp">{uiText('agents.type.acp')}</option>
            </select>
            {backendKind === 'model' ? (
              <select
                className={`lk-select lk-control-compact ${styles.control}`}
                value={selectedModelId}
                onChange={(event) => setSelectedModelId(event.target.value)}
                disabled={busy}
                aria-label={uiText('projects.select.a.model.a1b2c4')}
              >
                <option value="">{uiText('projects.select.a.model.a1b2c4')}</option>
                {modelGroups.map((group) => (
                  <optgroup key={group.providerName} label={group.displayName}>
                    {group.models.map((model) => {
                      const taskSummary = formatModelPipelineSummary(model);
                      return (
                        <option key={model.id} value={model.id}>
                          {taskSummary ? `${model.name} ${taskSummary}` : model.name}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </select>
            ) : null}
            {backendKind === 'acp' ? (
              <select
                className={`lk-select lk-control-compact ${styles.control}`}
                value={selectedAcpProviderId}
                onChange={(event) => setSelectedAcpProviderId(event.target.value)}
                disabled={busy}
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
              <Text as="span" size={11} tone="muted" leading={1.45}>
                {uiText('console.no.acp.provider.configured.create.one.on.the.acp.41e373')}
              </Text>
            ) : null}
          </div>
        )}

        {errorMessage && (
          <Text id="new-agent-dialog-error" role="alert" as="div" size={12} tone="err" leading={1.45} className={styles.error}>
            {errorMessage}
          </Text>
        )}
      </Stack>
    </Dialog>
  );
}
