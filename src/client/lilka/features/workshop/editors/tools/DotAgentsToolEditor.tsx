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
import { type DotAgentsScope, encodeDotAgentsToolId } from './dotagentsToolId';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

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

export function DotAgentsToolEditor({ tool, projectId, toast, onSelectTool, onDeleted, embedded = false }: DotAgentsToolEditorProps) {
  const utils = trpc.useUtils();
  const [mode, setMode] = useState<'guided' | 'yaml'>('guided');
  const [draftDef, setDraftDef] = useState<Record<string, unknown>>(() => structuredClone(tool.definition));
  const [rawYaml, setRawYaml] = useState<string>(() => tool.yaml);
  const [paramsText, setParamsText] = useState<string>(() => JSON.stringify(tool.definition.parameters ?? {}, null, 2));
  const [paramsError, setParamsError] = useState<string | null>(null);
  const [yamlError, setYamlError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const toolKey = `${tool.scope}:${tool.packSlug ?? '_'}:${tool.slug}:${tool.yaml}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `toolKey` is the identity fingerprint; keying on object identity would discard in-progress edits
  useEffect(() => {
    setDraftDef(structuredClone(tool.definition));
    setRawYaml(tool.yaml);
    setParamsText(JSON.stringify(tool.definition.parameters ?? {}, null, 2));
    setParamsError(null);
    setYamlError(null);
    setConfirmDelete(false);
  }, [toolKey, tool.definition, tool.yaml]);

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
    if (mode === 'yaml') return rawYaml.trim() !== tool.yaml.trim();
    return JSON.stringify(draftDef) !== JSON.stringify(tool.definition);
  }, [draftDef, mode, rawYaml, tool.definition, tool.yaml]);

  const updateField = (patch: Record<string, unknown>) => {
    setDraftDef((current) => {
      const next = { ...current, ...patch };
      setRawYaml(YAML.stringify(next));
      return next;
    });
  };

  const handleModeSwitch = (nextMode: 'guided' | 'yaml') => {
    if (nextMode === mode) return;
    if (nextMode === 'yaml') {
      setRawYaml(YAML.stringify(draftDef));
      setYamlError(null);
      setMode('yaml');
      return;
    }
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
      sourceFiles: tool.sourceFiles,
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
      sourceFiles: tool.sourceFiles,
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
    <div style={embedded ? embeddedRootStyle : panelStyle}>
      <header style={headerStyle}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <Inline align="center" gap={8} wrap>
            <Text as="h2" size={16} weight={600} style={{ margin: 0 }}>{displayName}</Text>
            <EditorialBadge tone={tool.scope === 'project' ? 'ok' : 'accent'}>
              {tool.scope === 'project' ? 'Projeto (.agents)' : 'Global (~/.agents)'}
            </EditorialBadge>
            <EditorialBadge mono>{kind}</EditorialBadge>
            {tool.overridesGlobal ? <EditorialBadge tone="accent">{uiText('workshop.tool.overridesGlobal')}</EditorialBadge> : null}
            {tool.overriddenByProject ? <EditorialBadge tone="warn">{uiText('workshop.tool.overriddenByProject')}</EditorialBadge> : null}
            {!enabled ? <EditorialBadge tone="warn">{uiText('workshop.tool.disabled')}</EditorialBadge> : null}
          </Inline>
          <div style={pathRowStyle} title={tool.absolutePath}>
            <Icon name="File" size="sm" />
            <span className="lk-mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {tool.absolutePath || tool.relativePath}
            </span>
          </div>
          {handler ? (
            <div style={mutedStyle}>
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
              <Button variant="ghost" size="sm" onClick={handleDelete} disabled={busy} style={{ color: 'var(--lk-err)' }}>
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
              style={{ color: 'var(--lk-err)' }}
            >
              <Icon name="Trash" size="sm" />
            </Button>
          )}
        </Inline>
      </header>

      {tool.overriddenByProject ? (
        <InlineStatus tone="warning" style={{ marginBottom: 12 }}>
          {uiText('workshop.tool.localOverride.prefix')} <code>{uiText('paths.dotAgentsTools')}</code> {uiText('workshop.tool.localOverride.suffix')}
        </InlineStatus>
      ) : null}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
        <Inline gap={6} align="stretch">
          <Button size="sm" variant={mode === 'guided' ? 'primary' : 'ghost'} onClick={() => handleModeSwitch('guided')}>
            {uiText('components.guided.editor.cc102d')}
          </Button>
          <Button size="sm" variant={mode === 'yaml' ? 'primary' : 'ghost'} onClick={() => handleModeSwitch('yaml')}>
            {uiText('workshop.tool.rawYaml')}
          </Button>
        </Inline>
        {isDirty ? <Text as="span" size={11} style={{ color: 'var(--lk-warning-fg, var(--lk-fg-3))' }}>{uiText('workshop.tool.unsavedChanges')}</Text> : null}
      </div>

      {yamlError ? (
        <InlineStatus tone="error" style={{ marginBottom: 12 }}>
          {yamlError}
        </InlineStatus>
      ) : null}

      {mode === 'yaml' ? (
        <label style={labelStyle}>
          <span>{uiText('workshop.tool.manifestTitle')}</span>
          <textarea
            aria-label={uiText('workshop.tool.manifestLabel')}
            spellCheck={false}
            style={{ ...editorStyle, minHeight: 460 }}
            value={rawYaml}
            onChange={(event) => {
              setRawYaml(event.target.value);
              setYamlError(null);
            }}
          />
        </label>
      ) : (
        <div style={sectionStyle}>
          <div style={gridStyle}>
            <label style={labelStyle}>
              {uiText('workshop.tool.displayName')}
              <input
                style={inputStyle}
                value={String(draftDef.display_name ?? '')}
                placeholder={String(draftDef.name ?? tool.slug)}
                onChange={(event) => updateField({ display_name: event.target.value || undefined })}
              />
            </label>
            <label style={labelStyle}>
              {uiText('workshop.tool.identifier')}
              <input
                style={inputStyle}
                value={String(draftDef.name ?? '')}
                disabled={kind === 'builtin'}
                onChange={(event) => updateField({ name: event.target.value })}
              />
            </label>
            <label style={labelStyle}>
              {uiText('workshop.tool.pack')}
              <input
                style={inputStyle}
                value={String(draftDef.pack ?? tool.packSlug ?? '')}
                placeholder={uiText('workshop.tool.packPlaceholder')}
                onChange={(event) => updateField({ pack: event.target.value.trim() || undefined })}
              />
            </label>
            <label style={labelStyle}>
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

          <div style={toggleRowStyle}>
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

          <label style={labelStyle}>
            {uiText('workshop.tool.description')}
            <textarea
              style={{ ...editorStyle, minHeight: 110, fontFamily: 'var(--lk-ff)' }}
              value={String(draftDef.description ?? '')}
              onChange={(event) => updateField({ description: event.target.value })}
            />
          </label>

          <label style={labelStyle}>
            <span>{uiText('workshop.tool.parameters')}</span>
            {paramsError ? <Text as="span" size={11} tone="err">{paramsError}</Text> : null}
            <textarea
              aria-label={uiText('workshop.tool.parametersLabel')}
              spellCheck={false}
              style={{ ...editorStyle, minHeight: 220 }}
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

const panelStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'auto',
  padding: 24,
  background: 'var(--lk-bg)',
};
const embeddedRootStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
};
const headerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 16,
  flexWrap: 'wrap',
  marginBottom: 16,
  paddingBottom: 14,
  borderBottom: '1px solid var(--lk-border)',
};
const pathRowStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  maxWidth: '100%',
};
const sectionStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 };
const gridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
  gap: 12,
};
const toggleRowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 18,
  flexWrap: 'wrap',
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};
const labelStyle: React.CSSProperties = {
  display: 'grid',
  gap: 6,
  fontSize: 12.5,
  fontWeight: 500,
};
const mutedStyle: React.CSSProperties = {
  color: 'var(--lk-fg-3)',
  fontSize: 12,
};
const editorStyle: React.CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  minHeight: 160,
  resize: 'vertical',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: 12,
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
  lineHeight: 1.5,
};
