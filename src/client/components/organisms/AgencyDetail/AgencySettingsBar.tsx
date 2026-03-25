import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Icon } from '../../atoms/Icon/Icon';
import { Input } from '../../atoms/Input/Input';
import { Select } from '../../atoms/Select/Select';
import { Typography } from '../../atoms/Typography/Typography';
import './AgencySettingsBar.css';

interface AgencySettingsBarProps {
  agency: {
    id: string;
    name: string;
    description: string;
    outputPath: string;
    parentAgency?: { id: string; name: string } | null;
    triggerFolder?: string | null;
    enableDirectChat?: boolean;
  };
  agencyId: string;
}

interface AgencyForm {
  name: string;
  description: string;
  outputPath: string;
  parentAgencyId: string;
  triggerFolder: string;
  enableDirectChat: boolean;
}

interface TriggerForm {
  folderPath: string;
  isActive: boolean;
  watchForAdditions: boolean;
  watchForModifications: boolean;
  filePattern: string;
}

const emptyTrigger: TriggerForm = {
  folderPath: '',
  isActive: true,
  watchForAdditions: true,
  watchForModifications: false,
  filePattern: '',
};

export const AgencySettingsBar: React.FC<AgencySettingsBarProps> = ({ agency, agencyId }) => {
  const [showTrigger, setShowTrigger] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const utils = trpc.useUtils();
  const { data: allAgencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const { data: triggers } = trpc.triggerRouter.queryTriggers.useQuery();

  // Find trigger for this agency
  const triggerList = Array.isArray(triggers) ? triggers : triggers ? [triggers] : [];
  const existingTrigger = useMemo(
    () => triggerList.find((t: any) => t.agencyId === agencyId),
    [triggerList, agencyId],
  );

  const [agencyForm, setAgencyForm] = useState<AgencyForm>({
    name: agency.name,
    description: agency.description,
    outputPath: agency.outputPath,
    parentAgencyId: agency.parentAgency?.id || '',
    triggerFolder: (agency.triggerFolder as string) || '',
    enableDirectChat: agency.enableDirectChat || false,
  });

  const [triggerForm, setTriggerForm] = useState<TriggerForm>(emptyTrigger);

  useEffect(() => {
    setAgencyForm({
      name: agency.name,
      description: agency.description,
      outputPath: agency.outputPath,
      parentAgencyId: agency.parentAgency?.id || '',
      triggerFolder: (agency.triggerFolder as string) || '',
      enableDirectChat: agency.enableDirectChat || false,
    });
  }, [agency]);

  useEffect(() => {
    if (existingTrigger) {
      setTriggerForm({
        folderPath: (existingTrigger as any).folderPath || '',
        isActive: (existingTrigger as any).isActive ?? true,
        watchForAdditions: (existingTrigger as any).watchForAdditions ?? true,
        watchForModifications: (existingTrigger as any).watchForModifications ?? false,
        filePattern: (existingTrigger as any).filePattern || '',
      });
      setShowTrigger(true);
    }
  }, [existingTrigger]);

  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencyById.invalidate(agencyId);
      utils.agencyRouter.queryAgencies.invalidate();
      setIsDirty(false);
    },
  });

  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: () => utils.triggerRouter.queryTriggers.invalidate(),
  });

  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: () => utils.triggerRouter.queryTriggers.invalidate(),
  });

  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      setTriggerForm(emptyTrigger);
      setShowTrigger(false);
    },
  });

  const handleAgencyChange = (field: keyof AgencyForm, value: string | boolean) => {
    setAgencyForm((f) => ({ ...f, [field]: value }));
    setIsDirty(true);
  };

  const handleTriggerChange = (field: keyof TriggerForm, value: string | boolean) => {
    setTriggerForm((f) => ({ ...f, [field]: value }));
    setIsDirty(true);
  };

  const handleSave = async () => {
    // Save agency
    await updateAgency.mutateAsync({
      id: agencyId,
      name: agencyForm.name,
      description: agencyForm.description,
      outputPath: agencyForm.outputPath,
      parentAgencyId: agencyForm.parentAgencyId || undefined,
      triggerFolder: agencyForm.triggerFolder || undefined,
      enableDirectChat: agencyForm.enableDirectChat,
    });

    // Save trigger
    if (showTrigger && triggerForm.folderPath) {
      const triggerData = {
        folderPath: triggerForm.folderPath,
        agencyId,
        isActive: triggerForm.isActive,
        watchForAdditions: triggerForm.watchForAdditions,
        watchForModifications: triggerForm.watchForModifications,
        filePattern: triggerForm.filePattern || undefined,
      };

      if (existingTrigger) {
        await updateTrigger.mutateAsync({
          id: (existingTrigger as any).id,
          ...triggerData,
        });
      } else {
        await createTrigger.mutateAsync(triggerData);
      }
    } else if (!showTrigger && existingTrigger) {
      await deleteTrigger.mutateAsync((existingTrigger as any).id);
    }
  };

  const parentOptions = allAgencies?.filter((a) => a.id !== agencyId) || [];

  return (
    <div className="agency-settings-bar">
      <div className="settings-row">
        <div className="settings-field settings-field--name">
          <label className="settings-label">Nome</label>
          <Input
            fullWidth
            value={agencyForm.name}
            onChange={(e) => handleAgencyChange('name', e.target.value)}
          />
        </div>
        <div className="settings-field">
          <label className="settings-label">Descri\u00e7\u00e3o</label>
          <Input
            fullWidth
            value={agencyForm.description}
            onChange={(e) => handleAgencyChange('description', e.target.value)}
          />
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-field">
          <label className="settings-label">
            <Icon name="folder" size={14} /> Pasta de Sa\u00edda
          </label>
          <Input
            fullWidth
            value={agencyForm.outputPath}
            onChange={(e) => handleAgencyChange('outputPath', e.target.value)}
            placeholder="/caminho/de/saida"
          />
        </div>
        <div className="settings-field">
          <label className="settings-label">Ag\u00eancia Pai</label>
          <Select
            fullWidth
            value={agencyForm.parentAgencyId}
            onChange={(e) => handleAgencyChange('parentAgencyId', e.target.value)}
          >
            <option value="">Nenhuma</option>
            {parentOptions.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </Select>
        </div>
        <div className="settings-field settings-field--checkbox">
          <label className="settings-checkbox">
            <input
              type="checkbox"
              checked={agencyForm.enableDirectChat}
              onChange={(e) => handleAgencyChange('enableDirectChat', e.target.checked)}
            />
            Chat Direto
          </label>
        </div>
      </div>

      {/* Trigger Section */}
      <div className="settings-trigger-toggle">
        <label className="settings-checkbox">
          <input
            type="checkbox"
            checked={showTrigger}
            onChange={(e) => {
              setShowTrigger(e.target.checked);
              setIsDirty(true);
            }}
          />
          Habilitar Trigger (File Watcher)
        </label>
      </div>

      {showTrigger && (
        <div className="settings-trigger">
          <div className="settings-row">
            <div className="settings-field">
              <label className="settings-label">Pasta do Trigger</label>
              <Input
                fullWidth
                value={triggerForm.folderPath}
                onChange={(e) => handleTriggerChange('folderPath', e.target.value)}
                placeholder="/pasta/monitorada"
              />
            </div>
            <div className="settings-field">
              <label className="settings-label">Padr\u00e3o de Arquivo (regex)</label>
              <Input
                fullWidth
                value={triggerForm.filePattern}
                onChange={(e) => handleTriggerChange('filePattern', e.target.value)}
                placeholder="Ex: \.csv$"
              />
            </div>
          </div>
          <div className="settings-trigger-checks">
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={triggerForm.isActive}
                onChange={(e) => handleTriggerChange('isActive', e.target.checked)}
              />
              Ativo
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={triggerForm.watchForAdditions}
                onChange={(e) => handleTriggerChange('watchForAdditions', e.target.checked)}
              />
              Observar adi\u00e7\u00f5es
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={triggerForm.watchForModifications}
                onChange={(e) => handleTriggerChange('watchForModifications', e.target.checked)}
              />
              Observar modifica\u00e7\u00f5es
            </label>
          </div>
        </div>
      )}

      {isDirty && (
        <div className="settings-save-row">
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={updateAgency.isPending || createTrigger.isPending || updateTrigger.isPending}
          >
            {updateAgency.isPending ? 'Salvando...' : 'Salvar Configura\u00e7\u00f5es'}
          </Button>
        </div>
      )}
    </div>
  );
};
