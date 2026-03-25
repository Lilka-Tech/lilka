import type React from 'react';
import { useState } from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Button } from '../../atoms/Button/Button';
import { Input } from '../../atoms/Input/Input';
import { Select } from '../../atoms/Select/Select';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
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
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TriggerForm>(emptyForm);

  const { data: triggers, isLoading, error } = trpc.triggerRouter.queryTriggers.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const utils = trpc.useUtils();

  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      resetForm();
    },
  });

  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      resetForm();
    },
  });

  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
    },
  });

  const resetForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const handleSubmit = () => {
    if (!form.folderPath || !form.agencyId) return;
    const data = {
      folderPath: form.folderPath,
      agencyId: form.agencyId,
      isActive: form.isActive,
      watchForAdditions: form.watchForAdditions,
      watchForModifications: form.watchForModifications,
      filePattern: form.filePattern || undefined,
    };
    if (editingId) {
      updateTrigger.mutate({ id: editingId, ...data });
    } else {
      createTrigger.mutate(data);
    }
  };

  const handleEdit = (trigger: any) => {
    setEditingId(trigger.id);
    setForm({
      folderPath: trigger.folderPath,
      agencyId: trigger.agencyId,
      isActive: trigger.isActive ?? true,
      watchForAdditions: trigger.watchForAdditions ?? true,
      watchForModifications: trigger.watchForModifications ?? false,
      filePattern: trigger.filePattern || '',
    });
    setShowForm(true);
  };

  const handleDelete = (id: string) => {
    if (confirm('Excluir este trigger?')) {
      deleteTrigger.mutate(id);
    }
  };

  const getAgencyName = (agencyId: string) =>
    agencies?.find((a) => a.id === agencyId)?.name || agencyId;

  // Handle both array and single object response (due to DTO bug)
  const triggerList = Array.isArray(triggers) ? triggers : triggers ? [triggers] : [];

  return (
    <div className="lilka-triggers-dashboard">
      <PanelHeader title="Triggers" icon="folder" />
      <div className="triggers-content">
        <div className="triggers-header-actions">
          <Typography variant="body" color="surface-variant">
            Configure watchers de arquivos que disparam agencias automaticamente.
          </Typography>
          <Button
            variant="primary"
            onClick={() => {
              setShowForm(!showForm);
              if (showForm) resetForm();
            }}
          >
            {showForm ? 'Cancelar' : 'Novo Trigger'}
          </Button>
        </div>

        {showForm && (
          <div className="trigger-form">
            <Typography variant="label">{editingId ? 'Editar Trigger' : 'Novo Trigger'}</Typography>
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
                <span className="trigger-form-label">Agencia</span>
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
                <span className="trigger-form-label">Padrao de Arquivo (regex)</span>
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
                  Observar adicoes
                </label>
                <label className="trigger-checkbox">
                  <input
                    type="checkbox"
                    checked={form.watchForModifications}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, watchForModifications: e.target.checked }))
                    }
                  />
                  Observar modificacoes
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
                  createTrigger.isPending ||
                  updateTrigger.isPending
                }
              >
                {editingId ? 'Salvar' : 'Criar'}
              </Button>
              <Button variant="ghost" size="sm" onClick={resetForm}>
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
            <Typography variant="body" color="surface-variant">
              Nenhum trigger configurado.
            </Typography>
          ) : (
            triggerList.map((trigger: any) => (
              <Card key={trigger.id} variant="outlined" className="trigger-card">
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
                    label={`Agencia: ${getAgencyName(trigger.agencyId)}`}
                    variant="primary"
                    size="sm"
                  />
                  {trigger.watchForAdditions && (
                    <Badge label="Adicoes" variant="outline" size="sm" />
                  )}
                  {trigger.watchForModifications && (
                    <Badge label="Modificacoes" variant="outline" size="sm" />
                  )}
                  {trigger.filePattern && (
                    <Badge label={`Padrao: ${trigger.filePattern}`} variant="outline" size="sm" />
                  )}
                </div>
                <div className="trigger-card-actions">
                  <Button variant="ghost" size="sm" onClick={() => handleEdit(trigger)}>
                    Editar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => handleDelete(trigger.id)}>
                    Excluir
                  </Button>
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
