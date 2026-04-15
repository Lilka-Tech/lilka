import type React from 'react';
import { useEffect, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Select } from '@/client/lilka/components/molecules/Select';
import { Button } from '@/client/lilka/components/ui/button';
import { Switch } from '@/client/lilka/components/ui/switch';
import { trpc } from '@/client/lilka/service';
import {
  buildUserSettingsUpdateInput,
  createUserSettingsFormState,
  type UserSettingsFormState,
} from '../UserSettings/user-settings-form';

const SKELETON_CLASS =
  'min-h-4 mb-[var(--spacing-3)] rounded-[var(--radius-md)] bg-surface-container-high animate-skeleton-pulse';
const SKELETON_CARD_CLASS =
  'h-[72px] border border-[var(--outline-variant)] rounded-[var(--radius-md)] bg-surface-container-high animate-skeleton-pulse';
const GROUP_TITLE_CLASS =
  'block mb-[var(--spacing-3)] font-semibold tracking-[0.03em] uppercase text-[length:var(--text-xs)] text-[var(--on-surface-variant)]';

const GeneralSkeleton: React.FC = () => (
  <div className="flex flex-col gap-[var(--spacing-4)]">
    <div className={SKELETON_CLASS} style={{ width: '70%', height: '16px' }} />
    <div className={SKELETON_CARD_CLASS} />
    <div className={SKELETON_CARD_CLASS} />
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
    <div className="flex flex-col gap-[var(--spacing-4)]">
      <Typography
        variant="body"
        color="surface-variant"
        className="mb-[var(--spacing-1)]"
      >
        Configuracoes padrao de geracao de texto e execucao de agentes.
      </Typography>

      <Card variant="outlined" className="p-[var(--spacing-5)]">
        <Typography variant="label" className={GROUP_TITLE_CLASS}>
          Geracao de Texto
        </Typography>
        <div className="flex flex-col gap-[var(--spacing-3)]">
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
          <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-[var(--spacing-3)]">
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

      <Card variant="outlined" className="p-[var(--spacing-5)]">
        <Typography variant="label" className={GROUP_TITLE_CLASS}>
          Execucao
        </Typography>
        <div className="flex flex-col gap-[var(--spacing-3)]">
          <FormField
            label={`Timeout por Step (${Math.round(form.defaultTimeout / 1000)}s)`}
            type="number"
            min={5000}
            step={1000}
            value={form.defaultTimeout}
            onChange={(e) => setForm({ ...form, defaultTimeout: Number(e.target.value) })}
            helperText="Tempo maximo por step em ms. Cada tool call reinicia o timer."
          />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-[var(--spacing-3)]">
            <div className="flex flex-col gap-[var(--spacing-2)]">
              <Typography variant="label">Execucao de Tools</Typography>
              <Select
                value={form.toolExecutionMode}
                onValueChange={(val) =>
                  setForm({ ...form, toolExecutionMode: val as 'auto' | 'manual' })
                }
                fullWidth
                options={[
                  { value: 'auto', label: 'Automatico' },
                  { value: 'manual', label: 'Manual (confirmacao)' },
                ]}
              />
            </div>
            <div className="flex flex-col gap-[var(--spacing-2)]">
              <Typography variant="label">Streaming</Typography>
              <div className="flex items-center gap-2">
                <Switch
                  checked={form.enableStreaming}
                  onCheckedChange={(checked) => setForm({ ...form, enableStreaming: checked })}
                />
                <Typography variant="body" color="surface-variant">
                  {form.enableStreaming ? 'Ativado' : 'Desativado'}
                </Typography>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button variant="primary" onClick={handleSave} disabled={updateSettings.isPending}>
          {updateSettings.isPending ? 'Salvando...' : saved ? 'Salvo!' : 'Salvar'}
        </Button>
      </div>
    </div>
  );
};
