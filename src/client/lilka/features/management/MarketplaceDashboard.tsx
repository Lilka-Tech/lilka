import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { trpc } from '@/client/lilka/service';
import type { ListingOutput } from '@/server/shared/schemas';
import './MarketplaceDashboard.css';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type ListingType = 'agent' | 'agency' | 'skill';
type FilterType = 'all' | ListingType;
type SortKey = 'popular' | 'recent' | 'name';
type PublishStep = 'select' | 'details' | 'preview';

interface FilterChipProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

/* ------------------------------------------------------------------ */
/*  Subcomponents                                                      */
/* ------------------------------------------------------------------ */

const FilterChip: React.FC<FilterChipProps> = ({ label, active, onClick }) => (
  <button
    className={`mp-filter-chip ${active ? 'mp-filter-chip--active' : ''}`}
    onClick={onClick}
    type="button"
  >
    {label}
  </button>
);

const TYPE_ICON_MAP: Record<ListingType, 'bot' | 'building' | 'zap'> = {
  agent: 'bot',
  agency: 'building',
  skill: 'zap',
};

const TYPE_LABEL_MAP: Record<ListingType, string> = {
  agent: 'Agent',
  agency: 'Agency',
  skill: 'Skill',
};

/* ------------------------------------------------------------------ */
/*  Skeleton card for loading states                                   */
/* ------------------------------------------------------------------ */

const SkeletonCard: React.FC = () => (
  <div className="mp-card mp-card--skeleton">
    <div className="mp-card__header">
      <div className="mp-skeleton mp-skeleton--badge" />
    </div>
    <div className="mp-skeleton mp-skeleton--title" />
    <div className="mp-skeleton mp-skeleton--desc" />
    <div className="mp-skeleton mp-skeleton--desc mp-skeleton--desc-short" />
    <div className="mp-card__tags">
      <div className="mp-skeleton mp-skeleton--tag" />
      <div className="mp-skeleton mp-skeleton--tag" />
    </div>
    <div className="mp-card__footer">
      <div className="mp-skeleton mp-skeleton--meta" />
    </div>
  </div>
);

/* ------------------------------------------------------------------ */
/*  Listing Card                                                       */
/* ------------------------------------------------------------------ */

interface ListingCardProps {
  listing: ListingOutput;
  index: number;
  onClick: () => void;
}

const ListingCard: React.FC<ListingCardProps> = ({ listing, index, onClick }) => {
  const truncatedDesc =
    listing.description.length > 120
      ? `${listing.description.slice(0, 120)}...`
      : listing.description;

  return (
    <button
      className={`mp-card mp-card--type-${listing.type}`}
      onClick={onClick}
      type="button"
      style={{ animationDelay: `${index * 40}ms` }}
    >
      <div className="mp-card__header">
        <span className={`mp-type-badge mp-type-badge--${listing.type}`}>
          <Icon name={TYPE_ICON_MAP[listing.type]} size={12} />
          {TYPE_LABEL_MAP[listing.type]}
        </span>
        {listing.price > 0 && (
          <span className="mp-card__price">${(listing.price / 100).toFixed(2)}</span>
        )}
        {listing.price === 0 && <span className="mp-card__price mp-card__price--free">Free</span>}
      </div>

      <h3 className="mp-card__title">{listing.title}</h3>
      <p className="mp-card__desc">{truncatedDesc}</p>

      {listing.tags.length > 0 && (
        <div className="mp-card__tags">
          {listing.tags.slice(0, 3).map((tag) => (
            <span key={tag} className="mp-tag">
              {tag}
            </span>
          ))}
          {listing.tags.length > 3 && (
            <span className="mp-tag mp-tag--more">+{listing.tags.length - 3}</span>
          )}
        </div>
      )}

      <div className="mp-card__footer">
        <span className="mp-card__meta">
          <Icon name="download" size={13} />
          {listing.downloadCount.toLocaleString()}
        </span>
        <span className="mp-card__meta">
          <Icon name="user" size={13} />
          {listing.sellerName}
        </span>
      </div>
    </button>
  );
};

