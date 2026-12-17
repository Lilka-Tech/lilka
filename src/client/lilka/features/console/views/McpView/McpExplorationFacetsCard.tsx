import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type McpExplorationPreview, type McpExplorationProfileConfig, McpExplorationProfileConfigSchema } from '@/server/shared/types/decision-exploration';
import styles from './McpEditorPanel.module.css';

export interface McpExplorationFacetsCardProps {
  serverId: string;
  initialProfile?: McpExplorationProfileConfig | null;
}

function parseCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function serializeBindingsJson(profile?: McpExplorationProfileConfig | null): string {
  return JSON.stringify(
    {
      catalogBindings: profile?.catalogBindings ?? [],
      toolBindings: profile?.toolBindings ?? [],
    },
    null,
    2,
  );
}

function parseBindingsDraft(rawJson: string): { ok: true; data: { catalogBindings: unknown[]; toolBindings: unknown[] } } | { ok: false; error: string } {
  try {
    const candidate = rawJson.trim() ? (JSON.parse(rawJson) as unknown) : {};
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return { ok: false, error: uiText('exploration.mcp.invalidJson') };
    }
    const rec = candidate as { catalogBindings?: unknown; toolBindings?: unknown };
    return {
      ok: true,
      data: {
        catalogBindings: Array.isArray(rec.catalogBindings) ? rec.catalogBindings : [],
        toolBindings: Array.isArray(rec.toolBindings) ? rec.toolBindings : [],
      },
    };
  } catch {
    return { ok: false, error: uiText('exploration.mcp.invalidJson') };
  }
}

