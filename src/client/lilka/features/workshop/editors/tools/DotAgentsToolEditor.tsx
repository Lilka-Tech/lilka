import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { MonacoCodeEditor } from '@/client/lilka/features/code/components/molecules/MonacoCodeEditor';
import { registerMonacoDotAgentsTypings } from '@/client/lilka/features/code/utils/monacoDotAgentsTypes';
import { ResourceModelsSelectorPanel } from '@/client/lilka/features/workshop/components/ResourceModelsSelectorPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsModelsConfig } from '@/shared/dotagents-sdk';
import styles from './DotAgentsToolEditor.module.css';
import { type DotAgentsScope, encodeDotAgentsToolId } from './dotagentsToolId';

export interface ScopedDotAgentsToolItem {
  slug: string;
  packSlug: string;
  scope: DotAgentsScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  linkKind: 'reexport' | 'extended' | 'local';
  linkedFrom: string | null;
  definition: Record<string, unknown>;
  source: string;
  sourceFiles?: Record<string, string>;
}

interface DotAgentsToolEditorProps {
  tool: ScopedDotAgentsToolItem;
  projectId: string | null;
  toast: {
    showSuccess: (message: string) => void;
    showError: (message: string) => void;
  };
  onSelectTool?: (dotToolId: string) => void;
  onDeleted?: () => void;
  embedded?: boolean;
}

type EditorTab = 'source' | 'models' | 'meta' | 'helpers';

