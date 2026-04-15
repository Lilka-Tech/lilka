import type React from 'react';
import { useEffect, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Select } from '@/client/lilka/components/molecules/Select';
import { Button } from '@/client/lilka/components/ui/button';
import { Switch } from '@/client/lilka/components/ui/switch';
import { trpc } from '@/client/lilka/service';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import {
  buildUserSettingsUpdateInput,
  createUserSettingsFormState,
  type UserSettingsFormState,
} from '../UserSettings/user-settings-form';

const PANEL_CLASS =
  'flex h-full flex-col overflow-hidden rounded-[var(--radius-md)] bg-surface-container';
const CONTENT_CLASS =
  'flex flex-1 flex-col gap-[var(--spacing-4)] overflow-y-auto p-[var(--spacing-6)]';
const SECTION_CLASS =
  'rounded-[var(--radius-lg)] border border-[var(--outline-variant)] bg-surface-container-high p-[var(--spacing-5)] [&_.typography-title]:mb-[var(--spacing-4)]';
const FORM_CLASS = 'flex flex-col gap-[var(--spacing-4)]';
const INLINE_FIELD_CLASS = 'flex flex-col gap-[var(--spacing-2)]';
const SKELETON_CLASS =
  'h-[200px] rounded-[var(--radius-lg)] border border-[var(--outline-variant)] bg-surface-container-high animate-settings-skeleton-pulse';

const SettingsSkeleton: React.FC = () => (
  <div className={PANEL_CLASS}>
    <PanelHeader title="Configuracoes" icon="gear" />
    <div className={CONTENT_CLASS}>
      <div className={SKELETON_CLASS} />
      <div className={SKELETON_CLASS} />
    </div>
  </div>
);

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
    return <SettingsSkeleton />;
  }

  return (
    <div className={PANEL_CLASS}>
      <PanelHeader title="Configuracoes" icon="gear" />
      <div className={CONTENT_CLASS}>
        <div className={SECTION_CLASS}>
          <Typography variant="title">Geracao de Texto</Typography>
          <div className={FORM_CLASS}>
            <FormField
              label="Temperatura"
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={form.defaultTemperature}
              onChange={(e) => setForm({ ...form, defaultTemperature: Number(e.target.value) })}
              helperText="Controla a criatividade das respostas (0 = deterministico, 2 = muito criativo)"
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
            <FormField
              label="Top P"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={form.defaultTopP}
              onChange={(e) => setForm({ ...form, defaultTopP: e.target.value })}
              placeholder="Padrao do modelo"
              helperText="Nucleus sampling — alternativa a temperatura (0 a 1)"
            />
            <FormField
              label="Penalidade de Presenca"
              type="number"
              min={-2}
              max={2}
              step={0.1}
              value={form.defaultPresencePenalty}
              onChange={(e) => setForm({ ...form, defaultPresencePenalty: e.target.value })}
              placeholder="0"
              helperText="Penaliza tokens ja presentes no texto (-2 a 2)"
            />
            <FormField
              label="Penalidade de Frequencia"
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

        <div className={SECTION_CLASS}>
          <Typography variant="title">Execucao</Typography>
          <div className={FORM_CLASS}>
            <FormField
              label="Timeout por Step (ms)"
              type="number"
              min={5000}
              step={1000}
              value={form.defaultTimeout}
              onChange={(e) => setForm({ ...form, defaultTimeout: Number(e.target.value) })}
              helperText={`Tempo maximo por step de execucao (${Math.round(form.defaultTimeout / 1000)}s). Cada tool call reinicia o timer.`}
            />
            <div className={INLINE_FIELD_CLASS}>
              <Typography variant="label" className="mb-[var(--spacing-1)]">
                Modo de Execucao de Tools
              </Typography>
              <Select
                value={form.toolExecutionMode}
                onValueChange={(val) =>
                  setForm({ ...form, toolExecutionMode: val as 'auto' | 'manual' })
                }
                options={[
                  { value: 'auto', label: 'Automatico' },
                  { value: 'manual', label: 'Manual' },
                ]}
              />
              <Typography
                variant="body"
                color="surface-variant"
                className="text-[length:var(--text-xs)]"
              >
                Auto: executa tools automaticamente. Manual: pede confirmacao.
              </Typography>
            </div>
            <div className={INLINE_FIELD_CLASS}>
              <Typography variant="label" className="mb-[var(--spacing-1)]">
                Streaming
              </Typography>
              <div className="flex items-center gap-2">
                <Switch
                  checked={form.enableStreaming}
                  onCheckedChange={(checked) => setForm({ ...form, enableStreaming: checked })}
                />
                <Typography variant="body" color="surface-variant">
                  {form.enableStreaming ? 'Ativado' : 'Desativado'}
                </Typography>
              </div>
              <Typography
                variant="body"
                color="surface-variant"
                className="text-[length:var(--text-xs)]"
              >
                Exibe a resposta em tempo real conforme e gerada
              </Typography>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-[var(--spacing-2)]">
          <Button variant="primary" onClick={handleSave} disabled={updateSettings.isPending}>
            {updateSettings.isPending ? 'Salvando...' : saved ? 'Salvo!' : 'Salvar Configuracoes'}
          </Button>
        </div>
      </div>
    </div>
  );
};
