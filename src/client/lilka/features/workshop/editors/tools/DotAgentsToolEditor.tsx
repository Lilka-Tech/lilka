import { useEffect, useMemo, useState } from 'react';
import YAML from 'yaml';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './DotAgentsToolEditor.module.css';
import { type DotAgentsScope, encodeDotAgentsToolId } from './dotagentsToolId';

export interface ScopedDotAgentsToolItem {
  slug: string;
  packSlug: string | null;
  scope: DotAgentsScope;
  projectId: string | null;
  scopeRoot: string;
  relativePath: string;
  absolutePath: string;
  overridesGlobal: boolean;
  overriddenByProject: boolean;
  definition: Record<string, unknown>;
  sourceFiles?: Record<string, string>;
  yaml: string;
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

type EditorMode = 'guided' | 'yaml' | 'code';

function sourceTemplate(slug: string): string {
  return `/**
 * Implementação da tool "${slug}".
 *
 * Este arquivo fica ao lado do YAML em .agents/tools/ e mostra como a tool é
 * configurada. O runtime chama a função exportada com os parâmetros validados
 * pelo JSON Schema declarado em ${slug}.yaml.
 */
export default async function run(input: Record<string, unknown>): Promise<unknown> {
  const value = String(input.value ?? '');
  return { ok: true, value };
}
`;
}

export function DotAgentsToolEditor({ tool, projectId, toast, onSelectTool, onDeleted, embedded = false }: DotAgentsToolEditorProps) {
  const utils = trpc.useUtils();
  const [mode, setMode] = useState<EditorMode>('guided');
  const [draftDef, setDraftDef] = useState<Record<string, unknown>>(() => structuredClone(tool.definition));
  const [rawYaml, setRawYaml] = useState<string>(() => tool.yaml);
  const [paramsText, setParamsText] = useState<string>(() => JSON.stringify(tool.definition.parameters ?? {}, null, 2));
  const [paramsError, setParamsError] = useState<string | null>(null);
  const [yamlError, setYamlError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sourceFiles, setSourceFiles] = useState<Record<string, string>>(() => ({ ...tool.sourceFiles }));
  const [removedSourceFiles, setRemovedSourceFiles] = useState<string[]>([]);
  const [newFileName, setNewFileName] = useState('');

  const toolKey = `${tool.scope}:${tool.packSlug ?? '_'}:${tool.slug}:${tool.yaml}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `toolKey` is the identity fingerprint; keying on object identity would discard in-progress edits
  useEffect(() => {
    setDraftDef(structuredClone(tool.definition));
    setRawYaml(tool.yaml);
    setParamsText(JSON.stringify(tool.definition.parameters ?? {}, null, 2));
    setParamsError(null);
    setYamlError(null);
    setConfirmDelete(false);
    setSourceFiles({ ...tool.sourceFiles });
    setRemovedSourceFiles([]);
    setNewFileName('');
  }, [toolKey, tool.definition, tool.yaml, tool.sourceFiles]);

  const invalidateAll = () => {
    void utils.toolRouter.listScopedTools.invalidate();
    void utils.toolRouter.queryTools.invalidate();
    void utils.toolRouter.queryCapabilityCatalog.invalidate();
    void utils.toolRouter.listOfficialPacks.invalidate();
    void utils.toolGroupRouter.queryToolGroups.invalidate();
    void utils.customToolRouter.list.invalidate();
  };

  const saveMutation = trpc.toolRouter.saveDeclarativeTool.useMutation({
    onSuccess: (saved) => {
      invalidateAll();
      toast.showSuccess(`Tool salva em ${saved.relativePath || '.agents/tools'}.`);
    },
    onError: (error) => toast.showError(error.message),
  });

  const overrideMutation = trpc.toolRouter.saveDeclarativeTool.useMutation({
    onSuccess: (saved) => {
      invalidateAll();
      toast.showSuccess(`Override criado no projeto em ${saved.relativePath}.`);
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
    if (JSON.stringify(sourceFiles) !== JSON.stringify(tool.sourceFiles ?? {}) || removedSourceFiles.length > 0) return true;
    if (mode === 'yaml') return rawYaml.trim() !== tool.yaml.trim();
    return JSON.stringify(draftDef) !== JSON.stringify(tool.definition);
  }, [draftDef, mode, rawYaml, removedSourceFiles, sourceFiles, tool.definition, tool.sourceFiles, tool.yaml]);

  const updateField = (patch: Record<string, unknown>) => {
    setDraftDef((current) => {
      const next = { ...current, ...patch };
      setRawYaml(YAML.stringify(next));
      return next;
    });
  };

  const applyYamlToGuided = () => {
    try {
      const parsed = YAML.parse(rawYaml);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setYamlError('O YAML precisa representar um objeto válido.');
        return;
      }
      const nextDef = parsed as Record<string, unknown>;
      setDraftDef(nextDef);
      setParamsText(JSON.stringify(nextDef.parameters ?? {}, null, 2));
      setParamsError(null);
      setYamlError(null);
      setMode('guided');
    } catch (error) {
      setYamlError(error instanceof Error ? error.message : 'YAML inválido.');
    }
  };

  const handleModeSwitch = (nextMode: EditorMode) => {
    if (nextMode === mode) return;
    if (nextMode === 'yaml') {
      setRawYaml(YAML.stringify(draftDef));
      setYamlError(null);
      setMode('yaml');
    } else if (nextMode === 'code') {
      setMode('code');
    } else {
      applyYamlToGuided();
    }
  };

  const resolveDefinitionToSave = (): Record<string, unknown> | null => {
    if (mode === 'yaml') {
      try {
        const parsed = YAML.parse(rawYaml);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setYamlError('O YAML precisa representar um objeto válido.');
          return null;
        }
        setYamlError(null);
        return parsed as Record<string, unknown>;
      } catch (error) {
        setYamlError(error instanceof Error ? error.message : 'YAML inválido.');
        return null;
      }
    }
    if (paramsError) {
      toast.showError(`Corrija o JSON Schema de parameters: ${paramsError}`);
      return null;
    }
    return draftDef;
  };

  const handleSave = () => {
    const defToSave = resolveDefinitionToSave();
    if (!defToSave) return;
    const packValue = typeof defToSave.pack === 'string' && defToSave.pack.trim() ? defToSave.pack.trim() : tool.packSlug;
    saveMutation.mutate({
      scope: tool.scope,
      projectId: tool.scope === 'project' ? (tool.projectId ?? projectId) : null,
      slug: tool.slug,
      packSlug: packValue ?? null,
      definition: defToSave,
      sourceFiles: Object.keys(sourceFiles).length > 0 ? sourceFiles : undefined,
      removeSourceFiles: removedSourceFiles.length > 0 ? removedSourceFiles : undefined,
    });
  };

  const handleCreateProjectOverride = () => {
    if (!projectId) return;
    const defToSave = resolveDefinitionToSave() ?? tool.definition;
    const packValue = typeof defToSave.pack === 'string' && defToSave.pack.trim() ? defToSave.pack.trim() : tool.packSlug;
    overrideMutation.mutate({
      scope: 'project',
      projectId,
      slug: tool.slug,
      packSlug: packValue ?? null,
      definition: defToSave,
      sourceFiles: Object.keys(sourceFiles).length > 0 ? sourceFiles : undefined,
      removeSourceFiles: removedSourceFiles.length > 0 ? removedSourceFiles : undefined,
    });
  };

  const handleDelete = () => {
    deleteMutation.mutate({
      scope: tool.scope,
      projectId: tool.scope === 'project' ? (tool.projectId ?? projectId) : null,
      slug: tool.slug,
      packSlug: tool.packSlug,
    });
  };

  const kind = String(draftDef.kind ?? 'builtin');
  const handler = typeof draftDef.handler === 'string' ? draftDef.handler : null;
  const displayName = String(draftDef.display_name ?? draftDef.name ?? tool.slug);
  const enabled = draftDef.enabled !== false;
  const requiresApproval = draftDef.requires_approval === true;
  const readOnly = draftDef.read_only === true;
  const tags = Array.isArray(draftDef.tags) ? draftDef.tags.map(String) : [];
  const busy = saveMutation.isPending || overrideMutation.isPending || deleteMutation.isPending;

  return (
    <div className={embedded ? styles.embeddedRoot : styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerText}>
          <Inline align="center" gap={8} wrap>
            <Text as="h2" size={16} weight={600} className={styles.title}>
              {displayName}
            </Text>
            <Chip tone={tool.scope === 'project' ? 'ok' : 'accent'}>{tool.scope === 'project' ? 'Projeto (.agents)' : 'Global (~/.agents)'}</Chip>
            <Chip className="lk-mono">{kind}</Chip>
            {tool.overridesGlobal ? <Chip tone="accent">{uiText('workshop.tool.overridesGlobal')}</Chip> : null}
            {tool.overriddenByProject ? <Chip tone="run">{uiText('workshop.tool.overriddenByProject')}</Chip> : null}
            {!enabled ? <Chip tone="run">{uiText('workshop.tool.disabled')}</Chip> : null}
          </Inline>
          <div className={styles.pathRow} title={tool.absolutePath}>
            <Icon name="File" size="sm" />
            <span className={`lk-mono ${styles.pathText}`}>{tool.absolutePath || tool.relativePath}</span>
          </div>
          {handler ? (
            <div className={styles.muted}>
              {uiText('workshop.tool.nativeHandler')} <code className="lk-mono">{handler}</code>
            </div>
          ) : null}
        </div>

        <Inline gap={8} wrap align="center">
          {tool.scope === 'user' && projectId && !tool.overriddenByProject ? (
            <Button variant="ghost" size="sm" onClick={handleCreateProjectOverride} disabled={busy}>
              {overrideMutation.isPending ? 'Criando override...' : 'Criar override no projeto'}
            </Button>
          ) : null}
          <Button variant="primary" size="sm" onClick={handleSave} disabled={busy || !isDirty}>
            {saveMutation.isPending ? 'Salvando...' : 'Salvar YAML'}
          </Button>
          {confirmDelete ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                {uiText('common.cancel')}
              </Button>
              <Button variant="ghost" size="sm" onClick={handleDelete} disabled={busy} className={styles.danger}>
                {deleteMutation.isPending ? 'Removendo...' : 'Confirmar remoção'}
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              aria-label={uiText('chat.delete.8e7c13')}
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
              className={styles.danger}
            >
              <Icon name="Trash" size="sm" />
            </Button>
          )}
        </Inline>
      </header>

      {tool.overriddenByProject ? (
        <InlineStatus tone="warning" className={styles.statusSpacing}>
          {uiText('workshop.tool.localOverride.prefix')} <code>{uiText('paths.dotAgentsTools')}</code> {uiText('workshop.tool.localOverride.suffix')}
        </InlineStatus>
      ) : null}

      <div className={styles.modeRow}>
        <Inline gap={6} align="stretch">
          <Button size="sm" variant={mode === 'guided' ? 'primary' : 'ghost'} onClick={() => handleModeSwitch('guided')}>
            {uiText('components.guided.editor.cc102d')}
          </Button>
          <Button size="sm" variant={mode === 'yaml' ? 'primary' : 'ghost'} onClick={() => handleModeSwitch('yaml')}>
            {uiText('workshop.tool.rawYaml')}
          </Button>
          <Button size="sm" variant={mode === 'code' ? 'primary' : 'ghost'} onClick={() => handleModeSwitch('code')}>
            {uiText('workshop.tool.code')}
          </Button>
        </Inline>
        {isDirty ? (
          <Text as="span" size={11} className={styles.unsaved}>
            {uiText('workshop.tool.unsavedChanges')}
          </Text>
        ) : null}
      </div>

      {yamlError ? (
        <InlineStatus tone="error" className={styles.statusSpacing}>
          {yamlError}
        </InlineStatus>
      ) : null}

      {mode === 'code' ? (
        <div className={styles.section}>
          <Text as="p" size={12} tone="muted" style={{ margin: 0 }}>
            {uiText('workshop.tool.codeHelp', { slug: tool.slug })}
          </Text>
          {Object.keys(sourceFiles).length === 0 ? (
            <Text as="p" size={12} tone="muted" style={{ margin: 0 }}>
              {uiText('workshop.tool.codeEmpty')}
            </Text>
          ) : null}
          {Object.entries(sourceFiles).map(([name, content]) => (
            <div key={name} className={styles.sourceCard}>
              <div className={styles.sourceHeader}>
                <span className={styles.sourceName}>{name}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className={styles.danger}
                  onClick={() => {
                    setSourceFiles((current) => {
                      const next = { ...current };
                      delete next[name];
                      return next;
                    });
                    if ((tool.sourceFiles ?? {})[name] !== undefined)
                      setRemovedSourceFiles((current) => (current.includes(name) ? current : [...current, name]));
                  }}
                >
                  <Icon name="Trash" size="sm" />
                </Button>
              </div>
              <textarea
                aria-label={name}
                spellCheck={false}
                className={styles.editor}
                value={content}
                onChange={(event) => setSourceFiles((current) => ({ ...current, [name]: event.target.value }))}
              />
            </div>
          ))}
          <div className={styles.addRow}>
            <input
              style={{ ...inputStyle, maxWidth: 260 }}
              value={newFileName}
              placeholder={`${tool.slug}.ts`}
              aria-label={uiText('workshop.tool.codeFileName')}
              onChange={(event) => setNewFileName(event.target.value)}
            />
            <Button
              size="sm"
              variant="default"
              disabled={Boolean(sourceFiles[newFileName.trim()])}
              onClick={() => {
                const name = newFileName.trim() || `${tool.slug}.ts`;
                if (name !== tool.slug && !name.startsWith(`${tool.slug}.`) && !name.startsWith(`${tool.slug}-`)) {
                  toast.showError(uiText('workshop.tool.codeInvalidName', { slug: tool.slug }));
                  return;
                }
                if (!/\.(ts|mts|js|mjs|py|sh|md|json)$/i.test(name)) {
                  toast.showError(uiText('workshop.tool.codeInvalidExtension'));
                  return;
                }
                if (sourceFiles[name] !== undefined) return;
                setSourceFiles((current) => ({ ...current, [name]: sourceTemplate(tool.slug) }));
                setRemovedSourceFiles((current) => current.filter((item) => item !== name));
                setNewFileName('');
              }}
            >
              {uiText('workshop.tool.codeAdd')}
            </Button>
          </div>
        </div>
      ) : mode === 'yaml' ? (
        <label className={styles.label}>
          <span>{uiText('workshop.tool.manifestTitle')}</span>
          <textarea
            aria-label={uiText('workshop.tool.manifestLabel')}
            spellCheck={false}
            className={`${styles.editor} ${styles.editorManifest}`}
            value={rawYaml}
            onChange={(event) => {
              setRawYaml(event.target.value);
              setYamlError(null);
            }}
          />
        </label>
      ) : (
        <div className={styles.section}>
          <div className={styles.grid}>
            <label className={styles.label}>
              {uiText('workshop.tool.displayName')}
              <input
                style={inputStyle}
                value={String(draftDef.display_name ?? '')}
                placeholder={String(draftDef.name ?? tool.slug)}
                onChange={(event) => updateField({ display_name: event.target.value || undefined })}
              />
            </label>
            <label className={styles.label}>
              {uiText('workshop.tool.identifier')}
              <input
                style={inputStyle}
                value={String(draftDef.name ?? '')}
                disabled={kind === 'builtin'}
                onChange={(event) => updateField({ name: event.target.value })}
              />
            </label>
            <label className={styles.label}>
              {uiText('workshop.tool.pack')}
              <input
                style={inputStyle}
                value={String(draftDef.pack ?? tool.packSlug ?? '')}
                placeholder={uiText('workshop.tool.packPlaceholder')}
                onChange={(event) => updateField({ pack: event.target.value.trim() || undefined })}
              />
            </label>
            <label className={styles.label}>
              {uiText('workshop.tool.tags')}
              <input
                style={inputStyle}
                value={tags.join(', ')}
                placeholder={uiText('workshop.tool.tagsPlaceholder')}
                onChange={(event) =>
                  updateField({
                    tags: event.target.value
                      .split(',')
                      .map((item) => item.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
          </div>

          <div className={styles.toggleRow}>
            <Toggle on={enabled} onChange={(next) => updateField({ enabled: next })} label={uiText('workshop.tool.enabled')} ariaLabel="Habilitar tool" />
            <Toggle
              on={requiresApproval}
              onChange={(next) => updateField({ requires_approval: next })}
              label={uiText('workshop.tool.requiresApproval')}
              ariaLabel="Requer aprovação humana"
            />
            <Toggle
              on={readOnly}
              onChange={(next) => updateField({ read_only: next })}
              label={uiText('workshop.tool.readOnly')}
              ariaLabel="Tool somente leitura"
            />
          </div>

          <label className={styles.label}>
            {uiText('workshop.tool.description')}
            <textarea
              className={`${styles.editor} ${styles.editorDescription}`}
              value={String(draftDef.description ?? '')}
              onChange={(event) => updateField({ description: event.target.value })}
            />
          </label>

          <label className={styles.label}>
            <span>{uiText('workshop.tool.parameters')}</span>
            {paramsError ? (
              <Text as="span" size={11} tone="err">
                {paramsError}
              </Text>
            ) : null}
            <textarea
              aria-label={uiText('workshop.tool.parametersLabel')}
              spellCheck={false}
              className={`${styles.editor} ${styles.editorParameters}`}
              value={paramsText}
              onChange={(event) => {
                const raw = event.target.value;
                setParamsText(raw);
                try {
                  const parsed = JSON.parse(raw);
                  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    setParamsError('Precisa ser um objeto JSON.');
                    return;
                  }
                  setParamsError(null);
                  updateField({ parameters: parsed });
                } catch (error) {
                  setParamsError(error instanceof Error ? error.message : 'JSON inválido');
                }
              }}
            />
          </label>
        </div>
      )}
    </div>
  );
}
