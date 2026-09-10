import { type CSSProperties, useCallback, useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { FolderPickerDialog } from '@/client/lilka/components/molecules/FolderPickerDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

type FormSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const fieldGroupStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  width: '100%',
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  display: 'block',
  maxWidth: '100%',
  fontSize: 12,
  fontWeight: 600,
  lineHeight: '20px',
  color: 'var(--lk-fg-2)',
  overflowWrap: 'anywhere',
};

const helperStyle: CSSProperties = {
  margin: 0,
  maxWidth: '65ch',
  fontSize: 11.5,
  lineHeight: '20px',
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

const inputStyle: CSSProperties = {
  minHeight: 0,
  minWidth: 0,
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  padding: '0 10px',
  fontSize: 12.5,
  lineHeight: '20px',
  color: 'var(--lk-fg)',
  outline: 'none',
  height: 34,
  width: '100%',
  boxSizing: 'border-box',
};

const folderRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
  paddingTop: 8,
  borderTop: '1px solid var(--lk-border)',
  marginTop: 4,
};

const footerHintStyle: CSSProperties = {
  flex: '1 1 180px',
  minWidth: 0,
};

const idleHintStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
};

const compactButtonStyle: CSSProperties = { minHeight: 32, height: 32 };

const dangerCardStyle: CSSProperties = {
  border: '1px solid color-mix(in oklab, var(--lk-err) 40%, var(--lk-border))',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const dangerRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  minWidth: 0,
};

const dangerSeparatorStyle: CSSProperties = {
  borderTop: '1px solid var(--lk-border)',
  marginTop: 12,
  paddingTop: 20,
};

const harnessGitCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const harnessStateCopy = {
  unconfigured: { label: uiText('projects.not.configured.585b0b'), tone: 'info' as const },
  valid: { label: uiText('projects.synced.with.git.4ab654'), tone: 'success' as const },
  dirty: { label: uiText('projects.local.git.changes.4a8edb'), tone: 'warning' as const },
  conflicted: { label: uiText('components.git.conflict.in.harness.bde1eb'), tone: 'error' as const },
  error: { label: uiText('projects.could.not.verify.harness.6d4170'), tone: 'error' as const },
  incompatible: { label: uiText('projects.incompatible.harness.3faa4d'), tone: 'error' as const },
  'pending-review': { label: uiText('projects.harness.awaiting.setup.54046c'), tone: 'warning' as const },
} as const;

/**
 * Inner content for the General harness section.
 * Combines project config and danger zone — HarnessContentShell provides the outer card/header.
 */
