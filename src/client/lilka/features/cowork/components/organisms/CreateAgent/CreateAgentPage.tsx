import type React from 'react';
import { useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { Button } from '@/client/lilka/components/ui/button';
import { trpc } from '@/client/lilka/service';
import { useModels } from '../../../hooks/useModels';
import { ModelPicker } from '../../ModelPicker/ModelPicker';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';

export const CreateAgentPage: React.FC = () => {
  const { setActivePanel } = usePanel();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const { models } = useModels();

  const createAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: () => {
      utils.agentRouter.queryAgents.invalidate();
      setActivePanel('AGENTS_DASHBOARD');
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';
      showError(`Erro ao criar agente: ${message}`);
    },
  });

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    systemPrompt: '',
    modelId: '',
    temperature: 0.7,
    maxTokens: '',
    topP: 1,
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { id, value } = e.target;
    setFormData((prev) => ({ ...prev, [id]: value }));
  };

  const handleCreate = () => {
    if (!formData.name || !formData.description || !formData.systemPrompt) {
      showError('Preencha os campos obrigatórios: nome, descrição e system prompt.');
      return;
    }
    if (!formData.modelId) {
      showError('Selecione um modelo. É obrigatório para o agente funcionar.');
      return;
    }

    createAgent.mutate({
      name: formData.name,
      description: formData.description,
      systemPrompt: formData.systemPrompt,
      modelId: formData.modelId,
      ...(formData.maxTokens && { maxTokens: parseInt(formData.maxTokens, 10) }),
      ...(formData.temperature !== undefined && { temperature: Number(formData.temperature) }),
      ...(formData.topP !== undefined && { topP: Number(formData.topP) }),
    });
  };

  return (
    <div className="flex flex-1 flex-col h-full">
      <PanelHeader title="Criar Novo Agente" icon="bot" />
      <div className="flex flex-1 flex-col gap-[var(--spacing-6)] overflow-y-auto p-[var(--spacing-6)]">
        <Typography variant="body" color="surface-variant" className="max-w-[640px]">
          Configure as regras, personalidade e modelo do seu novo agente.
        </Typography>

        <div className="flex flex-col gap-[var(--spacing-4)] max-w-[640px]">
          <Typography variant="title">Informações Básicas</Typography>

          <FormField
            id="name"
            label="Nome do Agente"
            placeholder="Ex: Assistente de Código"
            value={formData.name}
            onChange={handleChange}
            fullWidth
          />

          <FormField
            id="description"
            label="Descrição"
            placeholder="Para que serve este agente?"
            value={formData.description}
            onChange={handleChange}
            fullWidth
          />

          <div className="lilka-form-field field-full">
            <label htmlFor="systemPrompt">
              <Typography variant="label" className="field-label">
                System Prompt
              </Typography>
            </label>
            <textarea
              id="systemPrompt"
              className="lilka-input min-h-[120px] resize-y p-[var(--spacing-3)] font-mono"
              placeholder="Instruções e personalidade do agente..."
              value={formData.systemPrompt}
              onChange={handleChange}
            />
          </div>
        </div>

        <div className="flex flex-col gap-[var(--spacing-4)] max-w-[640px]">
          <Typography variant="title">Modelo</Typography>
          <div className="lilka-form-field field-full">
            <Typography variant="label" className="field-label">
              Modelo de IA *
            </Typography>
            <ModelPicker
              models={models}
              value={formData.modelId}
              onChange={(modelId) => setFormData((prev) => ({ ...prev, modelId }))}
              placeholder="Selecione um modelo..."
            />
            {!formData.modelId && (
              <Typography variant="label" color="surface-variant" className="field-helper">
                Obrigatório. Se não há modelos, configure um provedor com chave de API em
                Configurações.
              </Typography>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-[var(--spacing-4)] max-w-[640px]">
          <Typography variant="title">Configurações Avançadas</Typography>
          <div className="flex items-start gap-[var(--spacing-3)] [&>*]:flex-1">
            <FormField
              id="temperature"
              label="Temperatura (0 - 2)"
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={formData.temperature}
              onChange={handleChange}
            />
            <FormField
              id="maxTokens"
              label="Max Tokens (Opcional)"
              type="number"
              placeholder="Ex: 4096"
              value={formData.maxTokens}
              onChange={handleChange}
            />
          </div>
        </div>

        <div className="mt-[var(--spacing-4)] flex max-w-[640px] justify-start gap-[var(--spacing-4)]">
          <Button variant="cancel" onClick={() => setActivePanel('AGENTS_DASHBOARD')}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={handleCreate} disabled={createAgent.isPending}>
            {createAgent.isPending ? 'Criando...' : 'Criar Agente'}
          </Button>
        </div>
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
};
