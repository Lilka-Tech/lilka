import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { Inline } from '@/client/lilka/components/ui/layout';
import type { ModelListItem } from '@/client/lilka/features/console/modelPresentation';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsHookModelsConfig } from '@/shared/dotagents-sdk';

interface HookModelsSelectorPanelProps {
  scope: 'user' | 'project';
  projectId: string | null;
  packSlug: string;
  hookSlug?: string | null;
  currentModels?: DotAgentsHookModelsConfig | null;
  readOnly?: boolean;
  compact?: boolean;
  onSaved?: () => void;
  toast: {
    showSuccess: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

type CatalogOption = {
  id: string;
  ref: string;
  label: string;
};

function normalizeDraft(models?: DotAgentsHookModelsConfig | null): Required<Record<'model' | 'support' | 'decisions' | 'embeddings', string>> {
  const clean = (value: unknown) => {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    return trimmed === 'default' || trimmed === 'inherit' ? '' : trimmed;
  };
  return {
    model: clean(models?.model),
    support: clean(models?.support),
    decisions: clean(models?.decisions),
    embeddings: clean(models?.embeddings),
  };
}

function toCatalogOptions(models: ModelListItem[]): CatalogOption[] {
  return models
    .filter((m) => m.provider?.name !== 'custom-models')
    .map((m) => ({
      id: m.id,
      ref: m.provider?.name ? `${m.provider.name}/${m.name}` : m.name,
      label: m.provider?.name ? `${m.provider.name} / ${m.name}` : m.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function HookModelsSelectorPanel({
  scope,
  projectId,
  packSlug,
  hookSlug = null,
  currentModels = null,
  readOnly = false,
  compact = false,
  onSaved,
  toast,
}: HookModelsSelectorPanelProps) {
  const navigate = useNavigate();
  const modelsQuery = trpc.modelRouter.queryModels.useQuery(undefined, {
    staleTime: 30_000,
  });

  const initial = useMemo(() => normalizeDraft(currentModels), [currentModels]);
  const [draft, setDraft] = useState(initial);

  useEffect(() => {
    setDraft(initial);
  }, [initial]);

  const updateModels = trpc.hookConfigurationRouter.updateDotAgentsHookModels.useMutation({
    onSuccess: () => {
      toast.showSuccess(hookSlug ? `Modelos do hook "${hookSlug}" salvos.` : `Modelos do pacote "${packSlug}" salvos.`);
      onSaved?.();
    },
    onError: (err) => toast.showError(err.message),
  });

  const { generativeModels, decisionModels, embeddingModels } = useMemo(() => {
    const raw = (modelsQuery.data ?? []) as unknown as ModelListItem[];
    return {
      // Strictly generative models ONLY (never choice/Jev, embedding, or transcription)
      generativeModels: toCatalogOptions(raw.filter((m) => !m.interactionKind || m.interactionKind === 'generative')),
      decisionModels: toCatalogOptions(raw.filter((m) => m.interactionKind === 'choice')),
      embeddingModels: toCatalogOptions(raw.filter((m) => m.interactionKind === 'embedding')),
    };
  }, [modelsQuery.data]);

  const dirty =
    draft.model !== initial.model || draft.support !== initial.support || draft.decisions !== initial.decisions || draft.embeddings !== initial.embeddings;

  const handleSave = () => {
    updateModels.mutate({
      scope,
      projectId: scope === 'project' ? projectId : null,
      packSlug,
      hookSlug,
      models: {
        model: draft.model || null,
        support: draft.support || null,
        decisions: draft.decisions || null,
        embeddings: draft.embeddings || null,
      },
    });
  };

  const hasCustomSelection = Boolean(draft.model || draft.support || draft.decisions || draft.embeddings);

  const fields = (
    <>
      <div className={editorialStyles.grid2}>
        <FormSelect
          label="Modelo principal (ctx.model · Geração)"
          aria-label="Modelo principal do hook"
          value={draft.model}
          disabled={readOnly || updateModels.isPending}
          onChange={(event) => setDraft((prev) => ({ ...prev, model: event.target.value }))}
        >
          <option value="">{hookSlug ? 'Herdar do pacote / agente' : 'Herdar do agente em execução'}</option>
          {draft.model && !generativeModels.some((m) => m.ref === draft.model) ? <option value={draft.model}>{draft.model}</option> : null}
          {generativeModels.map((model) => (
            <option key={model.id} value={model.ref}>
              {model.label}
            </option>
          ))}
        </FormSelect>

        <FormSelect
          label="Modelo de suporte (ctx.supportModel · Geração)"
          aria-label="Modelo de suporte do hook"
          helperText="Apenas modelos de geração de texto (nunca Decisions/Jev)."
          value={draft.support}
          disabled={readOnly || updateModels.isPending}
          onChange={(event) => setDraft((prev) => ({ ...prev, support: event.target.value }))}
        >
          <option value="">{hookSlug ? 'Herdar do pacote' : 'Não configurado'}</option>
          <option value="disabled">Desativar ctx.supportModel</option>
          {draft.support && draft.support !== 'disabled' && !generativeModels.some((m) => m.ref === draft.support) ? (
            <option value={draft.support}>{draft.support}</option>
          ) : null}
          {generativeModels.map((model) => (
            <option key={model.id} value={model.ref}>
              {model.label}
            </option>
          ))}
        </FormSelect>

        <FormSelect
          label="Modelo de Decisions (ctx.decisions · Decisions)"
          aria-label="Modelo de Decisions do hook"
          helperText={decisionModels.length === 0 ? 'Nenhum modelo de Decisions cadastrado em Console › Models.' : undefined}
          value={draft.decisions}
          disabled={readOnly || updateModels.isPending}
          onChange={(event) => setDraft((prev) => ({ ...prev, decisions: event.target.value }))}
        >
          <option value="">{hookSlug ? 'Herdar do pacote' : 'Não configurado'}</option>
          <option value="disabled">Desativar ctx.decisions</option>
          {draft.decisions && draft.decisions !== 'disabled' && !decisionModels.some((m) => m.ref === draft.decisions) ? (
            <option value={draft.decisions}>{draft.decisions}</option>
          ) : null}
          {decisionModels.map((model) => (
            <option key={model.id} value={model.ref}>
              {model.label}
            </option>
          ))}
        </FormSelect>

        <FormSelect
          label="Modelo de Embeddings (ctx.embeddings · Embeddings)"
          aria-label="Modelo de Embeddings do hook"
          helperText={embeddingModels.length === 0 ? 'Nenhum modelo de Embeddings cadastrado em Console › Models.' : undefined}
          value={draft.embeddings}
          disabled={readOnly || updateModels.isPending}
          onChange={(event) => setDraft((prev) => ({ ...prev, embeddings: event.target.value }))}
        >
          <option value="">{hookSlug ? 'Herdar do pacote' : 'Não configurado'}</option>
          <option value="disabled">Desativar ctx.embeddings</option>
          {draft.embeddings && draft.embeddings !== 'disabled' && !embeddingModels.some((m) => m.ref === draft.embeddings) ? (
            <option value={draft.embeddings}>{draft.embeddings}</option>
          ) : null}
          {embeddingModels.map((model) => (
            <option key={model.id} value={model.ref}>
              {model.label}
            </option>
          ))}
        </FormSelect>
      </div>

      <Inline gap={8} align="center" wrap>
        {!readOnly ? (
          <Button type="button" size="sm" variant="primary" disabled={!dirty || updateModels.isPending} onClick={handleSave}>
            {updateModels.isPending ? 'Salvando…' : 'Salvar modelos'}
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" onClick={() => navigate(projectsHubPath('console', 'models'))}>
          <Icon name="Model" size="sm" /> Ver catálogo em Console › Models
        </Button>
      </Inline>
    </>
  );

  if (compact) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: '10px 12px',
          borderRadius: 'var(--lk-r-md)',
          border: '1px solid var(--lk-border)',
          background: 'var(--lk-bg)',
        }}
      >
        <Inline gap={8} align="center" wrap>
          <strong style={{ fontSize: 12 }}>Modelos deste hook (sobrescreve o pacote)</strong>
          {hasCustomSelection ? <Chip tone="accent">Customizado</Chip> : <Chip>Herdando do pacote</Chip>}
        </Inline>
        {fields}
      </div>
    );
  }

  return (
    <EditorialPanel
      eyebrow="Modelos do Catálogo · Console › Models"
      title="Modelos usados pelo pacote de hooks"
      description="Escolha explicitamente, entre os modelos disponíveis no catálogo do Console, qual será injetado em ctx.model, ctx.supportModel (apenas geração), ctx.decisions e ctx.embeddings. Gravado diretamente em index.ts."
      badge={hasCustomSelection ? <Chip tone="accent">Configurado</Chip> : <Chip>Sem modelos explícitos</Chip>}
    >
      {fields}
    </EditorialPanel>
  );
}
