import { useEffect, useMemo, useState } from 'react';
import YAML from 'yaml';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EditorialBadge } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type DotAgentsScope, encodeDotAgentsToolId, parseDotAgentsPackId } from './dotagentsToolId';
import { Inline, Grid } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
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
  return <LegacyToolPackEditorShell packRef={packRef} projectId={projectId} toast={toast} />;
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

  const [mode, setMode] = useState<'guided' | 'yaml'>('guided');
  const [draftDef, setDraftDef] = useState<Record<string, unknown>>(defaultDef);
  const [rawYaml, setRawYaml] = useState<string>(() => pack?.yaml ?? YAML.stringify(defaultDef));
  const [yamlError, setYamlError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const packKey = `${scope}:${slug}:${pack?.yaml ?? ''}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `packKey` is the identity fingerprint; keying on object identity would discard in-progress edits
  useEffect(() => {
    setDraftDef(structuredClone(defaultDef));
    setRawYaml(pack?.yaml ?? YAML.stringify(defaultDef));
    setYamlError(null);
    setConfirmDelete(false);
  }, [packKey, defaultDef, pack?.yaml]);

  const invalidateAll = () => {
    void utils.toolRouter.listScopedTools.invalidate();
    void utils.toolRouter.listOfficialPacks.invalidate();
    void utils.toolRouter.queryTools.invalidate();
    void utils.toolRouter.queryCapabilityCatalog.invalidate();
    void utils.toolGroupRouter.queryToolGroups.invalidate();
    void utils.customToolRouter.list.invalidate();
  };

  const savePack = trpc.toolRouter.saveToolPack.useMutation({
    onSuccess: () => {
      invalidateAll();
      toast.showSuccess(`Pack "${slug}" salvo em .agents/tools/${slug}/pack.yaml.`);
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

  const toggleMemberTool = trpc.toolRouter.saveDeclarativeTool.useMutation({
    onSuccess: () => {
      invalidateAll();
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

  const isDirty = mode === 'yaml' ? rawYaml.trim() !== (pack?.yaml ?? '').trim() : JSON.stringify(draftDef) !== JSON.stringify(defaultDef);
  const updateField = (patch: Record<string, unknown>) => {
    setDraftDef((current) => {
      const next = { ...current, ...patch };
      setRawYaml(YAML.stringify(next));
      return next;
    });
  };

  const handleSave = () => {
    let toSave = draftDef;
    if (mode === 'yaml') {
      try {
        const parsed = YAML.parse(rawYaml);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setYamlError('O YAML do pack precisa representar um objeto válido.');
          return;
        }
        toSave = parsed as Record<string, unknown>;
        setYamlError(null);
      } catch (error) {
        setYamlError(error instanceof Error ? error.message : 'YAML inválido.');
        return;
      }
    }
    savePack.mutate({
      scope,
      projectId: scope === 'project' ? projectId : null,
      slug,
      definition: toSave,
    });
  };

  const tags = Array.isArray(draftDef.tags) ? draftDef.tags.map(String) : [];
  const enabled = draftDef.enabled !== false;
  const busy = savePack.isPending || deletePack.isPending;

  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerText}>
          <Inline align="center" gap={8} wrap>
            <Text as="h2" size={16} weight={600} className={styles.heading}>{String(draftDef.name ?? slug)}</Text>
            <EditorialBadge tone={scope === 'project' ? 'ok' : 'accent'}>{scope === 'project' ? 'Projeto (.agents)' : 'Global (~/.agents)'}</EditorialBadge>
            <EditorialBadge mono>{uiText('workshop.toolPack.toolCount', { count: memberTools.length })}</EditorialBadge>
          </Inline>
          <span className={`lk-mono ${styles.muted}`}>
            {pack?.absolutePath ?? `.agents/tools/${slug}/pack.yaml`}
          </span>
        </div>
        <Inline gap={8} align="center" wrap>
          <Button variant="primary" size="sm" onClick={handleSave} disabled={busy || !isDirty}>
            {savePack.isPending ? 'Salvando...' : 'Salvar pack.yaml'}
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

      <div className={styles.modeRow}>
        <Button size="sm" variant={mode === 'guided' ? 'primary' : 'ghost'} onClick={() => setMode('guided')}>
          {uiText('common.metadata')}
        </Button>
        <Button size="sm" variant={mode === 'yaml' ? 'primary' : 'ghost'} onClick={() => setMode('yaml')}>
          {uiText('paths.packYaml')}
        </Button>
      </div>

      {yamlError ? (
        <InlineStatus tone="error" className={styles.yamlError}>
          {yamlError}
        </InlineStatus>
      ) : null}

      <section className={styles.section}>
        {mode === 'yaml' ? (
          <Text as="label" size={13} className={styles.fieldLabel}>
            {uiText('paths.packYaml')}
            <textarea
              aria-label={uiText('paths.packYaml')}
              spellCheck={false}
              className={`${styles.editor} ${styles.yamlEditor}`}
              value={rawYaml}
              onChange={(event) => {
                setRawYaml(event.target.value);
                setYamlError(null);
              }}
            />
          </Text>
        ) : (
          <Grid gap={12}>
            <div className={styles.metadataGrid}>
              <label className={styles.label}>
                {uiText('common.name')}
                <input style={inputStyle} value={String(draftDef.name ?? '')} onChange={(e) => updateField({ name: e.target.value })} />
              </label>
              <label className={styles.label}>
                {uiText('common.icon')}
                <input style={inputStyle} value={String(draftDef.icon ?? '')} onChange={(e) => updateField({ icon: e.target.value || undefined })} />
              </label>
              <label className={styles.label}>
                {uiText('common.version')}
                <input style={inputStyle} value={String(draftDef.version ?? '1.0.0')} onChange={(e) => updateField({ version: e.target.value || undefined })} />
              </label>
              <label className={styles.label}>
                {uiText('common.tags')}
                <input
                  style={inputStyle}
                  value={tags.join(', ')}
                  onChange={(e) =>
                    updateField({
                      tags: e.target.value
                        .split(',')
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
            </div>
            <Toggle on={enabled} onChange={(next) => updateField({ enabled: next })} label={uiText('workshop.toolPack.enabled')} ariaLabel="Habilitar pack" />
            <label className={styles.label}>
              {uiText('common.description')}
              <textarea
                className={`${styles.editor} ${styles.descriptionEditor}`}
                value={String(draftDef.description ?? '')}
                onChange={(e) => updateField({ description: e.target.value })}
              />
            </label>
          </Grid>
        )}

        <div className={styles.toolsSection}>
          <Text as="h3" size={13} weight={600} className={styles.toolsHeading}>{uiText('workshop.toolPack.toolsInPack', { count: memberTools.length })}</Text>
          <Grid gap={8}>
            {memberTools.map((tool) => {
              const def = tool.definition as Record<string, unknown>;
              const toolEnabled = def.enabled !== false;
              const toolLabel = String(def.display_name ?? def.name ?? tool.slug);
              return (
                <article key={`${tool.scope}:${tool.slug}`} className={styles.card}>
                  <div className={styles.cardMain}>
                    <Inline align="center" gap={6} wrap>
                      <strong className={`lk-mono ${styles.cardTitle}`}>
                        {toolLabel}
                      </strong>
                      <EditorialBadge mono>{String(def.kind ?? 'builtin')}</EditorialBadge>
                      {!toolEnabled ? <EditorialBadge tone="warn">{uiText('common.off')}</EditorialBadge> : null}
                    </Inline>
                    <div className={styles.muted}>{String(def.description ?? '')}</div>
                  </div>
                  <div className={styles.cardActions}>
                    {onSelectResource ? (
                      <Button size="sm" variant="ghost" onClick={() => onSelectResource(encodeDotAgentsToolId(tool.scope, tool.packSlug, tool.slug))}>
                        {uiText('common.edit')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={toggleMemberTool.isPending}
                      onClick={() =>
                        toggleMemberTool.mutate({
                          scope: tool.scope,
                          projectId: tool.scope === 'project' ? projectId : null,
                          slug: tool.slug,
                          packSlug: tool.packSlug,
                          definition: { ...def, enabled: !toolEnabled },
                          sourceFiles: tool.sourceFiles,
                        })
                      }
                    >
                      {toolEnabled ? uiText('components.disable.f7a735') : uiText('console.enable.dbb3d0')}
                    </Button>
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

function LegacyToolPackEditorShell({
  packRef,
  projectId,
  toast,
}: {
  packRef: string;
  projectId: string;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
}) {
  const utils = trpc.useUtils();
  const catalog = trpc.customToolRouter.list.useQuery({ projectId });
  const pack = catalog.data?.packs.find((item) => item.ref === packRef);
  const memberRefs = new Set(pack?.artifact?.tools.map((tool) => tool.ref) ?? []);
  const tools = (catalog.data?.tools ?? []).filter((tool) => tool.packRef === packRef || (tool.ref !== null && memberRefs.has(tool.ref)));
  const [definition, setDefinition] = useState('');
  useEffect(() => {
    if (pack?.artifact) setDefinition(JSON.stringify(pack.artifact, null, 2));
  }, [pack]);
  const save = trpc.customToolRouter.savePack.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
      toast.showSuccess(uiText('workshop.new.immutable.pack.revision.saved.dca5af'));
    },
    onError: (error) => toast.showError(error.message),
  });
  const enabled = trpc.customToolRouter.setEnabled.useMutation({
    onSuccess: () => {
      void utils.customToolRouter.list.invalidate({ projectId });
    },
    onError: (error) => toast.showError(error.message),
  });
  if (!pack)
    return (
      <section className={styles.panel}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.pack.4e8ac9')}</InlineStatus>
      </section>
    );
  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.heading}>{pack.name}</h2>
          <span className={styles.muted}>
            {pack.version} · {pack.status} · {pack.digest.slice(0, 12)}
          </span>
        </div>
        <Button
          onClick={() => {
            try {
              save.mutate({ projectId, artifact: JSON.parse(definition) });
            } catch {
              toast.showError(uiText('workshop.the.pack.definition.is.not.valid.json.0332cb'));
            }
          }}
        >
          {uiText('workshop.save.revision.9316f0')}
        </Button>
      </header>
      <section className={styles.section}>
        <p className={styles.muted}>{uiText('workshop.the.pack.and.its.digest.remain.intact.tools.can.60ead4')}</p>
        {tools.map((tool) => (
          <article key={tool.ref ?? tool.id} className={styles.card}>
            <div>
              <strong>{tool.displayName ?? tool.name}</strong>
              <div className={styles.muted}>
                {tool.runtimeName} · {tool.status}
              </div>
            </div>
            <Button
              variant="ghost"
              onClick={() =>
                enabled.mutate({
                  projectId,
                  toolRef: tool.ref ?? '',
                  enabled: tool.status === 'disabled',
                })
              }
            >
              {tool.status === 'disabled' ? uiText('console.enable.dbb3d0') : uiText('components.disable.f7a735')}
            </Button>
          </article>
        ))}
        <Text as="label" size={13} className={styles.fieldLabel}>
          {uiText('components.pack.manifest.941d53')}
          <textarea
            aria-label={uiText('workshop.pack.json.definition.9f9f7d')}
            spellCheck={false}
            className={styles.editor}
            value={definition}
            onChange={(event) => setDefinition(event.target.value)}
          />
        </Text>
      </section>
    </section>
  );
}
