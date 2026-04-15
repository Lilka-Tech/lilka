import type React from 'react';
import { useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Select } from '@/client/lilka/components/molecules/Select';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { Button } from '@/client/lilka/components/ui/button';
import { trpc } from '@/client/lilka/service';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';
import './CreateAgencyPage.css';

export const CreateAgencyPage: React.FC = () => {
  const { setActivePanel } = usePanel();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencies.invalidate();
      setActivePanel('AGENCIES_DASHBOARD');
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';
      showError(`Failed to create agency: ${message}`);
    },
  });

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    outputPath: '',
    outputFormat: 'md' as 'md' | 'txt' | 'json',
    parentAgencyId: '',
    triggerFolder: '',
    enableDirectChat: false,
  });

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const { id, value, type } = e.target;
    if (type === 'checkbox') {
      setFormData((prev) => ({ ...prev, [id]: (e.target as HTMLInputElement).checked }));
    } else {
      setFormData((prev) => ({ ...prev, [id]: value }));
    }
  };

  const handleCreate = () => {
    if (!formData.name || !formData.description) {
      showError('Por favor, preencha os campos obrigatórios: nome e descrição.');
      return;
    }

    createAgency.mutate({
      name: formData.name,
      description: formData.description,
      outputPath: formData.outputPath || undefined,
      outputFormat: formData.outputFormat,
      parentAgencyId: formData.parentAgencyId || undefined,
      triggerFolder: formData.triggerFolder || undefined,
      enableDirectChat: formData.enableDirectChat,
    });
  };

  return (
    <div className="lilka-create-agency-page">
      <PanelHeader title="Criar Nova Agência" icon="network" />
      <div className="create-agency-content">
        <Typography variant="body" color="surface-variant" className="create-agency-desc">
          Configure as informações da sua nova agência de aplicativos.
        </Typography>

        <div className="create-agency-form">
          <Typography variant="title">Informações Básicas</Typography>

          <FormField
            id="name"
            label="Nome da Agência"
            placeholder="Ex: Agencia de Processamento de Imagens"
            value={formData.name}
            onChange={handleChange}
            fullWidth
          />

          <FormField
            id="description"
            label="Descrição"
            placeholder="O que esta agência faz?"
            value={formData.description}
            onChange={handleChange}
            fullWidth
          />

          <div className="output-row">
            <FormField
              id="outputPath"
              label="Pasta de Saída"
              placeholder="Ex: ~/Downloads"
              value={formData.outputPath}
              onChange={handleChange}
              fullWidth
            />
            <div className="lilka-form-field format-select">
              <label htmlFor="outputFormat">
                <Typography variant="label" className="field-label">
                  Formato
                </Typography>
              </label>
              <Select
                fullWidth
                value={formData.outputFormat}
                onValueChange={(val) =>
                  setFormData((prev) => ({
                    ...prev,
                    outputFormat: val as 'md' | 'txt' | 'json',
                  }))
                }
                options={[
                  { value: 'md', label: 'Markdown (.md)' },
                  { value: 'txt', label: 'Texto (.txt)' },
                  { value: 'json', label: 'JSON (.json)' },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="create-agency-form">
          <Typography variant="title">Configurações</Typography>

          <div className="lilka-form-field field-full">
            <label htmlFor="parentAgencyId">
              <Typography variant="label" className="field-label">
                Agência Pai (Opcional)
              </Typography>
            </label>
            <select
              id="parentAgencyId"
              className="lilka-input"
              value={formData.parentAgencyId}
              onChange={handleChange}
            >
              <option value="">Nenhuma (Agência raiz)</option>
              {agencies?.map((agency) => (
                <option key={agency.id} value={agency.id}>
                  {agency.name}
                </option>
              ))}
            </select>
          </div>

          <FormField
            id="triggerFolder"
            label="Pasta de Trigger (Opcional)"
            placeholder="Ex: /watch/input"
            helperText="Quando arquivos forem adicionados nesta pasta, a agência será executada automaticamente"
            value={formData.triggerFolder}
            onChange={handleChange}
            fullWidth
          />

          <div className="lilka-form-field field-checkbox">
            <label className="checkbox-label">
              <input
                type="checkbox"
                id="enableDirectChat"
                checked={formData.enableDirectChat}
                onChange={handleChange}
              />
              <Typography variant="body">Habilitar Chat Direto</Typography>
            </label>
            <Typography variant="label" color="surface-variant" className="field-helper">
              Permite que o usuário envie mensagens diretamente para esta agência
            </Typography>
          </div>
        </div>

        <div className="create-agency-actions">
          <Button variant="cancel" onClick={() => setActivePanel('AGENCIES_DASHBOARD')}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={handleCreate} disabled={createAgency.isPending}>
            {createAgency.isPending ? 'Criando...' : 'Criar Agência'}
          </Button>
        </div>
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
};
