import type React from 'react';
import { useEffect, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import {
  buildUserSettingsUpdateInput,
  createUserSettingsFormState,
  type UserSettingsFormState,
} from '../UserSettings/user-settings-form';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Select } from '@/client/lilka/components/atoms/Select';
import { Toggle } from '@/client/lilka/components/atoms/Toggle/Toggle';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';

const GeneralSkeleton: React.FC = () => (
  <div className="general-settings">
    <div className="settings-skeleton" style={{ width: '70%', height: '16px' }} />
    <div className="settings-skeleton settings-skeleton-card" />
    <div className="settings-skeleton settings-skeleton-card" />
  </div>
);

export const GeneralSettings: React.FC = () => {
  const { data: settings, isLoading } = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const updateSettings = trpc.userSettingsRouter.updateUserSettings.useMutation();
  const utils = trpc.useUtils();
  const [saved, setSaved] = useState(false);

  const [form, setForm] = useState<UserSettingsFormState>(createUserSettingsFormState());

  useEffect(() => {
    setForm(createUserSettingsFormState(settings));
  }, [settings]);

  const handleSave = async () => {
    if (!settings) return;
    await updateSettings.mutateAsync(buildUserSettingsUpdateInput(settings.id, form));
    utils.userSettingsRouter.queryUserSettings.invalidate();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (isLoading) {
    return <GeneralSkeleton />;
  }

  return (
    <div className="general-settings">
      <Typography variant="body" color="surface-variant" className="general-settings-hint">
        Configuracoes padrao de geracao de texto e execucao de agentes.
      </Typography>

      <Card variant="outlined" className="general-settings-card">
        <Typography variant="label" className="general-settings-group-title">
          Geracao de Texto
        </Typography>
        <div className="general-settings-fields">
          <FormField
            label="Temperatura"
            type="number"
            min={0}
            max={2}
            step={0.1}
            value={form.defaultTemperature}
            onChange={(e) => setForm({ ...form, defaultTemperature: Number(e.target.value) })}
            helperText="Criatividade (0 = deterministico, 2 = muito criativo)"
          />
          <FormField
            label="Max Tokens"
            type="number"
            min={1}
            step={1}
            value={form.defaultMaxTokens}
            onChange={(e) => setForm({ ...form, defaultMaxTokens: e.target.value })}
            placeholder="Sem limite"
            helperText="Limite maximo de tokens na resposta"
          />
          <div className="general-settings-row">
            <FormField
              label="Top P"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={form.defaultTopP}
              onChange={(e) => setForm({ ...form, defaultTopP: e.target.value })}
              placeholder="Padrao"
              helperText="Nucleus sampling (0 a 1)"
            />
            <FormField
              label="Penalidade Presenca"
              type="number"
              min={-2}
              max={2}
              step={0.1}
              value={form.defaultPresencePenalty}
              onChange={(e) => setForm({ ...form, defaultPresencePenalty: e.target.value })}
              placeholder="0"
              helperText="-2 a 2"
            />
            <FormField
              label="Penalidade Frequencia"
              type="number"
              min={-2}
              max={2}
              step={0.1}
              value={form.defaultFrequencyPenalty}
              onChange={(e) => setForm({ ...form, defaultFrequencyPenalty: e.target.value })}
              placeholder="0"
              helperText="-2 a 2"
            />
          </div>
        </div>
      </Card>

      <Card variant="outlined" className="general-settings-card">
        <Typography variant="label" className="general-settings-group-title">
          Execucao
        </Typography>
        <div className="general-settings-fields">
          <FormField
            label={`Timeout por Step (${Math.round(form.defaultTimeout / 1000)}s)`}
            type="number"
            min={5000}
            step={1000}
            value={form.defaultTimeout}
            onChange={(e) => setForm({ ...form, defaultTimeout: Number(e.target.value) })}
            helperText="Tempo maximo por step em ms. Cada tool call reinicia o timer."
          />
          <div className="general-settings-row">
            <div className="general-settings-field">
              <Typography variant="label" className="field-label">
                Execucao de Tools
              </Typography>
              <Select
                value={form.toolExecutionMode}
                onChange={(e) => setForm({ ...form, toolExecutionMode: e.target.value as 'auto' | 'manual' })}
                fullWidth
              >
                <option value="auto">Automatico</option>
                <option value="manual">Manual (confirmacao)</option>
              </Select>
            </div>
            <div className="general-settings-field">
              <Typography variant="label" className="field-label">
                Streaming
              </Typography>
              <Toggle
                checked={form.enableStreaming}
                onChange={() => setForm({ ...form, enableStreaming: !form.enableStreaming })}
                label={form.enableStreaming ? 'Ativado' : 'Desativado'}
              />
            </div>
          </div>
        </div>
      </Card>

      <div className="general-settings-actions">
        <Button variant="primary" onClick={handleSave} disabled={updateSettings.isPending}>
          {updateSettings.isPending ? 'Salvando...' : saved ? 'Salvo!' : 'Salvar'}
        </Button>
      </div>
    </div>
  );
};
