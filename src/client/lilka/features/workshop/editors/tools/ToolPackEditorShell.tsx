import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { MonacoCodeEditor } from '@/client/lilka/features/code/components/molecules/MonacoCodeEditor';
import { ResourceModelsSelectorPanel } from '@/client/lilka/features/workshop/components/ResourceModelsSelectorPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsModelsConfig } from '@/shared/dotagents-sdk';
import { type DotAgentsScope, encodeDotAgentsToolId, parseDotAgentsPackId } from './dotagentsToolId';
import styles from './ToolPackEditorShell.module.css';

export function ToolPackEditorShell({
  packRef,
  projectId,
  toast,
  onSelectResource,
}: {
  packRef: string;
  projectId: string;
  onSelectResource?: (id: string) => void;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const parsedDotPack = parseDotAgentsPackId(packRef);
  if (parsedDotPack) {
    return (
      <DotAgentsToolPackEditor scope={parsedDotPack.scope} slug={parsedDotPack.slug} projectId={projectId} onSelectResource={onSelectResource} toast={toast} />
    );
  }
  return (
    <section className={styles.panel}>
      <InlineStatus>{uiText('workshop.toolPack.notFoundInDotAgents')}</InlineStatus>
    </section>
  );
}

function DotAgentsToolPackEditor({
  scope,
  slug,
  projectId,
  onSelectResource,
  toast,
}: {
  scope: DotAgentsScope;
  slug: string;
  projectId: string;
  onSelectResource?: (id: string) => void;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const utils = trpc.useUtils();
  const scopedQuery = trpc.toolRouter.listScopedTools.useQuery({ projectId });
  const pack = scopedQuery.data?.packs.find((item) => item.scope === scope && item.slug === slug);
  const memberTools = useMemo(
    () => (scopedQuery.data?.tools ?? []).filter((tool) => tool.scope === scope && tool.packSlug === slug),
    [scopedQuery.data?.tools, scope, slug],
  );

  const defaultDef = useMemo(
    () =>
      (pack?.definition as Record<string, unknown> | undefined) ?? {
        name: slug,
        description: '',
        enabled: true,
        tags: [],
      },
    [pack?.definition, slug],
  );

  const [source, setSource] = useState<string>(
    () =>
      pack?.source ??
      `import { defineToolPack } from '@dotagents/sdk';\n\nexport default defineToolPack({\n  name: ${JSON.stringify(slug)},\n  description: '',\n  tools: [],\n});\n`,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);

  const packKey = `${scope}:${slug}:${pack?.source ?? ''}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `packKey` is the identity fingerprint; keying on object identity would discard in-progress edits
  useEffect(() => {
    setSource(
      pack?.source ??
        `import { defineToolPack } from '@dotagents/sdk';\n\nexport default defineToolPack({\n  name: ${JSON.stringify(slug)},\n  description: '',\n  tools: [],\n});\n`,
    );
    setConfirmDelete(false);
  }, [packKey, pack?.source, slug]);

  const invalidateAll = () => {
    void utils.toolRouter.listScopedTools.invalidate();
    void utils.toolRouter.listGlobalToolCatalog.invalidate();
    void utils.toolRouter.listProjectTools.invalidate();
    void utils.toolRouter.listOfficialPacks.invalidate();
    void utils.toolRouter.queryTools.invalidate();
    void utils.toolRouter.queryCapabilityCatalog.invalidate();
    void utils.toolGroupRouter.queryToolGroups.invalidate();
    void utils.customToolRouter.list.invalidate();
  };

  const savePack = trpc.toolRouter.saveToolPackSource.useMutation({
    onSuccess: () => {
      invalidateAll();
      toast.showSuccess(`Pack "${slug}" salvo em .agents/tools/${slug}/index.ts.`);
    },
    onError: (error) => toast.showError(error.message),
  });

  const updatePackModels = trpc.toolRouter.updateDotAgentsToolModels.useMutation({
    onSuccess: () => {
      invalidateAll();
      toast.showSuccess(uiText('tools.models.savedPack', { value0: slug }));
    },
    onError: (error) => toast.showError(error.message),
  });

  const linkPack = trpc.toolRouter.linkGlobalPack.useMutation({
    onSuccess: () => {
      invalidateAll();
      toast.showSuccess(`Pack "${slug}" clonado integralmente para ./.agents/tools/${slug}/.`);
    },
    onError: (error) => toast.showError(error.message),
  });

  const deletePack = trpc.toolRouter.deleteToolPack.useMutation({
    onSuccess: () => {
      invalidateAll();
      toast.showSuccess(`Pack "${slug}" removido.`);
      setConfirmDelete(false);
      onSelectResource?.('');
    },
    onError: (error) => toast.showError(error.message),
  });

  if (scopedQuery.isLoading) {
    return (
      <section className={styles.panel}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.pack.4e8ac9')}</InlineStatus>
      </section>
    );
  }

  if (!pack && memberTools.length === 0) {
    return (
      <section className={styles.panel}>
        <InlineStatus>{uiText('workshop.toolPack.notFoundInDotAgents')}</InlineStatus>
      </section>
    );
  }

  const isDirty = source.trim() !== (pack?.source ?? '').trim();

  const handleSave = () => {
    savePack.mutate({
      scope,
      projectId: scope === 'project' ? projectId : null,
      slug,
      source,
    });
  };

  const busy = savePack.isPending || linkPack.isPending || deletePack.isPending;

  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerText}>
          <Inline align="center" gap={8} wrap>
            <Text as="h2" size={16} weight={600} className={styles.heading}>
              {String(defaultDef.name ?? slug)}
            </Text>
            <Chip tone={scope === 'project' ? 'ok' : 'accent'}>{scope === 'project' ? 'Projeto (./.agents)' : 'Referência (~/.agents)'}</Chip>
            <Chip className="lk-mono">{uiText('workshop.toolPack.toolCount', { count: memberTools.length })}</Chip>
          </Inline>
          <span className={`lk-mono ${styles.muted}`}>{pack?.absolutePath ?? `.agents/tools/${slug}/index.ts`}</span>
        </div>
        <Inline gap={8} align="center" wrap>
          {scope === 'user' && projectId ? (
            <Button variant="ghost" size="sm" onClick={() => linkPack.mutate({ projectId, packSlug: slug })} disabled={busy}>
              {linkPack.isPending ? 'Clonando...' : 'Clonar pack para ./.agents'}
            </Button>
          ) : null}
          <Button variant="primary" size="sm" onClick={handleSave} disabled={busy || !isDirty}>
            {savePack.isPending ? 'Salvando...' : 'Salvar index.ts'}
          </Button>
          {confirmDelete ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                {uiText('common.cancel')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => deletePack.mutate({ scope, projectId: scope === 'project' ? projectId : null, slug })}
                disabled={busy}
                className={styles.dangerText}
              >
                {deletePack.isPending ? 'Removendo...' : 'Remover pack e tools'}
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              aria-label={uiText('common.remove')}
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
              className={styles.dangerText}
            >
              <Icon name="Trash" size="sm" />
            </Button>
          )}
        </Inline>
      </header>

      <section className={styles.section}>
        <ResourceModelsSelectorPanel
          resourceKind="tool"
          isItemLevel={false}
          packSlug={slug}
          currentModels={(defaultDef.models as DotAgentsModelsConfig | undefined) ?? null}
          isSaving={updatePackModels.isPending}
          onSave={(models) => {
            updatePackModels.mutate({
              scope,
              projectId: scope === 'project' ? projectId : null,
              packSlug: slug,
              models,
            });
          }}
        />

        <div className={styles.fieldLabel}>
          <MonacoCodeEditor
            ariaLabel={`${slug}/index.ts`}
            filePath={`.agents/tools/${slug}/index.ts`}
            language="typescript"
            height={320}
            value={source}
            onChange={setSource}
          />
        </div>

        <div className={styles.toolsSection}>
          <Text as="h3" size={13} weight={600} className={styles.toolsHeading}>
            {uiText('workshop.toolPack.toolsInPack', { count: memberTools.length })}
          </Text>
          <Grid gap={8}>
            {memberTools.map((tool) => {
              const def = tool.definition as Record<string, unknown>;
              const toolLabel = String(def.name ?? tool.slug);
              return (
                <article key={`${tool.scope}:${tool.slug}`} className={styles.card}>
                  <div className={styles.cardMain}>
                    <Inline align="center" gap={6} wrap>
                      <strong className={`lk-mono ${styles.cardTitle}`}>{toolLabel}</strong>
                      <Chip className="lk-mono">{String(def.runtime ?? 'sandbox')}</Chip>
                      {tool.linkKind === 'reexport' ? <Chip tone="ok">{uiText('tools.dotagents.reexportBadge')}</Chip> : null}
                    </Inline>
                    <div className={styles.muted}>{String(def.description ?? '')}</div>
                  </div>
                  <div className={styles.cardActions}>
                    {onSelectResource ? (
                      <Button size="sm" variant="ghost" onClick={() => onSelectResource(encodeDotAgentsToolId(tool.scope, tool.packSlug, tool.slug))}>
                        {uiText('common.edit')}
                      </Button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </Grid>
        </div>
      </section>
    </section>
  );
}