export function DotAgentsToolEditor({ tool, projectId, toast, onSelectTool, onDeleted, embedded = false }: DotAgentsToolEditorProps) {
  const utils = trpc.useUtils();
  const [tab, setTab] = useState<EditorTab>('source');
  const [source, setSource] = useState<string>(() => tool.source);
  const [extraFiles, setExtraFiles] = useState<Record<string, string>>(() => ({ ...tool.sourceFiles }));
  const [removedFiles, setRemovedFiles] = useState<string[]>([]);
  const [newFileName, setNewFileName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const sdkTypesQuery = trpc.toolRouter.getDotAgentsSdkTypes.useQuery(undefined, { staleTime: 60_000 });
  useEffect(() => {
    if (sdkTypesQuery.data) {
      registerMonacoDotAgentsTypings({
        files: sdkTypesQuery.data.files,
        globalTools: sdkTypesQuery.data.globalTools,
      });
    }
  }, [sdkTypesQuery.data]);

  const toolKey = `${tool.scope}:${tool.packSlug}:${tool.slug}:${tool.source}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `toolKey` fingerprints edits cleanly
  useEffect(() => {
    setSource(tool.source);
    setExtraFiles({ ...tool.sourceFiles });
    setRemovedFiles([]);
    setNewFileName('');
    setConfirmDelete(false);
  }, [toolKey, tool.source, tool.sourceFiles]);

  const invalidateAll = () => {
    void utils.toolRouter.listScopedTools.invalidate();
    void utils.toolRouter.listGlobalToolCatalog.invalidate();
    void utils.toolRouter.listProjectTools.invalidate();
    void utils.toolRouter.queryTools.invalidate();
    void utils.toolRouter.queryCapabilityCatalog.invalidate();
    void utils.toolRouter.listOfficialPacks.invalidate();
  };

  const saveMutation = trpc.toolRouter.saveToolSource.useMutation({
    onSuccess: (saved) => {
      invalidateAll();
      toast.showSuccess(`Tool salva em ${saved.relativePath || '.agents/tools'}.`);
    },
    onError: (error) => toast.showError(error.message),
  });

  const updateModelsMutation = trpc.toolRouter.updateDotAgentsToolModels.useMutation({
    onSuccess: () => {
      invalidateAll();
      toast.showSuccess(uiText('tools.models.savedTool', { value0: tool.slug }));
    },
    onError: (error) => toast.showError(error.message),
  });

  const linkMutation = trpc.toolRouter.linkGlobalTool.useMutation({
    onSuccess: (saved) => {
      invalidateAll();
      toast.showSuccess(`Tool clonada integralmente para ${saved.relativePath}.`);
      onSelectTool?.(encodeDotAgentsToolId('project', saved.packSlug, saved.slug));
    },
    onError: (error) => toast.showError(error.message),
  });

  const deleteMutation = trpc.toolRouter.deleteScopedTool.useMutation({
    onSuccess: () => {
      invalidateAll();
      toast.showSuccess(`Tool "${tool.slug}" removida de ${tool.scope === 'user' ? '~/.agents/tools' : '.agents/tools'}.`);
      setConfirmDelete(false);
      onDeleted?.();
    },
    onError: (error) => toast.showError(error.message),
  });

  const isDirty = useMemo(() => {
    if (source !== tool.source) return true;
    if (removedFiles.length > 0) return true;
    return JSON.stringify(extraFiles) !== JSON.stringify(tool.sourceFiles ?? {});
  }, [extraFiles, removedFiles.length, source, tool.source, tool.sourceFiles]);

  const handleSave = () => {
    const cleanExtras = Object.fromEntries(Object.entries(extraFiles).filter(([name]) => name !== `${tool.slug}.ts`));
    saveMutation.mutate({
      scope: tool.scope,
      projectId: tool.scope === 'project' ? projectId : null,
      packSlug: tool.packSlug,
      slug: tool.slug,
      source,
      ...(Object.keys(cleanExtras).length > 0 ? { extraFiles: cleanExtras } : {}),
      ...(removedFiles.length > 0 ? { removeSourceFiles: removedFiles } : {}),
    });
  };

  const handleLinkToProject = () => {
    if (!projectId) return;
    linkMutation.mutate({
      projectId,
      globalPackSlug: tool.packSlug,
      globalToolSlug: tool.slug,
    });
  };

  const handleAddHelper = () => {
    const trimmed = newFileName.trim();
    if (!trimmed) return;
    const normalized = trimmed.endsWith('.ts') ? trimmed : `${trimmed}.ts`;
    const helperName = normalized.startsWith('_') || normalized.startsWith(`${tool.slug}-`) ? normalized : `${tool.slug}-${normalized}`;
    setExtraFiles((current) => ({ ...current, [helperName]: `// Helper for ${tool.slug}\nexport {};\n` }));
    setNewFileName('');
  };

  const busy = saveMutation.isPending || linkMutation.isPending || deleteMutation.isPending;
  const def = tool.definition;
  const capabilities = Array.isArray(def.capabilities) ? def.capabilities.map(String) : [];
  const tags = Array.isArray(def.tags) ? def.tags.map(String) : [];
  const helperEntries = Object.entries(extraFiles).filter(([name]) => name !== `${tool.slug}.ts`);

  return (
    <section className={embedded ? styles.embedded : styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerText}>
          <Inline align="center" gap={8} wrap>
            <Text as="h2" size={16} weight={600} className={styles.heading}>
              {String(def.name ?? tool.slug)}
            </Text>
            <Chip tone={tool.scope === 'project' ? 'ok' : 'accent'}>{tool.scope === 'project' ? 'Projeto (./.agents)' : 'Referência (~/.agents)'}</Chip>
            <Chip className="lk-mono">{tool.packSlug}</Chip>
            <Chip className="lk-mono">{String(def.runtime ?? 'sandbox')}</Chip>
            {def.readOnly ? <Chip>{uiText('marketplace.detail.readOnly')}</Chip> : null}
          </Inline>
          <span className={`lk-mono ${styles.muted}`}>{tool.absolutePath}</span>
        </div>
        <Inline gap={8} align="center" wrap>
          {tool.scope === 'user' && projectId ? (
            <Button variant="ghost" size="sm" onClick={handleLinkToProject} disabled={busy}>
              {linkMutation.isPending ? 'Clonando...' : tool.overriddenByProject ? 'Re-clonar da referência' : 'Clonar para ./.agents'}
            </Button>
          ) : null}
          <Button variant="primary" size="sm" onClick={handleSave} disabled={busy || !isDirty}>
            {saveMutation.isPending ? 'Salvando...' : 'Salvar .ts'}
          </Button>
          {confirmDelete ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                {uiText('common.cancel')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  deleteMutation.mutate({
                    scope: tool.scope,
                    projectId: tool.scope === 'project' ? projectId : null,
                    packSlug: tool.packSlug,
                    slug: tool.slug,
                  })
                }
                disabled={busy}
                className={styles.dangerText}
              >
                {deleteMutation.isPending ? 'Removendo...' : 'Confirmar remoção'}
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
        <Button size="sm" variant={tab === 'source' ? 'primary' : 'ghost'} onClick={() => setTab('source')}>
          {uiText('tools.dotagents.typescriptTabPrefix')}
          {tool.slug}
          {'.ts)'}
        </Button>
        <Button size="sm" variant={tab === 'models' ? 'primary' : 'ghost'} onClick={() => setTab('models')}>
          {uiText('tools.models.tabLabel')}
        </Button>
        <Button size="sm" variant={tab === 'meta' ? 'primary' : 'ghost'} onClick={() => setTab('meta')}>
          {uiText('tools.dotagents.contractAndSchemaTab')}
        </Button>
        <Button size="sm" variant={tab === 'helpers' ? 'primary' : 'ghost'} onClick={() => setTab('helpers')}>
          {uiText('tools.dotagents.helpersTabPrefix')}
          {helperEntries.length})
        </Button>
      </div>

      {tab === 'source' ? (
        <section className={styles.section}>
          <InlineStatus>
            {uiText('tools.dotagents.eachToolInPrefix')} <code>{'./.agents/tools/'}</code> {uiText('tools.dotagents.selfContainedTsMiddle')}{' '}
            <code>{"import { defineTool, z } from '@dotagents/sdk'"}</code> {uiText('tools.dotagents.portableSuffix')} <code>{'~/.agents/tools/'}</code>{' '}
            {uiText('tools.dotagents.referenceCatalogSuffix')}
          </InlineStatus>
          <MonacoCodeEditor
            ariaLabel={`${tool.slug}.ts`}
            filePath={tool.relativePath || `.agents/tools/${tool.packSlug}/${tool.slug}.ts`}
            language="typescript"
            height="clamp(540px, calc(100vh - 290px), 980px)"
            value={source}
            onChange={setSource}
            onSave={() => {
              if (isDirty && !saveMutation.isPending) handleSave();
            }}
          />
        </section>
      ) : null}

      {tab === 'models' ? (
        <section className={styles.section}>
          <ResourceModelsSelectorPanel
            resourceKind="tool"
            isItemLevel
            packSlug={tool.packSlug}
            itemSlug={tool.slug}
            currentModels={(def.models as DotAgentsModelsConfig | undefined) ?? null}
            isSaving={updateModelsMutation.isPending}
            onSave={(models) => {
              updateModelsMutation.mutate({
                scope: tool.scope,
                projectId: tool.scope === 'project' ? projectId : null,
                packSlug: tool.packSlug,
                toolSlug: tool.slug,
                models,
              });
            }}
          />
        </section>
      ) : null}

      {tab === 'meta' ? (
        <section className={styles.section}>
          <div className={styles.metadataGrid}>
            <div>
              <Text size={12} weight={600}>
                {uiText('decisionFlow.colChoiceDescription')}
              </Text>
              <Text size={13}>{String(def.description ?? '')}</Text>
            </div>
            <div>
              <Text size={12} weight={600}>
                {uiText('tools.dotagents.declaredCapabilities')}
              </Text>
              <Inline gap={6} wrap>
                {capabilities.length > 0 ? (
                  capabilities.map((cap) => <Chip key={cap}>{cap}</Chip>)
                ) : (
                  <span className={styles.muted}>{uiText('console.none.761716')}</span>
                )}
              </Inline>
            </div>
            <div>
              <Text size={12} weight={600}>
                {uiText('common.tags')}
              </Text>
              <Inline gap={6} wrap>
                {tags.length > 0 ? tags.map((tag) => <Chip key={tag}>{tag}</Chip>) : <span className={styles.muted}>{uiText('console.none.761716')}</span>}
              </Inline>
            </div>
          </div>
          <div>
            <Text size={12} weight={600}>
              {uiText('tools.dotagents.zodInputSchema')}
            </Text>
            <MonacoCodeEditor
              ariaLabel={`${tool.slug} input schema`}
              filePath={`${tool.slug}.schema.json`}
              language="json"
              height="clamp(340px, 44vh, 640px)"
              readOnly
              value={JSON.stringify(def.parameters ?? {}, null, 2)}
            />
          </div>
        </section>
      ) : null}

      {tab === 'helpers' ? (
        <section className={styles.section}>
          <Inline gap={8} align="center">
            <input
              style={inputStyle}
              placeholder={uiText('tools.dotagents.helperPlaceholder')}
              value={newFileName}
              onChange={(event) => setNewFileName(event.target.value)}
            />
            <Button size="sm" variant="ghost" onClick={handleAddHelper} disabled={!newFileName.trim()}>
              {uiText('tools.dotagents.addHelper')}
            </Button>
          </Inline>
          {helperEntries.length === 0 ? (
            <InlineStatus>{uiText('tools.dotagents.noHelpers')}</InlineStatus>
          ) : (
            helperEntries.map(([name, content]) => (
              <div key={name} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Inline justify="between" align="center">
                  <span className="lk-mono">{name}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setExtraFiles((current) => {
                        const next = { ...current };
                        delete next[name];
                        return next;
                      });
                      setRemovedFiles((current) => [...current, name]);
                    }}
                  >
                    {uiText('processing.remove')}
                  </Button>
                </Inline>
                <MonacoCodeEditor
                  ariaLabel={name}
                  filePath={`.agents/tools/${tool.packSlug}/${name}`}
                  language="typescript"
                  height="clamp(320px, 40vh, 560px)"
                  value={content}
                  onChange={(nextValue) => setExtraFiles((current) => ({ ...current, [name]: nextValue }))}
                  onSave={() => {
                    if (isDirty && !saveMutation.isPending) handleSave();
                  }}
                />
              </div>
            ))
          )}
        </section>
      ) : null}
    </section>
  );
}
