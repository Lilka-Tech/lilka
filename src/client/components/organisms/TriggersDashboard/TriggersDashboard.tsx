import type React from 'react';
import { useRef, useState } from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Button } from '../../atoms/Button/Button';
import { Icon } from '../../atoms/Icon/Icon';
import { Input } from '../../atoms/Input/Input';
import { Select } from '../../atoms/Select/Select';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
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

const emptyForm: TriggerForm = {
  folderPath: '',
  agencyId: '',
  isActive: true,
  watchForAdditions: true,
  watchForModifications: false,
  filePattern: '',
};

export const TriggersDashboard: React.FC = () => {
  const { setActivePanel, setSelectedTriggerId } = useWorkspace();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<TriggerForm>(emptyForm);
  const formRef = useRef<HTMLDivElement>(null);

  const { data: triggers, isLoading, error } = trpc.triggerRouter.queryTriggers.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const utils = trpc.useUtils();

  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      resetForm();
    },
  });

  const resetForm = () => {
    setShowForm(false);
    setForm(emptyForm);
  };

  const handleSubmit = () => {
    if (!form.folderPath || !form.agencyId) return;
    createTrigger.mutate({
      folderPath: form.folderPath,
      agencyId: form.agencyId,
      isActive: form.isActive,
      watchForAdditions: form.watchForAdditions,
      watchForModifications: form.watchForModifications,
      filePattern: form.filePattern || undefined,
    });
  };

  const getAgencyName = (agencyId: string) =>
    agencies?.find((a) => a.id === agencyId)?.name || agencyId;

  // Handle both array and single object response (due to DTO bug)
  const triggerList = Array.isArray(triggers) ? triggers : triggers ? [triggers] : [];

  return (
    <div className="lilka-triggers-dashboard">
      <PanelHeader title="Triggers" icon="zap" onActionClick={() => { setShowForm(!showForm); if (showForm) resetForm(); }} actionLabel={showForm ? 'Cancelar' : 'Novo Trigger'} />
      <div className="triggers-content">
        <div className="triggers-header-actions">
          <Typography variant="body" color="surface-variant">
            Configure watchers de arquivos que disparam agencias automaticamente.
          </Typography>
        </div>

        {showForm && (
          <div ref={formRef} className="trigger-form">
            <Typography variant="label">Novo Trigger</Typography>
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
                disabled={
                  !form.folderPath ||
                  !form.agencyId ||
                  createTrigger.isPending
                }
              >
                Criar
              </Button>
              <Button variant="cancel" size="sm" onClick={resetForm}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        <div className="triggers-list">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando triggers...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro: {error.message}
            </Typography>
          ) : triggerList.length === 0 ? (
            <div className="dashboard-empty-state">
              <Icon name="zap" size={48} className="empty-state-icon" />
              <Typography variant="body" color="surface-variant">
                Nenhum trigger configurado.
              </Typography>
              <Typography variant="label" color="surface-variant">
                Clique em 'Novo Trigger' para criar um.
              </Typography>
            </div>
          ) : (
            triggerList.map((trigger: any) => (
              <Card key={trigger.id} variant="outlined" className="trigger-card" onClick={() => { setSelectedTriggerId(trigger.id); setActivePanel('TRIGGER_DETAIL'); }}>
                <div className="trigger-card-header">
                  <Typography variant="body">{trigger.folderPath}</Typography>
                  <Badge
                    label={trigger.isActive ? 'Ativo' : 'Inativo'}
                    variant={trigger.isActive ? 'secondary' : 'outline'}
                    size="sm"
                  />
                </div>
                <div className="trigger-card-badges">
                  <Badge
                    label={`Agência: ${getAgencyName(trigger.agencyId)}`}
                    variant="primary"
                    size="sm"
                  />
                  {trigger.watchForAdditions && (
                    <Badge label="Adições" variant="outline" size="sm" />
                  )}
                  {trigger.watchForModifications && (
                    <Badge label="Modificações" variant="outline" size="sm" />
                  )}
                  {trigger.filePattern && (
                    <Badge label={`Padrão: ${trigger.filePattern}`} variant="outline" size="sm" />
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