function buildValidatedProfile(input: {
  enabled: boolean;
  preset: 'auto' | 'datadog' | 'custom';
  allowlistText: string;
  blockedText: string;
  bindingsJson: string;
}): { ok: true; data: McpExplorationProfileConfig } | { ok: false; error: string } {
  const bindings = parseBindingsDraft(input.bindingsJson);
  if (!bindings.ok) return bindings;
  const validated = McpExplorationProfileConfigSchema.safeParse({
    enabled: input.enabled,
    preset: input.preset,
    readOnlyToolAllowlist: parseCommaList(input.allowlistText),
    blockedTools: parseCommaList(input.blockedText),
    ...bindings.data,
  });
  if (!validated.success) {
    return { ok: false, error: validated.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') };
  }
  return { ok: true, data: validated.data };
}

function PreviewSummarySection({ preview }: { preview?: McpExplorationPreview }) {
  if (!preview) return null;
  return (
    <>
      <Inline gap={8} wrap align="center">
        <Chip tone="ok">{uiText('exploration.mcp.readOnlyCount', { count: preview.readOnlyTools.length })}</Chip>
        <Chip tone={preview.blockedTools.length > 0 ? 'run' : 'default'}>{uiText('exploration.mcp.blockedCount', { count: preview.blockedTools.length })}</Chip>
        {preview.catalogKeys.length > 0 ? (
          <Text as="span" size={11} tone="muted">
            {uiText('exploration.mcp.catalogs')}: {preview.catalogKeys.join(', ')}
          </Text>
        ) : null}
      </Inline>

      {preview.readOnlyTools.length > 0 ? (
        <div>
          <Text as="div" size={11} weight={600} tone="secondary" style={{ marginBottom: 4 }}>
            {uiText('exploration.mcp.readOnlyList')}
          </Text>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {preview.readOnlyTools.map((tool) => (
              <div key={`${tool.name}:${tool.compiledToolId}`} className={styles.toolRow}>
                <Icon name="Tool" size="sm" className={styles.toolIcon} />
                <div className={styles.toolBody}>
                  <Inline gap={6} wrap align="center">
                    <span className={styles.toolName}>{tool.compiledToolId}</span>
                    <Chip tone="info">{tool.role}</Chip>
                    <Chip tone="default">{tool.source}</Chip>
                  </Inline>
                  <Text as="div" size={11} tone="muted">
                    {tool.sourceName}
                    {tool.parameterNames.length > 0 ? ` · facets: ${tool.parameterNames.join(', ')}` : ''}
                  </Text>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {preview.blockedTools.length > 0 ? (
        <div>
          <Text as="div" size={11} weight={600} tone="secondary" style={{ marginBottom: 4 }}>
            {uiText('exploration.mcp.blockedList')}
          </Text>
          <Inline gap={6} wrap>
            {preview.blockedTools.map((tool) => (
              <Chip key={tool.name} tone={tool.reason === 'mutating_verb' ? 'err' : 'run'}>
                {tool.sourceName} ({uiText(`exploration.mcp.blockedReason.${tool.reason}`)})
              </Chip>
            ))}
          </Inline>
        </div>
      ) : null}
    </>
  );
}

interface ProfileDraft {
  readonly enabled: boolean;
  readonly preset: 'auto' | 'datadog' | 'custom';
  readonly allowlistText: string;
  readonly blockedText: string;
  readonly bindingsJson: string;
}

function createInitialDraft(profile: McpExplorationProfileConfig | null | undefined): ProfileDraft {
  return {
    enabled: profile?.enabled ?? true,
    preset: profile?.preset ?? 'auto',
    allowlistText: (profile?.readOnlyToolAllowlist ?? []).join(', '),
    blockedText: (profile?.blockedTools ?? []).join(', '),
    bindingsJson: serializeBindingsJson(profile),
  };
}

function McpProfileFormFields({ draft, onPatch }: { readonly draft: ProfileDraft; readonly onPatch: (patch: Partial<ProfileDraft>) => void }) {
  return (
    <>
      <Toggle on={draft.enabled} label={uiText('exploration.mcp.enabled')} onChange={(enabled) => onPatch({ enabled })} />
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={consoleLabelStyle}>{uiText('exploration.mcp.preset')}</span>
        <select
          aria-label={uiText('exploration.mcp.preset')}
          value={draft.preset}
          onChange={(e) => onPatch({ preset: e.target.value as ProfileDraft['preset'] })}
          style={inputStyle}
        >
          <option value="auto">{uiText('exploration.mcp.preset.auto')}</option>
          <option value="datadog">{uiText('exploration.mcp.preset.datadog')}</option>
          <option value="custom">{uiText('exploration.mcp.preset.custom')}</option>
        </select>
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={consoleLabelStyle}>{uiText('exploration.mcp.allowlistLabel')}</span>
        <input
          type="text"
          value={draft.allowlistText}
          placeholder="e.g. fetch_*, custom_lookup"
          onChange={(e) => onPatch({ allowlistText: e.target.value })}
          style={inputStyle}
        />
        <Text as="span" size={11} tone="muted">
          {uiText('exploration.mcp.allowlistHelp')}
        </Text>
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={consoleLabelStyle}>{uiText('exploration.mcp.blockedLabel')}</span>
        <input
          type="text"
          value={draft.blockedText}
          placeholder="e.g. slow_dump_*"
          onChange={(e) => onPatch({ blockedText: e.target.value })}
          style={inputStyle}
        />
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={consoleLabelStyle}>{uiText('exploration.mcp.customJsonLabel')}</span>
        <textarea
          rows={6}
          value={draft.bindingsJson}
          onChange={(e) => onPatch({ bindingsJson: e.target.value })}
          style={{ ...inputStyle, height: 'auto', padding: '8px 10px', resize: 'vertical', fontFamily: 'var(--lk-ff-mono)', fontSize: 11 }}
        />
      </label>
    </>
  );
}

export function McpExplorationFacetsCard({ serverId, initialProfile }: McpExplorationFacetsCardProps) {
  const utils = trpc.useUtils();
  const previewQuery = trpc.mcpRouter.queryMcpExplorationPreview.useQuery({ id: serverId }, { enabled: Boolean(serverId) });
  const updateMutation = trpc.mcpRouter.updateMcp.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.mcpRouter.queryMcpExplorationPreview.invalidate({ id: serverId }), utils.mcpRouter.queryMcps.invalidate()]);
    },
  });

  const [draft, setDraft] = useState<ProfileDraft>(() => createInitialDraft(initialProfile));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: serverId owns editor state reset boundary.
  useEffect(() => {
    setDraft(createInitialDraft(initialProfile));
    setErrorMsg(null);
    setSavedNotice(false);
  }, [serverId]);

  const patchDraft = (patch: Partial<ProfileDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setSavedNotice(false);
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setSavedNotice(false);
    const parsed = buildValidatedProfile(draft);
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }
    try {
      await updateMutation.mutateAsync({ id: serverId, explorationProfile: parsed.data });
      setSavedNotice(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const preview = previewQuery.data;
  const headerBadge = preview ? <Chip tone={preview.enabled ? 'info' : 'default'}>{preview.activeProfile}</Chip> : undefined;

  return (
    <CollapsibleCard defaultExpanded={false} title={uiText('exploration.mcp.title')} subtitle={uiText('exploration.mcp.subtitle')} right={headerBadge}>
      <div style={consoleSectionBodyStyle} data-mcp-exploration-facets-card="true">
        <PreviewSummarySection preview={preview} />
        <McpProfileFormFields draft={draft} onPatch={patchDraft} />
        {errorMsg ? (
          <InlineStatus tone="error" compact>
            {errorMsg}
          </InlineStatus>
        ) : null}
        {savedNotice ? (
          <InlineStatus tone="success" compact>
            {uiText('exploration.mcp.savedProfile')}
          </InlineStatus>
        ) : null}
        <Inline gap={8}>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={updateMutation.isPending} onClick={() => void handleSave()}>
            {updateMutation.isPending ? uiText('exploration.mcp.savingProfile') : uiText('exploration.mcp.saveProfile')}
          </Button>
        </Inline>
      </div>
    </CollapsibleCard>
  );
}
