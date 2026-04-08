import type React from 'react';
import { useEffect, useState } from 'react';
import { trpc } from '@/client/shared/service';
import { Button } from '@/client/shared/components/atoms/Button';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { ToastRenderer, useToast } from '@/client/shared/components/molecules/Toast';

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
  ollama: { label: 'Ollama (Local)', placeholder: 'Não requer chave' },
  lmstudio: { label: 'LM Studio (Local)', placeholder: 'http://localhost:1234/v1' },
};

export const ProvidersSettings: React.FC = () => {
  const { data: providers, isLoading } = trpc.providerRouter.queryProviders.useQuery();
  const utils = trpc.useUtils();
  const updateProvider = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });

  const { toast, showError, hideToast } = useToast();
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
    try {
      await updateProvider.mutateAsync({
        id: provider.id,
        ...(isLocal ? { baseUrl: provider.baseUrl || undefined } : { apiKey: provider.apiKey || undefined }),
      });
      setProviderStates((prev) =>
        prev.map((p) => (p.id === provider.id ? { ...p, dirty: false } : p)),
      );
    } catch (err) {
      showError(`Erro ao salvar ${provider.name}: ${err instanceof Error ? err.message : 'Erro'}`);
    }
  };

  const handleSaveAll = async () => {
    const dirty = providerStates.filter((p) => p.dirty);
    for (const p of dirty) {
      await handleSave(p);
    }
  };

  const dirtyCount = providerStates.filter((p) => p.dirty).length;

  if (isLoading) {
    return (
      <div className="providers-settings">
        <Typography variant="body" color="surface-variant">
          Carregando provedores...
        </Typography>
      </div>
    );
  }

  return (
    <div className="providers-settings">
      <Typography variant="body" color="surface-variant" className="providers-hint">
        Ative os provedores adicionando suas chaves de API. Os modelos serão carregados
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
            <div key={provider.id} className="provider-item">
              <div className="provider-item__header">
                <div className="provider-item__info">
                  <Typography variant="body" className="provider-item__name">
                    {info.label}
                  </Typography>
                  <span
                    className={`provider-status-dot ${provider.enabled ? 'active' : 'inactive'}`}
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
                  <input
                    className="provider-key-input"
                    type="text"
                    value={provider.baseUrl}
                    onChange={(e) => handleBaseUrlChange(provider.id, e.target.value)}
                    placeholder={info.placeholder}
                  />
                </div>
              ) : (
                <div className="provider-item__key-row">
                  <input
                    className="provider-key-input"
                    type={isVisible ? 'text' : 'password'}
                    value={provider.apiKey}
                    onChange={(e) => handleKeyChange(provider.id, e.target.value)}
                    placeholder={info.placeholder}
                  />
                  <button
                    type="button"
                    className="provider-key-toggle"
                    onClick={() => toggleKeyVisibility(provider.id)}
                    aria-label={isVisible ? 'Ocultar chave' : 'Mostrar chave'}
                  >
                    <Icon name="eye" size={14} />
                  </button>
                </div>
              )}
            </div>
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

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
};
