import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

export interface MarketplacePublishDialogProps {
  onClose: () => void;
  onPublished?: (listingId: string) => void;
}

type ListingType = 'agency' | 'agent' | 'skill';

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  zIndex: 70,
};

const modalStyle: CSSProperties = {
  width: 520,
  maxWidth: '92vw',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

const typeTabsStyle: CSSProperties = {
  display: 'flex',
  gap: 2,
  background: 'var(--lk-bg-2)',
  padding: 2,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  alignSelf: 'flex-start',
};

/**
 * MarketplacePublishDialog — form backing `marketplaceRouter.publishListing`.
 * `packageJson` is a free-form record required by the DTO; we send a minimal
 * stub (`{ title, description }`) and leave a TODO for the full package
 * shape (version, entrypoint, etc) once the backend contract is finalized.
 */
export function MarketplacePublishDialog({ onClose, onPublished }: MarketplacePublishDialogProps) {
  const utils = trpc.useUtils();
  const [type, setType] = useState<ListingType>('agent');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [price, setPrice] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const publishListing = trpc.marketplaceRouter.publishListing.useMutation({
    onSuccess: (listing) => {
      utils.marketplaceRouter.listListings.invalidate();
      if (listing?.id) onPublished?.(listing.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message ?? 'Erro ao publicar listing.');
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !publishListing.isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, publishListing.isPending]);

  const tags = useMemo(
    () =>
      tagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10),
    [tagsRaw],
  );

  const handleSubmit = () => {
    setErrorMessage(null);
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    if (!trimmedTitle) {
      setErrorMessage('Título é obrigatório.');
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage('Descrição é obrigatória.');
      return;
    }
    publishListing.mutate({
      type,
      title: trimmedTitle,
      description: trimmedDescription,
      tags,
      price,
      currency: 'usd',
      // TODO(round-4): plug real LilkaPackage snapshot once publish flow emits
      // it (agency manifest, version, entrypoint). Server accepts z.record(any),
      // so a minimal stub unblocks the UI for now.
      packageJson: {
        title: trimmedTitle,
        description: trimmedDescription,
        type,
      },
    });
  };

  const typeOptions: Array<{ id: ListingType; label: string }> = [
    { id: 'agent', label: 'Agente' },
    { id: 'agency', label: 'Agência' },
    { id: 'skill', label: 'Skill' },
  ];

  return (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label="Fechar diálogo de publicação no marketplace"
        onClick={() => !publishListing.isPending && onClose()}
        disabled={publishListing.isPending}
        style={backdropButtonStyle}
      />
      <div style={modalStyle} role="dialog" aria-modal="true" aria-label="Publicar no marketplace">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name="Plus" size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>Publicar no marketplace</div>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={labelStyle}>Tipo</span>
            <div style={typeTabsStyle}>
              {typeOptions.map((opt) => {
                const active = opt.id === type;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setType(opt.id)}
                    style={{
                      padding: '4px 12px',
                      height: 24,
                      borderRadius: 4,
                      background: active ? 'var(--lk-panel)' : 'transparent',
                      border: 0,
                      color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={labelStyle}>Título</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Ex.: Analista de concorrência" style={inputStyle} />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={labelStyle}>Descrição</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="O que este listing entrega?"
              style={{ ...inputStyle, padding: '10px 12px', height: 'auto', resize: 'vertical', fontSize: 12 }}
            />
          </label>

          <div style={{ display: 'flex', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
              <span style={labelStyle}>Tags (até 10, separadas por vírgula)</span>
              <input value={tagsRaw} onChange={(e) => setTagsRaw(e.target.value)} placeholder="pesquisa, análise, vendas" style={inputStyle} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 120 }}>
              <span style={labelStyle}>Preço (USD)</span>
              <input
                type="number"
                min={0}
                step={1}
                value={price}
                onChange={(e) => setPrice(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                style={inputStyle}
              />
            </label>
          </div>

          {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button size="sm" onClick={onClose} disabled={publishListing.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSubmit} disabled={publishListing.isPending}>
            {publishListing.isPending ? 'Publicando…' : 'Publicar'}
          </Button>
        </div>
      </div>
    </div>
  );
}
