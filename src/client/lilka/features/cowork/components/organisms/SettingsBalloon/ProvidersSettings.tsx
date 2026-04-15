import type React from 'react';
import { useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Button } from '@/client/lilka/components/ui/button';
import { Input } from '@/client/lilka/components/ui/input';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';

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

const SKELETON_CLASS =
  'min-h-4 mb-[var(--spacing-3)] rounded-[var(--radius-md)] bg-surface-container-high animate-skeleton-pulse';
const SKELETON_CARD_CLASS =
  'h-[72px] border border-[var(--outline-variant)] rounded-[var(--radius-md)] bg-surface-container-high animate-skeleton-pulse';
const KEY_INPUT_CLASS = 'font-mono text-[length:var(--text-sm)]';

const ProviderSkeleton: React.FC = () => (
  <div className="flex flex-col gap-[var(--spacing-4)]">
    <div className={SKELETON_CLASS} style={{ width: '75%', height: '16px' }} />
    {[1, 2, 3].map((i) => (
      <div key={i} className={SKELETON_CARD_CLASS} />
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
      ...(isLocal
        ? { baseUrl: provider.baseUrl || undefined }
        : { apiKey: provider.apiKey || undefined }),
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
    <div className="flex flex-col gap-[var(--spacing-4)]">
      <Typography
        variant="body"
        color="surface-variant"
        className="mb-[var(--spacing-2)]"
      >
        Ative os provedores adicionando suas chaves de API. Os modelos serao carregados
        automaticamente.
      </Typography>

      <div className="flex flex-col gap-[var(--spacing-3)]">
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
              className={cn(
                'px-[var(--spacing-4)] py-[var(--spacing-3)] transition-colors duration-[var(--transition-fast)]',
                provider.dirty && 'border-[var(--warning)]',
              )}
            >
              <div className="mb-[var(--spacing-2)] flex items-center justify-between">
                <div className="flex items-center gap-[var(--spacing-3)]">
                  <Typography variant="body" className="font-medium">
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
                <div className="flex items-center gap-[var(--spacing-2)]">
                  <Input
                    type="text"
                    value={provider.baseUrl}
                    onChange={(e) => handleBaseUrlChange(provider.id, e.target.value)}
                    placeholder={info.placeholder}
                    fullWidth
                    className={KEY_INPUT_CLASS}
                  />
                </div>
              ) : (
                <div className="flex items-center gap-[var(--spacing-2)]">
                  <Input
                    type={isVisible ? 'text' : 'password'}
                    value={provider.apiKey}
                    onChange={(e) => handleKeyChange(provider.id, e.target.value)}
                    placeholder={info.placeholder}
                    fullWidth
                    className={KEY_INPUT_CLASS}
                  />
                  <button
                    type="button"
                    className="flex shrink-0 cursor-pointer items-center rounded-[var(--radius-sm)] border-none bg-transparent p-[var(--spacing-1-5)] text-[var(--on-surface-variant)] transition-colors duration-[var(--transition-fast)] hover:text-[var(--on-surface)]"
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
        <div className="sticky bottom-0 pt-[var(--spacing-3)]">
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
