import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { encodeHookPackId } from './HookPackEditorShell';

interface AgentDotAgentsBindingsPanelProps {
  projectId: string | null;
  agentName: string;
}

/**
 * Edits an agent's portable `AGENT.md` / `agent.md` hook pack binding (`hook_pack`)
 * and optional `support_model` (weak/fast helper LLM for `ctx.supportModel`).
 */
export function AgentDotAgentsBindingsPanel({ projectId, agentName }: AgentDotAgentsBindingsPanelProps) {
  const navigate = useNavigate();
  const bindingsQuery = trpc.hookConfigurationRouter.readAgentDotAgentsBindings.useQuery({ projectId, agentName });
  const hookPacksQuery = trpc.hookConfigurationRouter.listDotAgentsHookPacks.useQuery({ projectId });
  const saveBindings = trpc.hookConfigurationRouter.saveAgentDotAgentsBindings.useMutation();

  const [supportModel, setSupportModel] = useState('');
  const [selectedHookPack, setSelectedHookPack] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const data = bindingsQuery.data;
    if (!data) return;
    setSupportModel(data.supportModel ?? '');
    setSelectedHookPack(data.hookPack ?? '');
  }, [bindingsQuery.data]);

  const availablePacks = useMemo(() => {
    const packs = hookPacksQuery.data?.packs ?? [];
    // Deduplicate by slug, preferring project override over global catalog entry
    const bySlug = new Map<string, (typeof packs)[number]>();
    for (const pack of packs) {
      if (!bySlug.has(pack.slug) || pack.scope === 'project') {
        bySlug.set(pack.slug, pack);
      }
    }
    return [...bySlug.values()].sort((a, b) => String(a.definition.name ?? a.slug).localeCompare(String(b.definition.name ?? b.slug)));
  }, [hookPacksQuery.data?.packs]);

  const activePack = useMemo(() => availablePacks.find((pack) => pack.slug === selectedHookPack) ?? null, [availablePacks, selectedHookPack]);

  const isDirty = useMemo(() => {
    const data = bindingsQuery.data;
    if (!data) return false;
    return (supportModel.trim() || '') !== (data.supportModel ?? '') || (selectedHookPack.trim() || '') !== (data.hookPack ?? '');
  }, [bindingsQuery.data, selectedHookPack, supportModel]);

  if (bindingsQuery.isLoading) {
    return <InlineStatus icon="Refresh">{uiText('hooks.agentBindings.loading')}</InlineStatus>;
  }

  if (!bindingsQuery.data) {
    return (
      <EmptyState
        icon="Zap"
        density="panel"
        title={uiText('hooks.agentBindings.missingAgentMd')}
        description={`Não foi possível localizar o arquivo AGENT.md para o agente "${agentName}".`}
      />
    );
  }

  const handleSave = async () => {
    setStatus(null);
    setError(null);
    try {
      await saveBindings.mutateAsync({
        projectId,
        agentName,
        hookPack: selectedHookPack.trim() || null,
        supportModel: supportModel.trim() || null,
      });
      await bindingsQuery.refetch();
      setStatus('Pacote de hooks salvo em AGENT.md.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <div className={editorialStyles.stack}>
      <EditorialPanel
        eyebrow={bindingsQuery.data.agentPath}
        title={uiText('hooks.agentBindings.packTitle')}
        description={uiText('hooks.agentBindings.packDescription')}
        actions={
          <Button size="sm" variant="primary" disabled={saveBindings.isPending || !isDirty} onClick={() => void handleSave()}>
            {saveBindings.isPending ? 'Salvando...' : 'Salvar AGENT.md'}
          </Button>
        }
      >
        {error ? (
          <InlineStatus tone="error" role="alert">
            {error}
          </InlineStatus>
        ) : null}
        {status ? (
          <InlineStatus tone="success" role="status">
            {status}
          </InlineStatus>
        ) : null}

        <div className={editorialStyles.grid2}>
          <FormSelect
            label={uiText('hooks.agentBindings.packFieldLabel')}
            aria-label={uiText('hooks.agentBindings.packFieldAria')}
            value={selectedHookPack}
            onChange={(event) => {
              setSelectedHookPack(event.target.value);
              setStatus(null);
            }}
          >
            <option value="">{uiText('hooks.agentBindings.noPackSelected')}</option>
            {availablePacks.map((pack) => (
              <option key={pack.slug} value={pack.slug}>
                {String(pack.definition.name ?? pack.slug)} ({pack.scope === 'project' ? 'Projeto' : 'Global'}) — {pack.hooks.length}{' '}
                {pack.hooks.length === 1 ? 'hook' : 'hooks'}
              </option>
            ))}
            {selectedHookPack && !activePack ? (
              <option value={selectedHookPack}>
                {selectedHookPack} {uiText('hooks.agentBindings.notFoundParen')}
              </option>
            ) : null}
          </FormSelect>

          <FormField
            label={uiText('hooks.agentBindings.supportModelLabel')}
            aria-label={uiText('hooks.agentBindings.supportModelAria')}
            placeholder={uiText('hooks.agentBindings.supportModelPlaceholder')}
            helperText="Override opcional de tiers.system1 disponibilizado em ctx.supportModel."
            value={supportModel}
            onChange={(event) => {
              setSupportModel(event.target.value);
              setStatus(null);
            }}
          />
        </div>
      </EditorialPanel>

      {activePack ? (
        <EditorialPanel
          eyebrow={activePack.relativePath}
          title={String(activePack.definition.name ?? activePack.slug)}
          description={String(activePack.definition.description ?? '') || 'Hooks ativos neste pacote.'}
          badge={<Chip tone={activePack.scope === 'project' ? 'ok' : 'accent'}>{activePack.scope === 'project' ? 'Projeto' : '~/.agents'}</Chip>}
          actions={
            projectId ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  navigate(`/projects/${projectId}/harness/resources/hooks/${encodeURIComponent(encodeHookPackId(activePack.scope, activePack.slug))}/hooks`)
                }
              >
                <Icon name="Pencil" size="sm" /> {uiText('hooks.agentBindings.editPackInHooks')}
              </Button>
            ) : undefined
          }
          flush
        >
          {activePack.hooks.length === 0 ? (
            <div style={{ padding: 16 }}>
              <InlineStatus compact>{uiText('hooks.agentBindings.packHasNoHooks')}</InlineStatus>
            </div>
          ) : (
            <div className={editorialStyles.rowList}>
              {activePack.hooks.map((hook) => {
                const hookDef = hook.definition;
                const enabled = hookDef.enabled !== false;
                return (
                  <div key={hook.slug} className={editorialStyles.rowItem}>
                    <div className={editorialStyles.rowItemText}>
                      <div className={editorialStyles.panelTitleRow}>
                        <span className={editorialStyles.rowItemTitle}>{String(hookDef.name ?? hook.slug)}</span>
                        <Chip className="lk-mono" tone="accent">
                          {hook.event}
                        </Chip>
                        {!enabled ? <Chip tone="run">{uiText('hooks.agentBindings.offBadge')}</Chip> : null}
                      </div>
                      <Text as="span" size={12} tone="muted">
                        {String(hookDef.description ?? '') || hook.relativePath}
                      </Text>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </EditorialPanel>
      ) : selectedHookPack ? (
        <InlineStatus tone="warning">
          {uiText('hooks.agentBindings.missingPackPrefix')} <code>{selectedHookPack}</code> {uiText('hooks.agentBindings.referencedIn')}{' '}
          <code>{'AGENT.md'}</code> {uiText('hooks.agentBindings.wasNotFoundIn')} <code>{'.agents/hooks/'}</code> {uiText('hooks.agentBindings.norIn')}{' '}
          <code>{'~/.agents/hooks/'}</code>.
        </InlineStatus>
      ) : null}
    </div>
  );
}
