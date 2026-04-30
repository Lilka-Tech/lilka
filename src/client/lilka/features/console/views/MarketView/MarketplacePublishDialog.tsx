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

type ListingType = 'agency' | 'agent' | 'skill' | 'theme' | 'iconTheme';

const SEMVER_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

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
 * MarketplacePublishDialog — materializa um snapshot via
 * `packageRouter.exportAgency/Agent/Skill` (com semver) e publica o
 * pacote completo em `marketplaceRouter.publishListing`. Tier-0
 * 2026-04-21: package é artefato fechado, imutável, versionado com
 * semver, entrypoint é fluxo nomeado.
 */
export function MarketplacePublishDialog({ onClose, onPublished }: MarketplacePublishDialogProps) {
  const utils = trpc.useUtils();
  const trpcClient = trpc.useUtils().client;
  const [type, setType] = useState<ListingType>('agent');
  const [entityId, setEntityId] = useState('');
  const [semver, setSemver] = useState('1.0.0');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [price, setPrice] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPackaging, setIsPackaging] = useState(false);
  const themesQuery = trpc.appearanceRouter.listThemes.useQuery();
  const iconThemesQuery = trpc.appearanceRouter.listIconThemes.useQuery();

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
      if (e.key === 'Escape' && !publishListing.isPending && !isPackaging) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, publishListing.isPending, isPackaging]);

  const tags = useMemo(
    () =>
      tagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10),
    [tagsRaw],
  );

  const handleSubmit = async () => {
    setErrorMessage(null);
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const trimmedEntityId = entityId.trim();
    const trimmedSemver = semver.trim();
    if (!trimmedTitle) return setErrorMessage('Título é obrigatório.');
    if (!trimmedDescription) return setErrorMessage('Descrição é obrigatória.');
    if (!trimmedEntityId) return setErrorMessage(`ID do ${type} a empacotar é obrigatório.`);
    if (!SEMVER_REGEX.test(trimmedSemver)) return setErrorMessage('Semver inválido (ex.: 1.0.0 ou 1.2.0-beta).');

    setIsPackaging(true);
    try {
      const packageJson =
        type === 'agency'
          ? await trpcClient.packageRouter.exportAgency.query({ id: trimmedEntityId, semver: trimmedSemver })
          : type === 'agent'
            ? await trpcClient.packageRouter.exportAgent.query({ id: trimmedEntityId, semver: trimmedSemver })
            : type === 'skill'
              ? await trpcClient.packageRouter.exportSkill.query({ id: trimmedEntityId, semver: trimmedSemver })
              : type === 'theme'
                ? await trpcClient.appearanceRouter.exportTheme.query({ id: trimmedEntityId })
                : await trpcClient.appearanceRouter.exportIconTheme.query({ id: trimmedEntityId });
      publishListing.mutate({
        type,
        title: trimmedTitle,
        description: trimmedDescription,
        tags,
        price,
        currency: 'usd',
        packageJson,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao gerar snapshot do pacote.');
    } finally {
      setIsPackaging(false);
    }
  };

  const typeOptions: Array<{ id: ListingType; label: string }> = [
    { id: 'agent', label: 'Agente' },
    { id: 'agency', label: 'Agência' },
    { id: 'skill', label: 'Skill' },
    { id: 'theme', label: 'Tema' },
    { id: 'iconTheme', label: 'Ícones' },
  ];

  const busy = publishListing.isPending || isPackaging;
  const busyLabel = isPackaging ? 'Empacotando…' : 'Publicando…';

  return (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label="Fechar diálogo de publicação no marketplace"
        onClick={() => !busy && onClose()}
        disabled={busy}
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

          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
              <span style={labelStyle}>{artifactLabel(type)} a empacotar</span>
              {type === 'theme' ? (
                <select value={entityId} onChange={(event) => setEntityId(event.target.value)} style={inputStyle}>
                  <option value="">Selecione um tema</option>
                  {(themesQuery.data ?? []).map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name}
                    </option>
                  ))}
                </select>
              ) : type === 'iconTheme' ? (
                <select value={entityId} onChange={(event) => setEntityId(event.target.value)} style={inputStyle}>
                  <option value="">Selecione um tema de ícones</option>
                  {(iconThemesQuery.data ?? []).map((iconTheme) => (
                    <option key={iconTheme.id} value={iconTheme.id}>
                      {iconTheme.name}
                    </option>
                  ))}
                </select>
              ) : (
                <EntityPicker type={type} value={entityId} onChange={setEntityId} />
              )}
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 130 }}>
              <span style={labelStyle}>Semver</span>
              <input
                value={semver}
                onChange={(e) => setSemver(e.target.value)}
                placeholder="1.0.0"
                style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }}
              />
            </label>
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
          <Button size="sm" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={() => void handleSubmit()} disabled={busy}>
            {busy ? busyLabel : 'Publicar'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * EntityPicker — native select powered por queries agnostic do tipo. Evita
 * pedir o UUID raw do usuário; para skills (ainda não suportadas no
 * AgentAgencyPicker canônico) usa `skillRouter.querySkills` direto.
 */
function EntityPicker({ type, value, onChange }: { type: ListingType; value: string; onChange: (id: string) => void }) {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: type === 'agent' });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { enabled: type === 'agency' });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery({}, { enabled: type === 'skill' });

  const options = (() => {
    if (type === 'agent') return (agentsQuery.data ?? []).map((a) => ({ id: a.id, label: a.name }));
    if (type === 'agency') return (agenciesQuery.data ?? []).map((a) => ({ id: a.id, label: a.name }));
    return (skillsQuery.data ?? []).map((s) => ({ id: s.id, label: s.name }));
  })();

  const isLoading = type === 'agent' ? agentsQuery.isLoading : type === 'agency' ? agenciesQuery.isLoading : skillsQuery.isLoading;

  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={isLoading} style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }}>
      <option value="" disabled>
        {isLoading ? 'Carregando…' : options.length === 0 ? `Nenhum ${type} disponível` : `Selecione um ${type}…`}
      </option>
      {options.map((opt) => (
        <option key={opt.id} value={opt.id}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

function artifactLabel(type: ListingType): string {
  if (type === 'agency') return 'Agência';
  if (type === 'agent') return 'Agente';
  if (type === 'skill') return 'Skill';
  if (type === 'theme') return 'Tema';
  return 'Tema de ícones';
}