export function HarnessGeneralContent() {
  const utils = trpc.useUtils();
  const navigate = useNavigate();
  const { projectId, project, refetch } = useActiveProject();
  const fieldPrefix = `proj-config-${useId().replace(/:/g, '')}`;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [recordingsTtlDays, setRecordingsTtlDays] = useState('');
  const [useRtk, setUseRtk] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [orphanedHarnessPath, setOrphanedHarnessPath] = useState<string | null>(null);
  const [confirmSharingEnable, setConfirmSharingEnable] = useState(false);
  const [preservedHarnessPath, setPreservedHarnessPath] = useState<string | null>(null);

  useEffect(() => {
    if (!project) return;
    setName(project.name ?? '');
    setDescription(project.description ?? '');
    setLocalFolderPath(project.localFolderPath ?? '');
    setRecordingsTtlDays(project.recordingsTtlDays ? String(project.recordingsTtlDays) : '');
    setUseRtk(project.useRtk ?? false);
  }, [project]);

  const isDirty = Boolean(
    project &&
      (name.trim() !== (project.name ?? '') ||
        description.trim() !== (project.description ?? '') ||
        localFolderPath.trim() !== (project.localFolderPath ?? '') ||
        useRtk !== (project.useRtk ?? false) ||
        (recordingsTtlDays.trim() || null) !== (project.recordingsTtlDays ? String(project.recordingsTtlDays) : null)),
  );

  const updateMutation = trpc.projectRouter.updateProject.useMutation({
    onSuccess: async (updated) => {
      setOrphanedHarnessPath(updated?.orphanedHarnessPath ?? null);
      await Promise.all([refetch(), utils.harnessRouter.status.invalidate({ id: projectId })]);
      setLastSavedAt(Date.now());
    },
  });

  const deleteMutation = trpc.projectRouter.deleteProject.useMutation({
    onSuccess: async () => {
      // Drop the deleted project from the shared projects cache before leaving,
      // otherwise the list page renders it again from stale React Query data.
      await utils.projectRouter.queryProjects.invalidate();
      navigate('/projects');
    },
  });

  const harnessStatus = trpc.harnessRouter.status.useQuery(
    { id: projectId },
    { enabled: Boolean(projectId && (project?.localFolderPath || project?.harnessRepositoryPath)) },
  );
  const requiredAcps = harnessStatus.data?.reconciliation?.acpBindings ?? [];
  const hasUnboundAcp = requiredAcps.some((item) => !item.localId);
  const setSharing = trpc.harnessRouter.setSharing.useMutation({
    onSuccess: async (result) => {
      setConfirmSharingEnable(false);
      setPreservedHarnessPath(result.preservedHarnessPath ?? null);
      await harnessStatus.refetch();
      refetch();
    },
  });
  const reconcileHarness = trpc.harnessRouter.reconcile.useMutation({
    onSuccess: async () => {
      await utils.invalidate();
    },
  });
  const [harnessRepoPath, setHarnessRepoPath] = useState('');
  const [harnessRepoPickerOpen, setHarnessRepoPickerOpen] = useState(false);
  const setHarnessRepository = trpc.harnessRouter.setHarnessRepository.useMutation({
    onSuccess: async (result) => {
      setOrphanedHarnessPath(result.orphanedHarnessPath ?? null);
      await harnessStatus.refetch();
      refetch();
    },
  });

  useEffect(() => {
    setHarnessRepoPath(project?.harnessRepositoryPath ?? '');
  }, [project?.harnessRepositoryPath]);

  const saveStatus: FormSaveStatus = updateMutation.isPending
    ? 'saving'
    : updateMutation.isError
      ? 'error'
      : isDirty
        ? 'dirty'
        : lastSavedAt != null
          ? 'saved'
          : 'idle';

  const saveLabel =
    saveStatus === 'saving' ? uiText('common.saving') : saveStatus === 'saved' ? uiText('components.saved.d569ac') : uiText('console.save.changes.3bbd53');

  const canSave = isDirty && saveStatus !== 'saving';

  const handleSave = useCallback(() => {
    if (!projectId || !canSave) return;

    const trimmedTtl = recordingsTtlDays.trim();
    updateMutation.mutate({
      id: projectId,
      name: name.trim() || undefined,
      emoji: null,
      description: description.trim() || null,
      localFolderPath: localFolderPath.trim() || null,
      recordingsTtlDays: trimmedTtl ? Number.parseInt(trimmedTtl, 10) : null,
      useRtk,
    });
  }, [projectId, canSave, name, description, localFolderPath, recordingsTtlDays, useRtk, updateMutation]);

  const handleDelete = useCallback(() => {
    if (!projectId) return;
    deleteMutation.mutate({ id: projectId });
  }, [projectId, deleteMutation]);

  const clearSaveError = useCallback(() => {
    if (updateMutation.isError) updateMutation.reset();
  }, [updateMutation]);

  if (!project) return null;

  const isHomeProject = project.workspaceKind === 'home';

  return (
    <>
      {/* Config section */}
      <FormField
        id={`${fieldPrefix}-name`}
        label={uiText('components.project.name.2d2fe8')}
        placeholder={uiText('components.e.g.q3.planning.95a7a6')}
        value={name}
        onChange={(e) => {
          clearSaveError();
          setName(e.target.value);
        }}
        maxLength={100}
      />

      <div style={fieldGroupStyle}>
        <label htmlFor={`${fieldPrefix}-localFolderPath`}>
          <span style={labelStyle}>{uiText('components.local.folder.d596fa')}</span>
        </label>
        <div style={folderRowStyle}>
          <input
            id={`${fieldPrefix}-localFolderPath`}
            placeholder={uiText('projects.e.g.projects.myapp.b73888')}
            value={localFolderPath}
            onChange={(e) => {
              clearSaveError();
              setLocalFolderPath(e.target.value);
            }}
            style={{ ...inputStyle, flex: 1 }}
          />
          <Button
            type="button"
            variant="default"
            size="sm"
            iconOnly
            style={{ ...compactButtonStyle, width: 34 }}
            onClick={() => setFolderPickerOpen(true)}
            aria-label={uiText('components.choose.folder.7753c1')}
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </div>
        <p style={helperStyle}>
          {project.workspaceKind === 'repository_container'
            ? uiText('projects.logical.workspace.with.repository.repositories.each.chat.or.1832f8', { value0: project.gitRepositories.length })
            : uiText('components.select.a.git.repository.root.or.a.folder.whose.57d779')}
        </p>
      </div>

      <FolderPickerDialog
        isOpen={folderPickerOpen}
        initialPath={localFolderPath || undefined}
        onSelect={(path) => {
          clearSaveError();
          setLocalFolderPath(path);
          setFolderPickerOpen(false);
        }}
        onCancel={() => setFolderPickerOpen(false)}
      />

      <FolderPickerDialog
        isOpen={harnessRepoPickerOpen}
        initialPath={harnessRepoPath || undefined}
        onSelect={(path) => {
          setHarnessRepoPath(path);
          setHarnessRepoPickerOpen(false);
        }}
        onCancel={() => setHarnessRepoPickerOpen(false)}
      />

      <FormField
        id={`${fieldPrefix}-recordingsTtlDays`}
        label={uiText('components.recording.ttl.days.5d7fa1')}
        placeholder={uiText('components.e.g.30.a3fe5e')}
        type="number"
        value={recordingsTtlDays}
        onChange={(e) => {
          clearSaveError();
          setRecordingsTtlDays(e.target.value);
        }}
        helperText={uiText('projects.optional.number.of.days.to.keep.recordings.before.automatically.092f95')}
      />

      <Toggle
        on={useRtk}
        disabled={updateMutation.isPending}
        onChange={(next) => {
          clearSaveError();
          setUseRtk(next);
        }}
        label={uiText('projects.filter.terminal.output.with.rtk.08c78c')}
        helpText={uiText('projects.prefixes.run.shell.commands.with.rtk.to.reduce.the.45e387')}
        ariaLabel={uiText('projects.use.rtk.in.this.project.1ea8ff')}
      />

      <div style={fieldGroupStyle}>
        <label htmlFor={`${fieldPrefix}-description`}>
          <span style={labelStyle}>{uiText('components.description.469768')}</span>
        </label>
        <textarea
          id={`${fieldPrefix}-description`}
          placeholder={uiText('projects.what.does.this.project.bring.together.c3caa6')}
          value={description}
          onChange={(e) => {
            clearSaveError();
            setDescription(e.target.value);
          }}
          maxLength={500}
          rows={3}
          style={{
            ...inputStyle,
            height: 'auto',
            minHeight: 86,
            resize: 'none',
            padding: '8px 10px',
          }}
        />
        <p style={helperStyle}>{uiText('projects.optional.up.to.500.characters.4a8b1e')}</p>
      </div>

      <div style={footerStyle}>
        <div style={footerHintStyle}>
          {saveStatus === 'dirty' ? (
            <InlineStatus tone="warning" compact>
              {uiText('console.unsaved.changes.2dc981')}
            </InlineStatus>
          ) : null}
          {saveStatus === 'saving' ? <InlineStatus compact>{uiText('projects.saving.settings.6fa267')}</InlineStatus> : null}
          {saveStatus === 'saved' ? (
            <InlineStatus tone="success" compact>
              {uiText('projects.settings.saved.3e77e9')}
            </InlineStatus>
          ) : null}
          {saveStatus === 'error' ? (
            <InlineStatus tone="error" compact role="alert">
              {updateMutation.error?.message ?? uiText('projects.could.not.save.changes.f2ac73')}
            </InlineStatus>
          ) : null}
          {saveStatus === 'idle' ? <span style={idleHintStyle}>{uiText('projects.no.pending.changes.94a4e1')}</span> : null}
        </div>
        <Button
          variant={saveStatus === 'dirty' || saveStatus === 'error' ? 'accent' : 'default'}
          size="sm"
          onClick={handleSave}
          disabled={!canSave}
          leftIcon={saveStatus === 'saved' ? <Icon name="Check" size="sm" /> : undefined}
          style={compactButtonStyle}
        >
          {saveLabel}
        </Button>
      </div>

      {!isHomeProject && (
        <div style={harnessGitCardStyle}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>Harness Git-native</div>
              <p style={{ ...helperStyle, marginTop: 4 }}>
                {uiText('projects.agents.agencies.skills.and.collaboration.history.are.versioned.through.bb9086')} <code>.lilka/</code>{' '}
                {uiText('projects.inside.the.project.folder.or.in.a.dedicated.harness.ddc379')}
              </p>
            </div>
            {harnessStatus.data ? (
              <InlineStatus tone={harnessStateCopy[harnessStatus.data.state].tone} compact>
                {harnessStateCopy[harnessStatus.data.state].label}
              </InlineStatus>
            ) : null}
          </div>

          <Toggle
            on={project.harnessSharingEnabled}
            disabled={setSharing.isPending}
            onChange={(enabled) => {
              if (enabled) setConfirmSharingEnable(true);
              else setSharing.mutate({ projectId, enabled: false });
            }}
            label={uiText('projects.share.this.project.s.harness.b0df47')}
            helpText={uiText('projects.yes.keeps.portable.resources.in.git.no.stops.new.46d2bc')}
            ariaLabel={uiText('projects.share.this.project.s.harness.b0df47')}
          />

          {confirmSharingEnable ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
              <strong style={{ fontSize: 12.5 }}>{uiText('projects.confirm.sharing.4ab4b3')}</strong>
              <p style={helperStyle}>
                {uiText('projects.this.choice.authorizes.all.portable.resources.without.individual.review.3f60ee')}{' '}
                <code>{harnessStatus.data?.harnessPath}</code>
                {uiText('projects.the.snapshot.includes.agents.agencies.skills.commands.tools.mcps.1d97d1')} <code>.runtime</code>{' '}
                {uiText('projects.remain.local.no.commit.or.push.will.be.performed.d42f57')}
              </p>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button size="sm" variant="accent" onClick={() => setSharing.mutate({ projectId, enabled: true })} disabled={setSharing.isPending}>
                  {uiText('components.yes.share.a1868b')}
                </Button>
                <Button size="sm" variant="default" onClick={() => setConfirmSharingEnable(false)} disabled={setSharing.isPending}>
                  {uiText('projects.no.cancel.170f90')}
                </Button>
              </div>
            </div>
          ) : null}

          {preservedHarnessPath ? (
            <InlineStatus tone="warning" compact>
              {uiText('components.sharing.is.disabled.the.harness.remains.preserved.in.c97069')} <code>{preservedHarnessPath}</code>
              {uiText('projects.no.files.were.removed.or.moved.2888b3')}
            </InlineStatus>
          ) : null}

          {setSharing.isError ? (
            <InlineStatus tone="error" compact role="alert">
              {setSharing.error?.message ?? uiText('projects.could.not.change.harness.sharing.ba5288')}
            </InlineStatus>
          ) : null}

          <div style={fieldGroupStyle}>
            <label style={labelStyle} htmlFor={`${fieldPrefix}-harness-repo`}>
              {uiText('projects.dedicated.harness.repository.223c2f')}
            </label>
            <div style={folderRowStyle}>
              <input
                id={`${fieldPrefix}-harness-repo`}
                style={inputStyle}
                value={harnessRepoPath}
                placeholder={uiText('components.empty.harness.embedded.in.lilka.8bc03f')}
                onChange={(event) => setHarnessRepoPath(event.target.value)}
              />
              <Button size="sm" variant="default" style={compactButtonStyle} onClick={() => setHarnessRepoPickerOpen(true)}>
                {uiText('components.choose.dbbdb9')}
              </Button>
            </div>
            <p style={helperStyle}>
              {uiText('projects.point.to.a.separate.git.repository.to.share.the.f60048')} <code>.lilka/</code>.
            </p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Button
                size="sm"
                variant="accent"
                style={compactButtonStyle}
                disabled={project.harnessSharingEnabled || setHarnessRepository.isPending || harnessRepoPath.trim() === (project?.harnessRepositoryPath ?? '')}
                onClick={() => setHarnessRepository.mutate({ projectId, repositoryPath: harnessRepoPath.trim() || null })}
              >
                {harnessRepoPath.trim() ? uiText('projects.link.repository.16018c') : uiText('components.use.embedded.lilka.2e7a1c')}
              </Button>
              {project?.harnessRepositoryPath ? (
                <Button
                  size="sm"
                  variant="default"
                  style={compactButtonStyle}
                  disabled={project.harnessSharingEnabled || setHarnessRepository.isPending}
                  onClick={() => {
                    setHarnessRepoPath('');
                    setHarnessRepository.mutate({ projectId, repositoryPath: null });
                  }}
                >
                  {uiText('components.unlink.cfb7f1')}
                </Button>
              ) : null}
            </div>
            {setHarnessRepository.isError ? (
              <InlineStatus tone="error" compact role="alert">
                {setHarnessRepository.error?.message ?? uiText('projects.could.not.link.the.harness.repository.b12e5a')}
              </InlineStatus>
            ) : null}
            {orphanedHarnessPath ? (
              <InlineStatus tone="warning" compact>
                {uiText('projects.the.previous.harness.remains.on.disk.at.61a186')} <code>{orphanedHarnessPath}</code>{' '}
                {uiText('projects.and.is.no.longer.linked.to.this.project.remove.2a0da8')}
              </InlineStatus>
            ) : null}
          </div>

          {harnessStatus.data?.harnessPath ? (
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
              {harnessStatus.data.harnessMode === 'dedicated'
                ? uiText('components.dedicated.harness.root.920f7f')
                : uiText('projects.harness.embedded.in.project.9311fe')}
              : {harnessStatus.data.harnessPath}
            </div>
          ) : null}
          {harnessStatus.data?.manifestVersion ? (
            <InlineStatus tone="info" compact>
              {uiText('components.manifest.v.cdee33')}
              {harnessStatus.data.manifestVersion} · {Object.values(harnessStatus.data.resourceCounts ?? {}).reduce((total, count) => total + count, 0)}{' '}
              {uiText('components.declared.resources.ab62b9')}
            </InlineStatus>
          ) : null}

          {project?.harnessRepositoryPath && harnessStatus.data && !harnessStatus.data.configured ? (
            <InlineStatus tone="info" compact>
              {uiText('projects.the.dedicated.repository.does.not.yet.contain.a.harness.5c4e8e')}
            </InlineStatus>
          ) : null}

          {(harnessStatus.data?.changedPaths.length ?? 0) > 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-2)' }}>
              {harnessStatus.data?.changedPaths.length} {uiText('projects.changed.file.s.without.automatic.commit.or.push.56eaed')}
            </div>
          ) : null}

          {hasUnboundAcp ? (
            <InlineStatus tone="warning" compact>
              {uiText('projects.configure.acp.backends.in.profile.your.selection.applies.across.6fb3f5')}
              <Button variant="ghost" size="sm" onClick={() => navigate('/settings')}>
                {uiText('projects.open.profile.51eeda')}
              </Button>
            </InlineStatus>
          ) : null}

          {harnessStatus.data?.error || reconcileHarness.error ? (
            <InlineStatus tone="error" compact role="alert">
              {harnessStatus.data?.error ?? reconcileHarness.error?.message}
            </InlineStatus>
          ) : null}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {harnessStatus.data?.configured ? (
              <Button
                variant="default"
                size="sm"
                disabled={!project.harnessSharingEnabled || reconcileHarness.isPending || hasUnboundAcp}
                onClick={() => reconcileHarness.mutate({ projectId })}
              >
                {reconcileHarness.isPending ? uiText('components.validating.a82d53') : uiText('components.validate.and.reconcile.6d272b')}
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {/* Danger zone */}
      {!isHomeProject && (
        <div style={dangerSeparatorStyle}>
          <div style={dangerCardStyle}>
            <div style={dangerRowStyle}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('projects.delete.project.05e1fb')}</div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
                  {uiText('projects.linked.resources.block.deletion.remove.them.through.their.own.35598f')}
                </div>
              </div>
              <Button
                variant="default"
                size="sm"
                onClick={() => setConfirmDeleteOpen(true)}
                style={{ ...compactButtonStyle, color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}
              >
                {uiText('projects.delete.project.05e1fb')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        title={uiText('projects.delete.project.05e1fb')}
        message={uiText('projects.are.you.sure.you.want.to.delete.linked.fd793b', { value0: project.name })}
        confirmLabel={uiText('chat.delete.8e7c13')}
        cancelLabel={uiText('components.cancel.c111e0')}
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteMutation.error?.message ?? null}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}
