import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { type ModelListItem, providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { LocalModelDownloadDialog } from '@/client/lilka/features/console/views/SettingsView/tabs/LocalModelDownloadDialog';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { modelHasCapability } from '@/shared/models/model-capabilities';

/**
 * Selects which embedding model (from `Console › Models › Embeddings`) powers
 * Knowledge Labs' hybrid RAG (SQLite FTS5/BM25 + sqlite-vec KNN).
 * Provider endpoints and API keys are managed exclusively in `Console › Providers`.
 */
export function KnowledgeEmbeddingsConfigPanel() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [modelId, setModelId] = useState('');
  const [credentialId, setCredentialId] = useState('');
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [downloadDialogOpen, setDownloadDialogOpen] = useState(false);

  const settingsQuery = trpc.knowledgeLabsRouter.getEmbeddingSettings.useQuery(undefined, { staleTime: 30_000 });
  const modelsQuery = trpc.modelRouter.queryModels.useQuery(undefined, {
    staleTime: 30_000,
  });
  const providersQuery = trpc.providerRouter.queryProviders.useQuery(undefined, { staleTime: 30_000 });

  useEffect(() => {
    const data = settingsQuery.data;
    if (!data) return;
    setModelId(data.modelId ?? '');
    setCredentialId(data.credentialId ?? '');
  }, [settingsQuery.data]);

  const embeddingModels = useMemo(() => {
    const raw = (modelsQuery.data ?? []) as unknown as ModelListItem[];
    return raw
      .filter((model) => modelHasCapability(model, 'embeddings'))
      .sort((left, right) => {
        const providerCmp = providerDisplayName(left.provider?.name).localeCompare(providerDisplayName(right.provider?.name));
        return providerCmp !== 0 ? providerCmp : left.name.localeCompare(right.name);
      });
  }, [modelsQuery.data]);

  const selectedModel = useMemo(() => embeddingModels.find((model) => model.id === modelId) ?? null, [embeddingModels, modelId]);
  const selectedProvider = useMemo(
    () => (providersQuery.data ?? []).find((provider) => provider.id === selectedModel?.provider?.id) ?? null,
    [providersQuery.data, selectedModel?.provider?.id],
  );
  const providerCredentials = useMemo(() => (selectedProvider?.credentials ?? []).filter((cred) => cred.configured), [selectedProvider]);

  const updateMutation = trpc.knowledgeLabsRouter.updateEmbeddingSettings.useMutation({
    onSuccess: (result) => {
      void utils.knowledgeLabsRouter.getEmbeddingSettings.invalidate();
      setSavedNote(
        result.reprocessedRequired
          ? 'Modelo de embeddings salvo. Fontes publicadas foram marcadas para reindexação com o novo modelo.'
          : 'Modelo de embeddings salvo.',
      );
    },
  });

  const testMutation = trpc.knowledgeLabsRouter.testEmbeddingConnection.useMutation();

  const currentVector = settingsQuery.data?.vectorStore ?? null;
  const activeModelLabel = settingsQuery.data?.model
    ? `${providerDisplayName(settingsQuery.data.providerName)} / ${settingsQuery.data.model}`
    : 'Apenas FTS5 lexical';

  const dirty = (modelId || null) !== (settingsQuery.data?.modelId ?? null) || (credentialId || null) !== (settingsQuery.data?.credentialId ?? null);

  const handleSave = () => {
    setSavedNote(null);
    updateMutation.mutate({
      modelId: modelId || null,
      credentialId: modelId && credentialId ? credentialId : null,
    });
  };

  const handleTest = () => {
    setSavedNote(null);
    testMutation.mutate({
      modelId: modelId || null,
      credentialId: modelId && credentialId ? credentialId : null,
    });
  };

  return (
    <EditorialPanel
      eyebrow="RAG Híbrido · sqlite-vec + FTS5"
      title={uiText('knowledge.embeddings.title')}
      description={uiText('knowledge.embeddings.description')}
      badge={
        currentVector ? (
          <Chip tone="ok" className="lk-mono">
            {`${currentVector.dimension}d · ${activeModelLabel}`}
          </Chip>
        ) : (
          <Chip tone="default" className="lk-mono">
            {activeModelLabel}
          </Chip>
        )
      }
    >
      <div className={editorialStyles.grid2}>
        <FormSelect
          label={uiText('knowledge.embeddings.modelLabel')}
          aria-label={uiText('knowledge.embeddings.modelAria')}
          helperText={
            embeddingModels.length === 0
              ? 'Nenhum modelo de embeddings cadastrado. Adicione um em Console › Models › Embeddings.'
              : 'Endpoint e credenciais vêm automaticamente de Console › Providers.'
          }
          value={modelId}
          disabled={updateMutation.isPending}
          onChange={(event) => {
            setSavedNote(null);
            testMutation.reset();
            setModelId(event.target.value);
            setCredentialId('');
          }}
        >
          <option value="">{uiText('knowledge.embeddings.disabledOption')}</option>
          {embeddingModels.map((model) => (
            <option key={model.id} value={model.id}>
              {`${providerDisplayName(model.provider?.name)} / ${model.name}`}
            </option>
          ))}
        </FormSelect>

        {providerCredentials.length > 0 ? (
          <FormSelect
            label={uiText('knowledge.embeddings.credentialLabel')}
            aria-label={uiText('knowledge.embeddings.credentialAria')}
            value={credentialId}
            disabled={updateMutation.isPending}
            onChange={(event) => {
              setSavedNote(null);
              setCredentialId(event.target.value);
            }}
          >
            <option value="">{uiText('knowledge.embeddings.primaryKeyOption')}</option>
            {providerCredentials.map((cred) => (
              <option key={cred.id} value={cred.id}>
                {cred.name}
              </option>
            ))}
          </FormSelect>
        ) : null}
      </div>

      <Inline gap={8} wrap>
        <Button type="button" size="sm" variant="primary" disabled={!dirty || updateMutation.isPending} onClick={handleSave}>
          {updateMutation.isPending ? 'Salvando…' : 'Salvar modelo'}
        </Button>
        <Button type="button" size="sm" variant="default" disabled={!modelId || testMutation.isPending} onClick={handleTest}>
          <Icon name="Refresh" size="sm" /> {testMutation.isPending ? 'Testando…' : 'Testar conexão'}
        </Button>
        <Button type="button" size="sm" variant="default" leftIcon={<Icon name="Download" size="sm" />} onClick={() => setDownloadDialogOpen(true)}>
          {uiText('localModels.action.downloadAndUseLocal')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => navigate(projectsHubPath('console', 'models'))}>
          <Icon name="Model" size="sm" /> {uiText('knowledge.embeddings.catalogLink')}
        </Button>
      </Inline>

      {savedNote ? (
        <InlineStatus tone="success" compact>
          {savedNote}
        </InlineStatus>
      ) : null}
      {updateMutation.isError ? (
        <InlineStatus tone="error" compact>
          {updateMutation.error.message}
        </InlineStatus>
      ) : null}
      {testMutation.data ? (
        <InlineStatus tone={testMutation.data.available ? 'success' : 'error'} compact>
          {testMutation.data.available
            ? `Conectado (${testMutation.data.model}) — dimensão ${testMutation.data.dimension}d em ${testMutation.data.latencyMs}ms.`
            : (testMutation.data.error ?? 'Falha ao testar conexão de embeddings.')}
        </InlineStatus>
      ) : null}
      {testMutation.isError ? (
        <InlineStatus tone="error" compact>
          {testMutation.error.message}
        </InlineStatus>
      ) : null}

      <LocalModelDownloadDialog open={downloadDialogOpen} slot="embeddings" onClose={() => setDownloadDialogOpen(false)} />
    </EditorialPanel>
  );
}
