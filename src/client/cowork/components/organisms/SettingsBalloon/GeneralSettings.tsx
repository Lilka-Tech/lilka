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
import { ToastRenderer, useToast } from '@/client/shared/components/molecules/Toast';

export const GeneralSettings: React.FC = () => {
  const { data: settings, isLoading } = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const updateSettings = trpc.userSettingsRouter.updateUserSettings.useMutation();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const [saved, setSaved] = useState(false);

  const [form, setForm] = useState<UserSettingsFormState>(createUserSettingsFormState());

  useEffect(() => {
    setForm(createUserSettingsFormState(settings));
  }, [settings]);

  const handleSave = async () => {
    if (!settings) return;
    try {
      await updateSettings.mutateAsync(buildUserSettingsUpdateInput(settings.id, form));
      utils.userSettingsRouter.queryUserSettings.invalidate();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      showError('Erro ao salvar configurações');
    }
  };

  if (isLoading) {
    return (
      <Typography variant="body" color="surface-variant">
        Carregando...
      </Typography>
    );
  }

  return (
    <div className="general-settings">
      <Typography variant="body" color="surface-variant" className="general-settings-hint">
        Configurações padrão de geração de texto e execução de agentes.
      </Typography>

      <div className="general-settings-group">
        <Typography variant="label" className="general-settings-group-title">
          Geração de Texto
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
            helperText="Criatividade (0 = determinístico, 2 = muito criativo)"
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
          <div className="general-settings-row">
            <FormField
              label="Top P"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={form.defaultTopP}
              onChange={(e) => setForm({ ...form, defaultTopP: e.target.value })}
              placeholder="Padrão"
              helperText="Nucleus sampling (0 a 1)"
            />
            <FormField
              label="Penalidade Presença"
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
              label="Penalidade Frequência"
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
      </div>

      <div className="general-settings-group">
        <Typography variant="label" className="general-settings-group-title">
          Execução
        </Typography>
        <div className="general-settings-fields">
          <FormField
            label={`Timeout por Step (${Math.round(form.defaultTimeout / 1000)}s)`}
            type="number"
            min={5000}
            step={1000}
            value={form.defaultTimeout}
            onChange={(e) => setForm({ ...form, defaultTimeout: Number(e.target.value) })}
            helperText="Tempo máximo por step em ms. Cada tool call reinicia o timer."
          />
          <div className="general-settings-row">
            <div className="general-settings-field">
              <Typography variant="label" className="field-label">
                Execução de Tools
              </Typography>
              <select
                className="general-settings-select"
                value={form.toolExecutionMode}
                onChange={(e) => setForm({ ...form, toolExecutionMode: e.target.value as 'auto' | 'manual' })}
              >
                <option value="auto">Automático</option>
                <option value="manual">Manual (confirmação)</option>
              </select>
            </div>
            <div className="general-settings-field">
              <Typography variant="label" className="field-label">
                Streaming
              </Typography>
              <button
                type="button"
                className={`toggle-switch ${form.enableStreaming ? 'on' : ''}`}
                onClick={() => setForm({ ...form, enableStreaming: !form.enableStreaming })}
              >
                <span className="toggle-knob" />
              </button>
              <Typography variant="body" color="surface-variant" style={{ fontSize: 'var(--text-xs)' }}>
                {form.enableStreaming ? 'Ativado' : 'Desativado'}
              </Typography>
            </div>
          </div>
        </div>
      </div>

      <div className="general-settings-actions">
        <Button variant="primary" onClick={handleSave} disabled={updateSettings.isPending}>
          {updateSettings.isPending ? 'Salvando...' : saved ? 'Salvo!' : 'Salvar'}
        </Button>
      </div>

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
};
