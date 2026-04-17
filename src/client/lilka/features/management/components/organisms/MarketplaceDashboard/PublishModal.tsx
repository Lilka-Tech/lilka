import type React from 'react';
import { useMemo, useState } from 'react';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/client/lilka/components/ui/dialog';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';
import { trpc, trpcClient } from '@/client/lilka/service';

type EntityKind = 'agency' | 'agent' | 'skill';

interface EntityOption {
  id: string;
  name: string;
  description?: string | null;
}

type Step = 'pick-type' | 'pick-entity' | 'details' | 'publishing' | 'done' | 'error';

interface PublishModalProps {
  open: boolean;
  onClose: () => void;
}

const TYPE_OPTIONS: { value: EntityKind; label: string; hint: string; icon: 'network' | 'user' | 'package' }[] = [
  { value: 'agency', label: 'Agency', hint: 'A multi-step workflow of agents.', icon: 'network' },
  { value: 'agent', label: 'Agent', hint: 'A single-agent definition with tools and skills.', icon: 'user' },
  { value: 'skill', label: 'Skill', hint: 'A reusable capability with files.', icon: 'package' },
];

const stripTagInput = (raw: string): string[] =>
  raw
    .split(/[,\n]/)
    .map((t) => t.trim().replace(/^#/, '').toLowerCase())
    .filter(Boolean)
    .slice(0, 10);

/**
 * Multi-step publish flow:
 *   1. Pick entity type (agency / agent / skill)
 *   2. Pick the concrete entity from the user's workspace
 *   3. Fill title/description/tags and preview
 *   4. Export the local entity to a `LilkaPackage` and POST it to the
 *      marketplace via `marketplaceRouter.publishListing`.
 *
 * The export use-cases (`packageRouter.exportAgency|Agent|Skill`) are called
 * imperatively at publish-time — they produce the `packageJson` payload
 * expected by the publish input schema.
 */
export const PublishModal: React.FC<PublishModalProps> = ({ open, onClose }) => {
  const [step, setStep] = useState<Step>('pick-type');
  const [entityType, setEntityType] = useState<EntityKind | null>(null);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, {
    enabled: open && entityType === 'agency',
  });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    enabled: open && entityType === 'agent',
  });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(undefined, {
    enabled: open && entityType === 'skill',
  });

  const utils = trpc.useUtils();
  const publishMutation = trpc.marketplaceRouter.publishListing.useMutation();

  const entityOptions: EntityOption[] = useMemo(() => {
    if (entityType === 'agency') {
      return (agenciesQuery.data ?? []).map((a) => ({ id: a.id, name: a.name, description: a.description }));
    }
    if (entityType === 'agent') {
      return (agentsQuery.data ?? []).map((a) => ({ id: a.id, name: a.name, description: a.description }));
    }
    if (entityType === 'skill') {
      return (skillsQuery.data ?? []).map((s) => ({ id: s.id, name: s.name, description: s.description }));
    }
    return [];
  }, [entityType, agenciesQuery.data, agentsQuery.data, skillsQuery.data]);

  const tags = stripTagInput(tagsInput);

  const reset = () => {
    setStep('pick-type');
    setEntityType(null);
    setSelectedEntityId(null);
    setTitle('');
    setDescription('');
    setTagsInput('');
    setErrorMessage(null);
  };

  const handleClose = () => {
    if (step === 'publishing') return;
    reset();
    onClose();
  };

  const selectType = (value: EntityKind) => {
    setEntityType(value);
    setSelectedEntityId(null);
    setStep('pick-entity');
  };

  const selectEntity = (option: EntityOption) => {
    setSelectedEntityId(option.id);
    if (!title) setTitle(option.name);
    if (!description && option.description) setDescription(option.description);
    setStep('details');
  };

  const canPublish = Boolean(entityType && selectedEntityId && title.trim().length > 0 && description.trim().length > 0);

  const handlePublish = async () => {
    if (!entityType || !selectedEntityId) return;
    setStep('publishing');
    setErrorMessage(null);
    try {
      let packageJson: Record<string, unknown>;
      if (entityType === 'agency') {
        packageJson = (await trpcClient.packageRouter.exportAgency.query(selectedEntityId)) as unknown as Record<string, unknown>;
      } else if (entityType === 'agent') {
        packageJson = (await trpcClient.packageRouter.exportAgent.query(selectedEntityId)) as unknown as Record<string, unknown>;
      } else {
        packageJson = (await trpcClient.packageRouter.exportSkill.query(selectedEntityId)) as unknown as Record<string, unknown>;
      }

      await publishMutation.mutateAsync({
        type: entityType,
        title: title.trim(),
        description: description.trim(),
        tags,
        price: 0,
        currency: 'usd',
        packageJson,
      });

      utils.marketplaceRouter.listListings.invalidate();
      setStep('done');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setStep('error');
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleClose();
      }}
    >
      <DialogContent className="max-w-[620px] border-[var(--border-hex)] bg-surface p-[var(--spacing-6)] shadow-md">
        <DialogHeader>
          <DialogTitle className="font-display text-[length:var(--text-2xl)] leading-[var(--leading-tight)] tracking-[-0.015em] text-fg">
            Publicar no Marketplace
          </DialogTitle>
          <p className="font-editorial italic text-[length:var(--text-sm)] leading-[var(--leading-snug)] text-fg-muted">
            Exporte uma agência, agente ou skill local e publique para que outros instalem.
          </p>
        </DialogHeader>

        {step === 'pick-type' && (
          <div data-testid="publish-step-pick-type" className="flex flex-col gap-[var(--spacing-3)]">
            {TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => selectType(opt.value)}
                className={cn(
                  'flex items-start gap-[var(--spacing-3)] rounded-[var(--radius-md)] border border-[var(--border-hex)] bg-surface p-[var(--spacing-4)] text-left',
                  'transition-[background,border-color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                  'hover:-translate-y-[1px] hover:border-[var(--accent-hex)] hover:bg-surface-container-high',
                  'focus-visible:outline-none focus-visible:border-[var(--accent-hex)] focus-visible:ring-2 focus-visible:ring-[var(--accent-hex)]',
                )}
              >
                <Icon name={opt.icon} size={24} className="text-fg-muted" />
                <div className="flex flex-col">
                  <span className="font-display text-[length:var(--text-lg)] text-fg">{opt.label}</span>
                  <span className="font-editorial italic text-[length:var(--text-sm)] text-fg-muted">{opt.hint}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {step === 'pick-entity' && entityType && (
          <div data-testid="publish-step-pick-entity" className="flex flex-col gap-[var(--spacing-3)]">
            <div className="flex items-center gap-[var(--spacing-2)] text-[length:var(--text-sm)] text-fg-muted">
              <button type="button" className="underline" onClick={() => setStep('pick-type')}>
                Back
              </button>
              <span>/</span>
              <span className="font-mono uppercase tracking-wider">{entityType}</span>
            </div>
            {entityOptions.length === 0 ? (
              <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-hex)] bg-surface-container-high p-[var(--spacing-4)] text-center text-[length:var(--text-sm)] text-fg-muted">
                You don't have any {entityType}s yet. Create one first.
              </div>
            ) : (
              <ul className="max-h-[320px] overflow-y-auto flex flex-col gap-[var(--spacing-2)]">
                {entityOptions.map((opt) => (
                  <li key={opt.id}>
                    <button
                      type="button"
                      onClick={() => selectEntity(opt)}
                      className={cn(
                        'flex w-full items-start gap-[var(--spacing-3)] rounded-[var(--radius-md)] border border-[var(--border-hex)] bg-surface p-[var(--spacing-3)] text-left',
                        'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                        'hover:border-[var(--accent-hex)] hover:bg-surface-container-high',
                      )}
                    >
                      <div className="flex flex-col">
                        <span className="font-display text-[length:var(--text-base)] text-fg">{opt.name}</span>
                        {opt.description && (
                          <span className="font-editorial italic text-[length:var(--text-sm)] text-fg-muted line-clamp-2">{opt.description}</span>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {step === 'details' && entityType && selectedEntityId && (
          <div data-testid="publish-step-details" className="flex flex-col gap-[var(--spacing-3)]">
            <div className="flex items-center gap-[var(--spacing-2)] text-[length:var(--text-sm)] text-fg-muted">
              <button type="button" className="underline" onClick={() => setStep('pick-entity')}>
                Back
              </button>
              <span>/</span>
              <span className="font-mono uppercase tracking-wider">{entityType}</span>
            </div>
            <FormField label="Title" placeholder="Short, memorable listing title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <FormField label="Description" placeholder="What it does, what it's good at" value={description} onChange={(e) => setDescription(e.target.value)} />
            <FormField
              label="Tags"
              placeholder="comma, or, newline, separated"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              helperText={tags.length > 0 ? tags.map((t) => `#${t}`).join(' ') : 'Up to 10 tags.'}
            />
          </div>
        )}

        {step === 'publishing' && (
          <div data-testid="publish-step-publishing" className="flex flex-col items-center gap-[var(--spacing-2)] py-[var(--spacing-6)] text-fg-muted">
            <span className="h-2 w-24 animate-pulse rounded-full bg-[var(--border-hex)]" />
            <span className="font-editorial italic">Publishing&hellip;</span>
          </div>
        )}

        {step === 'done' && (
          <div
            data-testid="publish-step-done"
            className="rounded-[var(--radius-md)] border border-[var(--accent-hex)]/40 bg-accent/10 p-[var(--spacing-4)] text-[length:var(--text-sm)] text-fg"
          >
            Your listing is live. It will appear in the browse list within seconds.
          </div>
        )}

        {step === 'error' && (
          <div
            data-testid="publish-step-error"
            className="rounded-[var(--radius-md)] border border-[var(--error)]/40 bg-[var(--error)]/5 p-[var(--spacing-4)] text-[length:var(--text-sm)] text-[var(--error)]"
          >
            {errorMessage ?? 'Unknown error while publishing.'}
          </div>
        )}

        <DialogFooter>
          {step === 'done' || step === 'error' ? (
            <DialogClose asChild>
              <Button variant="primary" onClick={handleClose}>
                Close
              </Button>
            </DialogClose>
          ) : (
            <>
              <DialogClose asChild>
                <Button variant="outline" onClick={handleClose} disabled={step === 'publishing'}>
                  Cancel
                </Button>
              </DialogClose>
              {step === 'details' && (
                <Button variant="primary" onClick={handlePublish} disabled={!canPublish}>
                  Publish
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
