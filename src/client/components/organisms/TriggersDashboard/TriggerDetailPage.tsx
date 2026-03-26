import type React from 'react';
import { useState, useEffect } from 'react';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Input } from '../../atoms/Input/Input';
import { Select } from '../../atoms/Select/Select';
import { Typography } from '../../atoms/Typography/Typography';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './TriggersDashboard.css';

interface TriggerForm {
  folderPath: string;
  agencyId: string;
  isActive: boolean;
  watchForAdditions: boolean;
  watchForModifications: boolean;
  filePattern: string;
}

export const TriggerDetailPage: React.FC = () => {
  const { setActivePanel, selectedTriggerId } = useWorkspace();
  const utils = trpc.useUtils();

  const { data: triggers, isLoading, error } = trpc.triggerRouter.queryTriggers.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();

  const triggerList = Array.isArray(triggers) ? triggers : triggers ? [triggers] : [];
  const trigger = triggerList.find((t: any) => t.id === selectedTriggerId);

  const [form, setForm] = useState<TriggerForm>({
    folderPath: '',
    agencyId: '',
    isActive: true,
    watchForAdditions: true,
    watchForModifications: false,
    filePattern: '',
  });

  useEffect(() => {
    if (trigger) {
      setForm({
        folderPath: trigger.folderPath,
        agencyId: trigger.agencyId,
        isActive: trigger.isActive ?? true,
        watchForAdditions: trigger.watchForAdditions ?? true,
        watchForModifications: trigger.watchForModifications ?? false,
        filePattern: trigger.filePattern || '',
      });
    }
  }, [trigger?.id]);

  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      setActivePanel('TRIGGERS_DASHBOARD');
    },
  });

  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      setActivePanel('TRIGGERS_DASHBOARD');
    },
  });

  const handleSubmit = () => {
    if (!selectedTriggerId || !form.folderPath || !form.agencyId) return;
    updateTrigger.mutate({
      id: selectedTriggerId,
      folderPath: form.folderPath,
      agencyId: form.agencyId,
      isActive: form.isActive,
      watchForAdditions: form.watchForAdditions,
      watchForModifications: form.watchForModifications,
      filePattern: form.filePattern || undefined,
    });
  };

  const handleDelete = () => {
    if (!selectedTriggerId) return;
    if (confirm('Excluir este trigger?')) {
      deleteTrigger.mutate(selectedTriggerId);
    }
  };

  if (!selectedTriggerId) {
    return (
      <div className="lilka-triggers-dashboard">
        <PanelHeader
          title="Detalhes do Trigger"
          icon="zap"
          onBack={() => setActivePanel('TRIGGERS_DASHBOARD')}
        />
        <div className="triggers-content">
          <Typography variant="body" color="surface-variant">
            Selecione um trigger para ver os detalhes.
          </Typography>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="lilka-triggers-dashboard">
        <PanelHeader
          title="Detalhes do Trigger"
          icon="zap"
          onBack={() => setActivePanel('TRIGGERS_DASHBOARD')}
        />
        <div className="triggers-content">
          <Typography variant="body" color="surface-variant">
            Carregando...
          </Typography>
        </div>
      </div>
    );
  }

  if (error || !trigger) {
    return (
      <div className="lilka-triggers-dashboard">
        <PanelHeader
          title="Detalhes do Trigger"
          icon="zap"
          onBack={() => setActivePanel('TRIGGERS_DASHBOARD')}
        />
        <div className="triggers-content">
          <Typography variant="body" color="error">
            Erro ao carregar trigger: {error?.message || 'Não encontrado'}
          </Typography>
          <Button variant="primary" onClick={() => setActivePanel('TRIGGERS_DASHBOARD')}>
            Voltar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="lilka-triggers-dashboard">
      <PanelHeader
        title={trigger.folderPath || 'Trigger'}
        icon="zap"
        onBack={() => setActivePanel('TRIGGERS_DASHBOARD')}
      />
      <div className="triggers-content">
        <div className="trigger-form trigger-form--editing">
          <Typography variant="label">Editar Trigger</Typography>
          <div className="trigger-form-fields">
            <div className="trigger-form-row">
              <span className="trigger-form-label">Caminho da Pasta</span>
              <Input
                fullWidth
                value={form.folderPath}
                onChange={(e) => setForm((f) => ({ ...f, folderPath: e.target.value }))}
              />
            </div>
            <div className="trigger-form-row">
              <span className="trigger-form-label">Agência</span>
              <Select
                fullWidth
                value={form.agencyId}
                onChange={(e) => setForm((f) => ({ ...f, agencyId: e.target.value }))}
              >
                <option value="">Selecione...</option>
                {agencies?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="trigger-form-row">
              <span className="trigger-form-label">Padrão de Arquivo (regex)</span>
              <Input
                fullWidth
                value={form.filePattern}
                onChange={(e) => setForm((f) => ({ ...f, filePattern: e.target.value }))}
                placeholder="Ex: \.csv$"
              />
            </div>
            <div className="trigger-form-checkboxes">
              <label className="trigger-checkbox">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                />
                Ativo
              </label>
              <label className="trigger-checkbox">
                <input
                  type="checkbox"
                  checked={form.watchForAdditions}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, watchForAdditions: e.target.checked }))
                  }
                />
                Observar adições
              </label>
              <label className="trigger-checkbox">
                <input
                  type="checkbox"
                  checked={form.watchForModifications}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, watchForModifications: e.target.checked }))
                  }
                />
                Observar modificações
              </label>
            </div>
          </div>
          <div className="trigger-form-actions">
            <Button
              variant="primary"
              size="sm"
              onClick={handleSubmit}
              disabled={!form.folderPath || !form.agencyId || updateTrigger.isPending}
            >
              Salvar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDelete}
              disabled={deleteTrigger.isPending}
              style={{ color: 'var(--error)' }}
            >
              Excluir Trigger
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
