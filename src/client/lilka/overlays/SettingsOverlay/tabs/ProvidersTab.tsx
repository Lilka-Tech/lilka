import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { Button } from '../../../components/atoms/Button/index.js';
import { Chip } from '../../../components/atoms/Chip/index.js';
import { Icon } from '../../../components/atoms/Icon/index.js';
import { inputStyle } from '../../../components/molecules/inputStyle.js';

export function ProvidersTab() {
  const utils = trpc.useUtils();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const update = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftKey, setDraftKey] = useState('');

  const save = async (id: string) => {
    await update.mutateAsync({ id, apiKey: draftKey });
    setEditingId(null);
    setDraftKey('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Providers</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Credenciais para invocar modelos de terceiros.</div>
      </div>

      {(providers.data ?? []).map((p) => {
        const isEditing = editingId === p.id;
        const hasKey = Boolean(p.apiKey);
        return (
          <div
            key={p.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 12px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 'var(--lk-r-sm)',
            }}
          >
            <Icon name="Tool" size="sm" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 500 }}>{p.name}</div>
              <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                {p.baseUrl}
              </div>
            </div>
            {isEditing ? (
              <>
                <input
                  type="password"
                  placeholder="sk-..."
                  value={draftKey}
                  onChange={(e) => setDraftKey(e.target.value)}
                  style={{ ...inputStyle, width: 220 }}
                />
                <Button variant="primary" size="sm" onClick={() => save(p.id)}>
                  Salvar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingId(null);
                    setDraftKey('');
                  }}
                >
                  Cancelar
                </Button>
              </>
            ) : (
              <>
                <Chip tone={hasKey ? 'ok' : 'default'}>{hasKey ? 'configurado' : 'sem key'}</Chip>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => {
                    setEditingId(p.id);
                    setDraftKey('');
                  }}
                >
                  {hasKey ? 'Alterar key' : 'Adicionar key'}
                </Button>
              </>
            )}
          </div>
        );
      })}

      {providers.isLoading ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando…</div> : null}
      {(providers.data ?? []).length === 0 && !providers.isLoading ? (
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhum provider cadastrado.</div>
      ) : null}
    </div>
  );
}
