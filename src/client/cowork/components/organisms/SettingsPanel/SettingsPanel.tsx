import type React from 'react';
import { useEffect, useState } from 'react';
import { trpc } from '@/client/shared/service';
import {
  buildUserSettingsUpdateInput,
  createUserSettingsFormState,
  type UserSettingsFormState,
} from '../UserSettings/user-settings-form';
import { Button } from '@/client/shared/components/atoms/Button';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { FormField } from '@/client/shared/components/molecules/FormField';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import './SettingsPanel.css';

export const SettingsPanel: React.FC = () => {
  const { data: settings, isLoading } = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const updateSettings = trpc.userSettingsRouter.updateUserSettings.useMutation();
  const utils = trpc.useUtils();

  const [form, setForm] = useState<UserSettingsFormState>(createUserSettingsFormState());
  const [saved, setSaved] = useState(false);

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
    return (
      <div className="lilka-settings-panel">
        <PanelHeader title="Configurações" icon="gear" />
        <div className="settings-content">
          <Typography variant="body" color="surface-variant">Carregando...</Typography>
        </div>
      </div>
    );
  }

  return (
    <div className="lilka-settings-panel">
      <PanelHeader title="Configurações" icon="gear" />
      <div className="settings-content">
        <div className="settings-section">
          <Typography variant="title">Geração de Texto</Typography>
          <div className="settings-form">
            <FormField
              label="Temperatura"
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={form.defaultTemperature}
              onChange={(e) => setForm({ ...form, defaultTemperature: Number(e.target.value) })}
              helperText="Controla a criatividade das respostas (0 = determinístico, 2 = muito criativo)"
            />
            <FormField
              label="Max Tokens"
              type="number"
              min={1}
              step={1}
              value={form.defaultMaxTokens}
              onChange={(e) => setForm({ ...form, defaultMaxTokens: e.target.value })}
              placeholder="Sem limite"
              helperText="Limite máximo de tokens na resposta"
            />
            <FormField
              label="Top P"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={form.defaultTopP}
              onChange={(e) => setForm({ ...form, defaultTopP: e.target.value })}
              placeholder="Padrão do modelo"
              helperText="Nucleus sampling — alternativa à temperatura (0 a 1)"
            />
            <FormField
              label="Penalidade de Presença"
              type="number"
              min={-2}
              max={2}
              step={0.1}
              value={form.defaultPresencePenalty}
              onChange={(e) => setForm({ ...form, defaultPresencePenalty: e.target.value })}
              placeholder="0"
              helperText="Penaliza tokens já presentes no texto (-2 a 2)"
            />
            <FormField
              label="Penalidade de Frequência"
              type="number"
              min={-2}
              max={2}
              step={0.1}
              value={form.defaultFrequencyPenalty}
              onChange={(e) => setForm({ ...form, defaultFrequencyPenalty: e.target.value })}
              placeholder="0"
              helperText="Penaliza tokens repetidos (-2 a 2)"
            />
          </div>
        </div>

        <div className="settings-section">
          <Typography variant="title">Execução</Typography>
          <div className="settings-form">
            <FormField
              label="Timeout por Step (ms)"
              type="number"
              min={5000}
              step={1000}
              value={form.defaultTimeout}
              onChange={(e) => setForm({ ...form, defaultTimeout: Number(e.target.value) })}
              helperText={`Tempo máximo por step de execução (${Math.round(form.defaultTimeout / 1000)}s). Cada tool call reinicia o timer.`}
            />
            <div className="settings-field-inline">
              <Typography variant="label" className="field-label">Modo de Execução de Tools</Typography>
              <select
                className="settings-select"
                value={form.toolExecutionMode}
                onChange={(e) => setForm({ ...form, toolExecutionMode: e.target.value as 'auto' | 'manual' })}
              >
                <option value="auto">Automático</option>
                <option value="manual">Manual</option>
              </select>
              <Typography variant="body" color="surface-variant" className="field-hint">
                Auto: executa tools automaticamente. Manual: pede confirmação.
              </Typography>
            </div>
            <div className="settings-field-inline">
              <Typography variant="label" className="field-label">Streaming</Typography>
              <label className="settings-toggle">
                <input
                  type="checkbox"
                  checked={form.enableStreaming}
                  onChange={(e) => setForm({ ...form, enableStreaming: e.target.checked })}
                />
                <span className="toggle-label">{form.enableStreaming ? 'Ativado' : 'Desativado'}</span>
              </label>
              <Typography variant="body" color="surface-variant" className="field-hint">
                Exibe a resposta em tempo real conforme é gerada
              </Typography>
            </div>
          </div>
        </div>

        <div className="settings-actions">
          <Button variant="primary" onClick={handleSave} disabled={updateSettings.isPending}>
            {updateSettings.isPending ? 'Salvando...' : saved ? 'Salvo!' : 'Salvar Configurações'}
          </Button>
        </div>
      </div>
    </div>
  );
};