/* ------------------------------------------------------------------ */
/*  Detail Modal                                                       */
/* ------------------------------------------------------------------ */

interface DetailModalProps {
  listing: ListingOutput;
  onClose: () => void;
  onInstall: (listing: ListingOutput) => void;
  installing: boolean;
}

const DetailModal: React.FC<DetailModalProps> = ({ listing, onClose, onInstall, installing }) => {
  const backdropRef = useRef<HTMLDivElement>(null);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === backdropRef.current) onClose();
    },
    [onClose],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const formattedDate = listing.publishedAt
    ? new Date(listing.publishedAt).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;

  return (
    <div className="mp-modal-backdrop" ref={backdropRef} onClick={handleBackdropClick}>
      <div className="mp-modal">
        <div className="mp-modal__header">
          <div className="mp-modal__header-left">
            <span className={`mp-type-badge mp-type-badge--${listing.type}`}>
              <Icon name={TYPE_ICON_MAP[listing.type]} size={12} />
              {TYPE_LABEL_MAP[listing.type]}
            </span>
            <h2 className="mp-modal__title">{listing.title}</h2>
          </div>
          <button className="mp-modal__close" onClick={onClose} type="button">
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="mp-modal__body">
          <div className="mp-modal__meta-row">
            <span className="mp-card__meta">
              <Icon name="user" size={14} />
              {listing.sellerName}
            </span>
            <span className="mp-card__meta">
              <Icon name="download" size={14} />
              {listing.downloadCount.toLocaleString()} downloads
            </span>
            {formattedDate && (
              <span className="mp-card__meta">
                <Icon name="clock" size={14} />
                {formattedDate}
              </span>
            )}
            {listing.price === 0 ? (
              <span className="mp-card__price mp-card__price--free">Free</span>
            ) : (
              <span className="mp-card__price">${(listing.price / 100).toFixed(2)}</span>
            )}
          </div>

          {listing.tags.length > 0 && (
            <div className="mp-card__tags">
              {listing.tags.map((tag) => (
                <span key={tag} className="mp-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}

          <div className="mp-modal__description">
            {listing.description.split('\n').map((line) => (
              <p key={line}>{line || '\u00A0'}</p>
            ))}
          </div>
        </div>

        <div className="mp-modal__footer">
          <button className="mp-btn mp-btn--ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="mp-btn mp-btn--primary"
            onClick={() => onInstall(listing)}
            disabled={installing}
            type="button"
          >
            <Icon name="download" size={15} />
            {installing ? 'Installing...' : 'Install'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/*  Publish Modal                                                      */
/* ------------------------------------------------------------------ */

interface EntityOption {
  id: string;
  name: string;
  description: string;
}

interface PublishModalProps {
  onClose: () => void;
}

const PublishModal: React.FC<PublishModalProps> = ({ onClose }) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<PublishStep>('select');
  const [entityType, setEntityType] = useState<ListingType>('agent');
  const [selectedEntityId, setSelectedEntityId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [isFree, setIsFree] = useState(true);
  const [price, setPrice] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [packagePreview, setPackagePreview] = useState<Record<string, unknown> | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    enabled: entityType === 'agent',
  });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, {
    enabled: entityType === 'agency',
  });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(undefined, {
    enabled: entityType === 'skill',
  });

  const utils = trpc.useUtils();
  const createListingMutation = trpc.marketplaceClientRouter.createListing.useMutation();
  const publishListingMutation = trpc.marketplaceClientRouter.publishListing.useMutation();

  const entities: EntityOption[] = useMemo(() => {
    switch (entityType) {
      case 'agent':
        return (agentsQuery.data ?? []).map(
          (a: { id: string; name: string; description: string }) => ({
            id: a.id,
            name: a.name,
            description: a.description,
          }),
        );
      case 'agency':
        return (agenciesQuery.data ?? []).map(
          (a: { id: string; name: string; description: string }) => ({
            id: a.id,
            name: a.name,
            description: a.description,
          }),
        );
      case 'skill':
        return (skillsQuery.data ?? []).map(
          (s: { id: string; name: string; description: string }) => ({
            id: s.id,
            name: s.name,
            description: s.description,
          }),
        );
      default:
        return [];
    }
  }, [entityType, agentsQuery.data, agenciesQuery.data, skillsQuery.data]);

  const selectedEntity = entities.find((e) => e.id === selectedEntityId);

  const tags = useMemo(
    () =>
      tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsInput],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    setSelectedEntityId('');
    setTitle('');
    setDescription('');
  }, [entityType]);

  const handleEntitySelect = useCallback(
    (entityId: string) => {
      setSelectedEntityId(entityId);
      const entity = entities.find((e) => e.id === entityId);
      if (entity) {
        setTitle(entity.name);
        setDescription(entity.description);
      } else {
        setTitle('');
        setDescription('');
      }
    },
    [entities],
  );

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === backdropRef.current) onClose();
    },
    [onClose],
  );

  const canProceedToDetails = selectedEntityId !== '';
  const canProceedToPreview =
    title.trim().length > 0 &&
    description.trim().length > 0 &&
    (isFree || price >= 0.5);

  const handleGoToPreview = useCallback(async () => {
    setLoadingPreview(true);
    setError(null);
    try {
      let pkg: Record<string, unknown>;
      switch (entityType) {
        case 'agent':
          pkg = (await utils.packageRouter.exportAgent.fetch(
            selectedEntityId,
          )) as unknown as Record<string, unknown>;
          break;
        case 'agency':
          pkg = (await utils.packageRouter.exportAgency.fetch(
            selectedEntityId,
          )) as unknown as Record<string, unknown>;
          break;
        case 'skill':
          pkg = (await utils.packageRouter.exportSkill.fetch(
            selectedEntityId,
          )) as unknown as Record<string, unknown>;
          break;
        default:
          pkg = {};
      }
      setPackagePreview(pkg);
      setStep('preview');
    } catch (_err) {
      setError('Failed to export package. Ensure the entity is valid.');
    } finally {
      setLoadingPreview(false);
    }
  }, [entityType, selectedEntityId, utils]);

  const handlePublish = useCallback(async () => {
    if (!packagePreview) return;
    setPublishing(true);
    setError(null);
    try {
      const listing = await createListingMutation.mutateAsync({
        type: entityType,
        title: title.trim(),
        description: description.trim(),
        tags,
        price: isFree ? 0 : Math.round(price * 100),
        currency: 'usd',
        packageJson: packagePreview,
      });
      await publishListingMutation.mutateAsync(listing.id);
      setPublished(true);
    } catch (_err) {
      setError('Failed to publish listing. Check that the marketplace service is running.');
    } finally {
      setPublishing(false);
    }
  }, [
    packagePreview,
    entityType,
    title,
    description,
    tags,
    isFree,
    price,
    createListingMutation,
    publishListingMutation,
  ]);

  const stepIndicator = (
    <div className="mp-publish__steps">
      {(['select', 'details', 'preview'] as PublishStep[]).map((s, i) => (
        <div
          key={s}
          className={`mp-publish__step-dot ${step === s ? 'mp-publish__step-dot--active' : ''} ${
            ['select', 'details', 'preview'].indexOf(step) > i ? 'mp-publish__step-dot--done' : ''
          }`}
        />
      ))}
    </div>
  );

  const renderStepContent = () => {
    if (published) {
      return (
        <div className="mp-publish__success">
          <Icon name="check" size={40} className="mp-publish__success-icon" />
          <Typography variant="title">Published successfully</Typography>
          <Typography variant="body" color="surface-variant">
            Your {entityType} is now live on the marketplace.
          </Typography>
        </div>
      );
    }

    switch (step) {
      case 'select':
        return (
          <div className="mp-publish__form">
            <div className="mp-publish__field">
              <label className="mp-publish__label" htmlFor="pub-type">
                Type
              </label>
              <select
                id="pub-type"
                className="mp-publish__select"
                value={entityType}
                onChange={(e) => setEntityType(e.target.value as ListingType)}
              >
                <option value="agent">Agent</option>
                <option value="agency">Agency</option>
                <option value="skill">Skill</option>
              </select>
            </div>
            <div className="mp-publish__field">
              <label className="mp-publish__label" htmlFor="pub-entity">
                {entityType === 'agent' ? 'Agent' : entityType === 'agency' ? 'Agency' : 'Skill'}
              </label>
              {entities.length === 0 ? (
                <p className="mp-publish__hint">No {entityType}s found. Create one first.</p>
              ) : (
                <select
                  id="pub-entity"
                  className="mp-publish__select"
                  value={selectedEntityId}
                  onChange={(e) => handleEntitySelect(e.target.value)}
                >
                  <option value="">Select...</option>
                  {entities.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        );

      case 'details':
        return (
          <div className="mp-publish__form">
            <div className="mp-publish__field">
              <label className="mp-publish__label" htmlFor="pub-title">
                Title
              </label>
              <input
                id="pub-title"
                className="mp-publish__input"
                type="text"
                placeholder="A descriptive name for your listing"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="mp-publish__field">
              <label className="mp-publish__label" htmlFor="pub-desc">
                Description
              </label>
              <textarea
                id="pub-desc"
                className="mp-publish__textarea"
                placeholder="What does it do? How should others use it?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
              />
            </div>
            <div className="mp-publish__field">
              <label className="mp-publish__label" htmlFor="pub-tags">
                Tags
              </label>
              <input
                id="pub-tags"
                className="mp-publish__input"
                type="text"
                placeholder="Comma-separated (e.g. coding, automation, gpt)"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
              />
              {tags.length > 0 && (
                <div className="mp-card__tags" style={{ marginTop: '6px' }}>
                  {tags.map((tag) => (
                    <span key={tag} className="mp-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="mp-publish__field">
              <label className="mp-publish__label">Pricing</label>
              <div className="mp-publish__pricing-toggle">
                <button
                  type="button"
                  className={`mp-pricing-option ${isFree ? 'mp-pricing-option--active' : ''}`}
                  onClick={() => {
                    setIsFree(true);
                    setPrice(0);
                  }}
                >
                  Free
                </button>
                <button
                  type="button"
                  className={`mp-pricing-option ${!isFree ? 'mp-pricing-option--active' : ''}`}
                  onClick={() => setIsFree(false)}
                >
                  Paid
                </button>
              </div>
              {!isFree && (
                <div className="mp-publish__price-input-row">
                  <span className="mp-publish__currency-label">$</span>
                  <input
                    id="pub-price"
                    className="mp-publish__input mp-publish__price-input"
                    type="number"
                    min={0.5}
                    step={0.01}
                    placeholder="0.00"
                    value={price || ''}
                    onChange={(e) => setPrice(Math.max(0, Number(e.target.value)))}
                  />
                  <span className="mp-publish__currency-badge">USD</span>
                </div>
              )}
            </div>
          </div>
        );

      case 'preview':
        return (
          <div className="mp-publish__preview">
            <div className="mp-publish__preview-card">
              <div className="mp-card__header">
                <span className={`mp-type-badge mp-type-badge--${entityType}`}>
                  <Icon name={TYPE_ICON_MAP[entityType]} size={12} />
                  {TYPE_LABEL_MAP[entityType]}
                </span>
                {isFree ? (
                  <span className="mp-card__price mp-card__price--free">Free</span>
                ) : (
                  <span className="mp-card__price">
                    ${(Math.round(price * 100) / 100).toFixed(2)}
                  </span>
                )}
              </div>
              <h3 className="mp-card__title">{title}</h3>
              <p className="mp-card__desc">
                {description.length > 120 ? `${description.slice(0, 120)}...` : description}
              </p>
              {tags.length > 0 && (
                <div className="mp-card__tags">
                  {tags.slice(0, 5).map((tag) => (
                    <span key={tag} className="mp-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="mp-publish__package-info">
              <Icon name="package" size={14} />
              <span>
                Package: {selectedEntity?.name ?? 'Unknown'} ({entityType})
              </span>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="mp-modal-backdrop" ref={backdropRef} onClick={handleBackdropClick}>
      <div className="mp-modal">
        <div className="mp-modal__header">
          <div className="mp-modal__header-left">
            <h2 className="mp-modal__title">
              {published
                ? 'Done'
                : step === 'select'
                  ? 'Share to Marketplace'
                  : step === 'details'
                    ? 'Listing Details'
                    : 'Review & Publish'}
            </h2>
            {!published && stepIndicator}
          </div>
          <button className="mp-modal__close" onClick={onClose} type="button">
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="mp-modal__body">{renderStepContent()}</div>

        {error && (
          <div className="mp-publish__error">
            <Typography variant="body" color="error">
              {error}
            </Typography>
          </div>
        )}

        <div className="mp-modal__footer">
          {published ? (
            <button className="mp-btn mp-btn--primary" onClick={onClose} type="button">
              Close
            </button>
          ) : (
            <>
              {step !== 'select' && (
                <button
                  className="mp-btn mp-btn--ghost"
                  onClick={() => setStep(step === 'preview' ? 'details' : 'select')}
                  type="button"
                  disabled={publishing}
                >
                  Back
                </button>
              )}
              {step === 'select' && (
                <button
                  className="mp-btn mp-btn--primary"
                  onClick={() => setStep('details')}
                  disabled={!canProceedToDetails}
                  type="button"
                >
                  Next
                </button>
              )}
              {step === 'details' && (
                <button
                  className="mp-btn mp-btn--primary"
                  onClick={handleGoToPreview}
                  disabled={!canProceedToPreview || loadingPreview}
                  type="button"
                >
                  {loadingPreview ? (
                    <>
                      <Icon name="loader" size={15} />
                      Exporting...
                    </>
                  ) : (
                    'Preview'
                  )}
                </button>
              )}
              {step === 'preview' && (
                <button
                  className="mp-btn mp-btn--primary"
                  onClick={handlePublish}
                  disabled={publishing}
                  type="button"
                >
                  {publishing ? (
                    <>
                      <Icon name="loader" size={15} />
                      Publishing...
                    </>
                  ) : (
                    <>
                      <Icon name="upload" size={15} />
                      Publish
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/*  Main Dashboard                                                     */
/* ------------------------------------------------------------------ */

export const MarketplaceDashboard: React.FC = () => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [sort, setSort] = useState<SortKey>('popular');
  const [selectedListing, setSelectedListing] = useState<ListingOutput | null>(null);
  const [installing, setInstalling] = useState(false);
  const [showPublish, setShowPublish] = useState(false);

  const browseQuery = trpc.marketplaceClientRouter.browseListings.useQuery(
    {
      page: 1,
      limit: 50,
      ...(filter !== 'all' ? { type: filter } : {}),
    },
    { retry: 1 },
  );

  const utils = trpc.useUtils();
  const importMutation = trpc.packageRouter.importPackage.useMutation();

  /* Client-side search + sort */
  const listings = useMemo(() => {
    const items = browseQuery.data?.listings ?? [];

    const filtered = search
      ? items.filter(
          (l: ListingOutput) =>
            l.title.toLowerCase().includes(search.toLowerCase()) ||
            l.description.toLowerCase().includes(search.toLowerCase()) ||
            l.tags.some((t: string) => t.toLowerCase().includes(search.toLowerCase())),
        )
      : items;

    return [...filtered].sort((a, b) => {
      switch (sort) {
        case 'popular':
          return b.downloadCount - a.downloadCount;
        case 'recent':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case 'name':
          return a.title.localeCompare(b.title);
        default:
          return 0;
      }
    });
  }, [browseQuery.data, search, sort]);

  const handleInstall = useCallback(
    async (listing: ListingOutput) => {
      try {
        setInstalling(true);
        const packageData = await utils.marketplaceClientRouter.downloadPackage.fetch(listing.id);
        await importMutation.mutateAsync(packageData as any);
        setSelectedListing(null);
      } catch (_err) {
        // Error is surfaced by tRPC error handling
      } finally {
        setInstalling(false);
      }
    },
    [utils, importMutation],
  );

  const isLoading = browseQuery.isLoading;
  const isError = browseQuery.isError;
  const isEmpty = !isLoading && !isError && listings.length === 0;

  return (
    <div className="mp-dashboard">
      {/* Toolbar */}
      <div className="mp-toolbar">
        <div className="mp-toolbar__left">
          <h1 className="mp-toolbar__title">Marketplace</h1>
          <span className="mp-toolbar__count">{browseQuery.data?.total ?? 0} listings</span>
        </div>
        <button
          className="mp-btn mp-btn--primary"
          onClick={() => setShowPublish(true)}
          type="button"
        >
          <Icon name="upload" size={15} />
          Share to Marketplace
        </button>
      </div>

      {/* Search + Filters */}
      <div className="mp-controls">
        <div className="mp-search">
          <Icon name="search" size={16} className="mp-search__icon" />
          <input
            className="mp-search__input"
            type="text"
            placeholder="Search listings..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="mp-search__clear" onClick={() => setSearch('')} type="button">
              <Icon name="x" size={14} />
            </button>
          )}
        </div>

        <div className="mp-controls__row">
          <div className="mp-filters">
            <FilterChip label="All" active={filter === 'all'} onClick={() => setFilter('all')} />
            <FilterChip
              label="Agents"
              active={filter === 'agent'}
              onClick={() => setFilter('agent')}
            />
            <FilterChip
              label="Agencies"
              active={filter === 'agency'}
              onClick={() => setFilter('agency')}
            />
            <FilterChip
              label="Skills"
              active={filter === 'skill'}
              onClick={() => setFilter('skill')}
            />
          </div>

          <div className="mp-sort">
            <label className="mp-sort__label" htmlFor="mp-sort-select">
              Sort
            </label>
            <select
              id="mp-sort-select"
              className="mp-sort__select"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              <option value="popular">Popular</option>
              <option value="recent">Recent</option>
              <option value="name">Name</option>
            </select>
          </div>
        </div>
      </div>

      {/* Grid */}
      <div className="mp-grid-wrapper">
        {isLoading && (
          <div className="mp-grid">
            {['s0', 's1', 's2', 's3', 's4', 's5'].map((key) => (
              <SkeletonCard key={key} />
            ))}
          </div>
        )}

        {isError && (
          <div className="mp-empty">
            <Icon name="help-circle" size={40} className="mp-empty__icon" />
            <Typography variant="title">Unable to load marketplace</Typography>
            <Typography variant="body" color="surface-variant">
              Check that the marketplace service is running and try again.
            </Typography>
            <button
              className="mp-btn mp-btn--ghost"
              onClick={() => browseQuery.refetch()}
              type="button"
            >
              <Icon name="refresh-cw" size={15} />
              Retry
            </button>
          </div>
        )}

        {isEmpty && (
          <div className="mp-empty">
            <Icon name="search" size={40} className="mp-empty__icon" />
            <Typography variant="title">No listings found</Typography>
            <Typography variant="body" color="surface-variant">
              {search
                ? `No results for "${search}". Try a different search term.`
                : 'The marketplace is empty. Be the first to share something.'}
            </Typography>
          </div>
        )}

        {!isLoading && !isError && listings.length > 0 && (
          <div className="mp-grid">
            {listings.map((listing, i) => (
              <ListingCard
                key={listing.id}
                listing={listing}
                index={i}
                onClick={() => setSelectedListing(listing)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {selectedListing && (
        <DetailModal
          listing={selectedListing}
          onClose={() => setSelectedListing(null)}
          onInstall={handleInstall}
          installing={installing}
        />
      )}

      {/* Publish Modal */}
      {showPublish && (
        <PublishModal
          onClose={() => {
            setShowPublish(false);
            browseQuery.refetch();
          }}
        />
      )}
    </div>
  );
};
