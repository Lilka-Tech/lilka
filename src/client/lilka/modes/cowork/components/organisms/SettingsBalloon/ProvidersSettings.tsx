import type React from 'react';
import { useEffect, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Input } from '@/client/lilka/components/atoms/Input';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';

interface ProviderState {
  id: string;
  name: string;
  apiKey: string;
  baseUrl: string;
  enabled: boolean;
  dirty: boolean;
}

const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio']);

const PROVIDER_LABELS: Record<string, { label: string; placeholder: string }> = {
  openai: { label: 'OpenAI', placeholder: 'sk-...' },
  anthropic: { label: 'Anthropic', placeholder: 'sk-ant-...' },
  google: { label: 'Google AI', placeholder: 'AIza...' },
  groq: { label: 'Groq', placeholder: 'gsk_...' },
  mistral: { label: 'Mistral', placeholder: 'sk-...' },
  cohere: { label: 'Cohere', placeholder: 'co-...' },
  together: { label: 'Together AI', placeholder: 'tog-...' },
  replicate: { label: 'Replicate', placeholder: 'r8_...' },
  huggingface: { label: 'Hugging Face', placeholder: 'hf_...' },
  openrouter: { label: 'OpenRouter', placeholder: 'sk-or-...' },
  opencode: { label: 'OpenCode', placeholder: 'oc-...' },
  ollama: { label: 'Ollama (Local)', placeholder: 'Nao requer chave' },
  lmstudio: { label: 'LM Studio (Local)', placeholder: 'http://localhost:1234/v1' },
};

const ProviderSkeleton: React.FC = () => (
  <div className="providers-settings">
    <div className="settings-skeleton" style={{ width: '75%', height: '16px' }} />
    {[1, 2, 3].map((i) => (
      <div key={i} className="settings-skeleton settings-skeleton-card" />
    ))}
  </div>
);

export const ProvidersSettings: React.FC = () => {
  const { data: providers, isLoading } = trpc.providerRouter.queryProviders.useQuery();
  const utils = trpc.useUtils();
  const updateProvider = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });

  const [providerStates, setProviderStates] = useState<ProviderState[]>([]);
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!providers) return;
    setProviderStates(
      providers.map((p) => ({
        id: p.id as string,
        name: p.name as string,
        apiKey: (p.apiKey as string) || '',
        baseUrl: (p.baseUrl as string) || '',
        enabled: LOCAL_PROVIDERS.has(p.name as string) ? !!(p.baseUrl as string) : !!p.apiKey,
        dirty: false,
      })),
    );
  }, [providers]);

  const toggleKeyVisibility = (id: string) => {
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleKeyChange = (id: string, apiKey: string) => {
    setProviderStates((prev) =>
      prev.map((p) => (p.id === id ? { ...p, apiKey, enabled: !!apiKey, dirty: true } : p)),
    );
  };

  const handleBaseUrlChange = (id: string, baseUrl: string) => {
    setProviderStates((prev) =>
      prev.map((p) => (p.id === id ? { ...p, baseUrl, enabled: !!baseUrl, dirty: true } : p)),
    );
  };

  const handleSave = async (provider: ProviderState) => {
    const isLocal = LOCAL_PROVIDERS.has(provider.name);
    await updateProvider.mutateAsync({
      id: provider.id,
      ...(isLocal ? { baseUrl: provider.baseUrl || undefined } : { apiKey: provider.apiKey || undefined }),
    });
    setProviderStates((prev) =>
      prev.map((p) => (p.id === provider.id ? { ...p, dirty: false } : p)),
    );
  };

  const handleSaveAll = async () => {
    const dirty = providerStates.filter((p) => p.dirty);
    for (const p of dirty) {
      await handleSave(p);
    }
  };

  const dirtyCount = providerStates.filter((p) => p.dirty).length;

  if (isLoading) {
    return <ProviderSkeleton />;
  }

  return (
    <div className="providers-settings">
      <Typography variant="body" color="surface-variant" className="providers-hint">
        Ative os provedores adicionando suas chaves de API. Os modelos serao carregados
        automaticamente.
      </Typography>

      <div className="providers-list">
        {providerStates.map((provider) => {
          const info = PROVIDER_LABELS[provider.name] || {
            label: provider.name,
            placeholder: 'Chave de API...',
          };
          const isVisible = visibleKeys.has(provider.id);
          const isLocal = LOCAL_PROVIDERS.has(provider.name);

          return (
            <Card
              key={provider.id}
              variant="outlined"
              className={`provider-card ${provider.dirty ? 'provider-card--dirty' : ''}`}
            >
              <div className="provider-item__header">
                <div className="provider-item__info">
                  <Typography variant="body" className="provider-item__name">
                    {info.label}
                  </Typography>
                  <Badge
                    label={provider.enabled ? 'Ativo' : 'Inativo'}
                    variant={provider.enabled ? 'primary' : 'outline'}
                    size="sm"
                  />
                </div>
                {provider.dirty && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleSave(provider)}
                    disabled={updateProvider.isPending}
                  >
                    Salvar
                  </Button>
                )}
              </div>
              {isLocal ? (
                <div className="provider-item__key-row">
                  <Input
                    type="text"
                    value={provider.baseUrl}
                    onChange={(e) => handleBaseUrlChange(provider.id, e.target.value)}
                    placeholder={info.placeholder}
                    fullWidth
                    className="provider-key-input-mono"
                  />
                </div>
              ) : (
                <div className="provider-item__key-row">
                  <Input
                    type={isVisible ? 'text' : 'password'}
                    value={provider.apiKey}
                    onChange={(e) => handleKeyChange(provider.id, e.target.value)}
                    placeholder={info.placeholder}
                    fullWidth
                    className="provider-key-input-mono"
                  />
                  <button
                    type="button"
                    className="provider-key-toggle"
                    onClick={() => toggleKeyVisibility(provider.id)}
                    aria-label={isVisible ? 'Ocultar chave' : 'Mostrar chave'}
                  >
                    <Icon name={isVisible ? 'eye-off' : 'eye'} size={14} />
                  </button>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {dirtyCount > 0 && (
        <div className="providers-save-all">
          <Button
            variant="primary"
            onClick={handleSaveAll}
            disabled={updateProvider.isPending}
            fullWidth
          >
            {updateProvider.isPending
              ? 'Salvando...'
              : `Salvar ${dirtyCount} provedor${dirtyCount > 1 ? 'es' : ''}`}
          </Button>
        </div>
      )}
    </div>
  );
};
