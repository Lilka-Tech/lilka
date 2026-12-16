import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { EditorialListItem } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid } from '@/client/lilka/components/ui/layout';
import { encodeHookPackId, HookPackEditorShell } from '@/client/lilka/features/hooks/HookPackEditorShell';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { HarnessMasterDetail } from '../components/HarnessMasterDetail';
import type { HarnessResourceRouteProps, HarnessToast } from '../HarnessLayout';

const NOOP_TOAST: HarnessToast = {
  showSuccess: () => undefined,
  showInfo: () => undefined,
  showError: () => undefined,
};

function toSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Unified master-detail Hook Packs surface inside Harness Resources.
 * Lists global (`~/.agents/hooks/<pack>/`) and project (`.agents/hooks/<pack>/`)
 * hook packs on the left and edits the selected pack and its TS hooks on the right.
 */
export function HarnessHooksContent({
  projectId,
  resourceId = null,
  editorSection = null,
  onSelectResource,
  onEditorSectionChange,
  toast = NOOP_TOAST,
}: { projectId: string } & Partial<HarnessResourceRouteProps>) {
  const utils = trpc.useUtils();
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const [localSection, setLocalSection] = useState<string>('hooks');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'user' | 'project'>('all');
  const [search, setSearch] = useState('');
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [newPackName, setNewPackName] = useState('');
  const [newPackSlug, setNewPackSlug] = useState('');
  const [newPackDescription, setNewPackDescription] = useState('');
  const [newPackScope, setNewPackScope] = useState<'project' | 'user'>('project');

  const activeId = onSelectResource ? resourceId : localSelectedId;
  const activeSection = (onEditorSectionChange ? editorSection : localSection) ?? 'hooks';

  const selectPack = (id: string | null, section?: string) => {
    if (onSelectResource) {
      onSelectResource(id, section ?? 'hooks');
    } else {
      setLocalSelectedId(id);
      if (section) setLocalSection(section);
    }
  };

  const changeSection = (nextSection: string) => {
    if (onEditorSectionChange) {
      onEditorSectionChange(nextSection);
    } else {
      setLocalSection(nextSection);
    }
  };

  const packsQuery = trpc.hookConfigurationRouter.listDotAgentsHookPacks.useQuery({ projectId: projectId || null }, { staleTime: 10_000 });

  const createPack = trpc.hookConfigurationRouter.createDotAgentsHookPack.useMutation({
    onSuccess: (created) => {
      void utils.hookConfigurationRouter.listDotAgentsHookPacks.invalidate();
      setShowCreateDialog(false);
      setNewPackName('');
      setNewPackSlug('');
      setNewPackDescription('');
      selectPack(encodeHookPackId(created.scope, created.slug), 'hooks');
      toast.showSuccess(`Pacote de hooks "${created.slug}" criado.`);
    },
    onError: (err) => toast.showError(err.message),
  });

  const allPacks = packsQuery.data?.packs ?? [];
  const filteredPacks = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allPacks
      .filter((pack) => {
        if (scopeFilter !== 'all' && pack.scope !== scopeFilter) return false;
        if (!term) return true;
        const def = pack.definition;
        const hay =
          `${pack.slug} ${String(def.name ?? '')} ${String(def.description ?? '')} ${pack.hooks.map((h) => `${h.slug} ${h.event}`).join(' ')}`.toLowerCase();
        return hay.includes(term);
      })
      .sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1;
        return String(a.definition.name ?? a.slug).localeCompare(String(b.definition.name ?? b.slug));
      });
  }, [allPacks, scopeFilter, search]);

  const resolvedSlug = (newPackSlug.trim() || toSlug(newPackName)).trim();

  const handleCreateSubmit = () => {
    if (!resolvedSlug || createPack.isPending) return;
    createPack.mutate({
      scope: newPackScope,
      projectId: newPackScope === 'project' ? projectId : null,
      packSlug: resolvedSlug,
      name: newPackName.trim() || resolvedSlug,
      description: newPackDescription.trim(),
    });
  };

  const listContent = packsQuery.isLoading ? (
    <div style={{ padding: 10 }}>
      <InlineStatus icon="Refresh" compact>
        {uiText('harness.hooks.loadingPacks')}
      </InlineStatus>
    </div>
  ) : packsQuery.isError ? (
    <EmptyState
      icon="X"
      title={uiText('connectors.error.8dba36')}
      description={packsQuery.error?.message}
      density="fill"
      tone="error"
      actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void packsQuery.refetch() }]}
    />
  ) : filteredPacks.length === 0 ? (
    <EmptyState
      icon="Zap"
      title={search ? uiText('code.no.results.44deb7') : 'Nenhum pacote de hooks encontrado'}
      description={
        search ? uiText('components.adjust.your.search.70fbbd') : 'Crie um pacote de hooks para agrupar hooks TypeScript e atribuí-lo a cada agente do projeto.'
      }
      density="fill"
    />
  ) : (
    <>
      {filteredPacks.map((pack) => {
        const id = encodeHookPackId(pack.scope, pack.slug);
        const def = pack.definition;
        const enabled = def.enabled !== false;
        const events = Array.isArray(def.events) ? def.events.length : 0;
        const metaParts = [
          `${pack.hooks.length} ${pack.hooks.length === 1 ? 'hook' : 'hooks'}`,
          events > 0 ? `${events} ${events === 1 ? 'evento' : 'eventos'}` : null,
          pack.overridesGlobal ? 'override' : null,
          !enabled ? 'desativado' : null,
        ].filter(Boolean);
        return (
          <EditorialListItem
            key={id}
            active={activeId === id}
            title={String(def.name ?? pack.slug)}
            meta={metaParts.join(' · ')}
            right={<Chip tone={pack.scope === 'project' ? 'ok' : 'accent'}>{pack.scope === 'project' ? 'Projeto' : '~/.agents'}</Chip>}
            onClick={() => selectPack(id)}
          />
        );
      })}
    </>
  );

  const detailContent = activeId ? (
    <HookPackEditorShell
      packId={activeId}
      section={activeSection}
      onSectionChange={changeSection}
      onSelectPack={(nextId) => selectPack(nextId)}
      projectId={projectId}
      toast={toast}
    />
  ) : (
    <EmptyState
      icon="Zap"
      density="fill"
      title={uiText('harness.hooks.packsTitle')}
      description={uiText('harness.hooks.packsEmptyDescription')}
      actions={[{ label: 'Novo pacote de hooks', variant: 'primary', onClick: () => setShowCreateDialog(true) }]}
    />
  );

  return (
    <>
      <HarnessMasterDetail
        listTitle={uiText('hooks.dotagents.title')}
        count={filteredPacks.length}
        headerActions={
          <Button size="sm" variant="primary" onClick={() => setShowCreateDialog(true)}>
            <Icon name="Plus" size="sm" /> {uiText('ui.new.b73f28')}
          </Button>
        }
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar pacotes ou eventos..."
        searchAriaLabel="Buscar pacotes de hooks"
        filterSlot={
          <FormSelect
            aria-label={uiText('harness.hooks.filterScopeAria')}
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'all' | 'user' | 'project')}
          >
            <option value="all">{uiText('harness.common.allScopes', { count: allPacks.length })}</option>
            <option value="user">{uiText('harness.hooks.globalScopeChip')}</option>
            <option value="project">{uiText('harness.hooks.projectScopeChip')}</option>
          </FormSelect>
        }
        listAriaLabel="Lista de pacotes de hooks"
        listContent={listContent}
        detailContent={detailContent}
        hasSelection={Boolean(activeId)}
        selectedId={activeId}
        onClearSelection={() => selectPack(null)}
        switcherOptions={filteredPacks.map((pack) => ({
          id: encodeHookPackId(pack.scope, pack.slug),
          label: String(pack.definition.name ?? pack.slug),
        }))}
        onSwitchSelection={(id) => selectPack(id)}
      />

      <Dialog
        open={showCreateDialog}
        onClose={() => setShowCreateDialog(false)}
        pending={createPack.isPending}
        size="sm"
        title={uiText('harness.hooks.newPackTitle')}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setShowCreateDialog(false)} disabled={createPack.isPending}>
              {uiText('components.cancel.c111e0')}
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreateSubmit} disabled={!resolvedSlug || createPack.isPending}>
              {createPack.isPending ? uiText('components.creating.64356c') : 'Criar pacote'}
            </Button>
          </>
        }
      >
        <Grid gap={12}>
          <FormSelect label={uiText('operational.scope')} value={newPackScope} onChange={(event) => setNewPackScope(event.target.value as 'project' | 'user')}>
            <option value="project">{uiText('harness.hooks.projectScopeOption')}</option>
            <option value="user">{uiText('harness.hooks.globalScopeOption')}</option>
          </FormSelect>
          <FormField
            label={uiText('account.name.13030d')}
            placeholder={uiText('harness.hooks.packNamePlaceholder')}
            value={newPackName}
            onChange={(event) => setNewPackName(event.target.value)}
            autoComplete="off"
          />
          <FormField
            label={uiText('harness.hooks.folderSlugLabel')}
            placeholder={uiText('harness.hooks.folderSlugPlaceholder')}
            value={newPackSlug}
            onChange={(event) => setNewPackSlug(event.target.value)}
            helperText={resolvedSlug ? `.agents/hooks/${resolvedSlug}/index.ts` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <FormField
            label={uiText('components.description.469768')}
            placeholder={uiText('harness.hooks.packDescriptionPlaceholder')}
            value={newPackDescription}
            onChange={(event) => setNewPackDescription(event.target.value)}
            autoComplete="off"
          />
          {createPack.error ? <InlineStatus tone="error">{createPack.error.message}</InlineStatus> : null}
        </Grid>
      </Dialog>
    </>
  );
}
