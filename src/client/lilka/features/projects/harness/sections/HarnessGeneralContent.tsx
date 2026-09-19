import { type CSSProperties, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { FolderPickerDialog } from '@/client/lilka/components/molecules/FolderPickerDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { RecordingsTtlSelect } from '@/client/lilka/components/molecules/RecordingsTtlSelect/RecordingsTtlSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { BehaviorAgencyRunningIndicator } from '@/client/lilka/features/projects/harness/sections/BehaviorAgencyRunningIndicator';
import { HarnessDecisionBindings } from '@/client/lilka/features/projects/harness/sections/HarnessDecisionBindings';
import { SessionContextSection } from '@/client/lilka/features/projects/harness/sections/SessionContextSection';
import { personalSettingsPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { type RecordingTtlValue, recordingsTtlFromDays, recordingsTtlToDays } from '@/client/lilka/lib/recordingsTtl';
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

const compactButtonStyle: CSSProperties = { minHeight: 32, height: 32 };

const AUTO_SAVE_DELAY_MS = 800;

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

const advancedSectionStyle: CSSProperties = {
  borderTop: '1px solid var(--lk-border)',
  paddingTop: 12,
  marginTop: 4,
};

const advancedSummaryStyle: CSSProperties = {
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
  listStyle: 'none',
  userSelect: 'none',
};

type HarnessGeneralContentProps = {
  headerActionsTarget?: HTMLElement | null;
};

/**
 * Inner content for the General harness section.
 * Combines project config and danger zone — HarnessContentShell provides the outer card/header.
 */
export function HarnessGeneralContent({ headerActionsTarget = null }: HarnessGeneralContentProps) {
  const utils = trpc.useUtils();
  const navigate = useNavigate();
  const { projectId, project, refetch } = useActiveProject();
  const behaviorsQuery = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const memoryExtractionAgencyId = behaviorsQuery.data?.find((item) => item.key === 'memory-extraction')?.ownedAgencyId ?? null;
  const fieldPrefix = `proj-config-${useId().replace(/:/g, '')}`;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [recordingsTtl, setRecordingsTtl] = useState<RecordingTtlValue>({ kind: 'never' });
  const [useRtk, setUseRtk] = useState(false);
  const [injectMemoryContext, setInjectMemoryContext] = useState(true);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [orphanedHarnessPath, setOrphanedHarnessPath] = useState<string | null>(null);
  const [preservedHarnessPath, setPreservedHarnessPath] = useState<string | null>(null);
  const [formHydrated, setFormHydrated] = useState(false);

  const isDirty = Boolean(
    formHydrated &&
      project &&
      (name.trim() !== (project.name ?? '') ||
        description.trim() !== (project.description ?? '') ||
        localFolderPath.trim() !== (project.localFolderPath ?? '') ||
        useRtk !== (project.useRtk ?? false) ||
        injectMemoryContext !== (project.injectMemoryContext ?? true) ||
        recordingsTtlToDays(recordingsTtl) !== (project.recordingsTtlDays ?? null)),
  );

  const updateMutation = trpc.projectRouter.updateProject.useMutation({
    onSuccess: async (updated) => {
      setOrphanedHarnessPath(updated?.orphanedHarnessPath ?? null);
      await Promise.all([refetch(), utils.harnessRouter.status.invalidate({ id: projectId })]);
      setLastSavedAt(Date.now());
    },
  });
  const { mutate: updateProject, isPending: isUpdatePending, isError: isUpdateError, reset: resetUpdateMutation } = updateMutation;

  useEffect(() => {
    if (!project) {
      setFormHydrated(false);
      return;
    }
    setName(project.name ?? '');
    setDescription(project.description ?? '');
    setLocalFolderPath(project.localFolderPath ?? '');
    setRecordingsTtl(recordingsTtlFromDays(project.recordingsTtlDays));
    setUseRtk(project.useRtk ?? false);
    setInjectMemoryContext(project.injectMemoryContext ?? true);
    setFormHydrated(true);
  }, [project]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset mutation status when switching projects.
  useEffect(() => {
    if (!project?.id) return;
    resetUpdateMutation();
  }, [project, resetUpdateMutation]);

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
  const requiresPortableMigration =
    harnessStatus.data?.portable?.migrationState === 'required' || harnessStatus.data?.portable?.migrationState === 'incomplete';
  const portableMigrationPreview = trpc.harnessRouter.previewPortableMigration.useQuery(
    { projectId },
    { enabled: Boolean(projectId && requiresPortableMigration) },
  );
  const executePortableMigration = trpc.harnessRouter.executePortableMigration.useMutation({
    onSuccess: async () => {
      await harnessStatus.refetch();
      refetch();
    },
  });
  const requiredAcps = harnessStatus.data?.reconciliation?.acpBindings ?? [];
  const hasUnboundAcp = requiredAcps.some((item) => !item.localId);
  const setSharing = trpc.harnessRouter.setSharing.useMutation({
    onSuccess: async (result) => {
      setPreservedHarnessPath(result.preservedHarnessPath ?? null);
      await harnessStatus.refetch();
      refetch();
    },
  });
  const ensureSharingFromDisk = trpc.harnessRouter.ensureSharingFromDisk.useMutation({
    onSuccess: async () => {
      await harnessStatus.refetch();
      refetch();
    },
  });
  const { mutate: ensureSharingFromDiskMutate, isPending: isEnsureSharingPending } = ensureSharingFromDisk;
  const ensureSharingAttemptedRef = useRef<string | null>(null);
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: allow one disk adoption attempt per project.
  useEffect(() => {
    if (!projectId) return;
    ensureSharingAttemptedRef.current = null;
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !project || project.workspaceKind === 'home') return;
    if (!project.localFolderPath?.trim() && !project.harnessRepositoryPath?.trim()) return;
    if (project.harnessSharingEnabled || project.harnessAdoptionStatus === 'declined') return;
    if (ensureSharingAttemptedRef.current === projectId || isEnsureSharingPending) return;
    ensureSharingAttemptedRef.current = projectId;
    ensureSharingFromDiskMutate({ projectId });
  }, [projectId, project, isEnsureSharingPending, ensureSharingFromDiskMutate]);

  const saveStatus: FormSaveStatus = updateMutation.isPending
    ? 'saving'
    : updateMutation.isError
      ? 'error'
      : isDirty
        ? 'dirty'
        : lastSavedAt != null
          ? 'saved'
          : 'idle';

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveLabel =
    saveStatus === 'saving'
      ? uiText('common.saving')
      : saveStatus === 'dirty'
        ? uiText('console.save.changes.3bbd53')
        : saveStatus === 'error'
          ? uiText('console.try.saving.8df12b')
          : uiText('components.saved.d569ac');

  const flushSave = useCallback(() => {
    if (!projectId || !project || !formHydrated || isUpdatePending) return;
    if (
      name.trim() === (project.name ?? '') &&
      description.trim() === (project.description ?? '') &&
      localFolderPath.trim() === (project.localFolderPath ?? '') &&
      useRtk === (project.useRtk ?? false) &&
      injectMemoryContext === (project.injectMemoryContext ?? true) &&
      recordingsTtlToDays(recordingsTtl) === (project.recordingsTtlDays ?? null)
    ) {
      return;
    }

    const trimmedFolderPath = localFolderPath.trim();
    const folderPathChanged = trimmedFolderPath !== (project.localFolderPath ?? '').trim();
    // Never autosave clearing the workspace folder — that requires an explicit save after hydration.
    if (folderPathChanged && !trimmedFolderPath) return;
    updateProject({
      id: projectId,
      name: name.trim() || undefined,
      emoji: null,
      description: description.trim() || null,
      ...(folderPathChanged ? { localFolderPath: trimmedFolderPath || null } : {}),
      recordingsTtlDays: recordingsTtlToDays(recordingsTtl),
      useRtk,
      injectMemoryContext,
    });
  }, [formHydrated, projectId, project, name, description, localFolderPath, recordingsTtl, useRtk, injectMemoryContext, isUpdatePending, updateProject]);

  useEffect(() => {
    if (!isDirty) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      flushSave();
    }, AUTO_SAVE_DELAY_MS);
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [isDirty, flushSave]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  const handleDelete = useCallback(() => {
    if (!projectId) return;
    deleteMutation.mutate({ id: projectId });
  }, [projectId, deleteMutation]);

  const clearSaveError = useCallback(() => {
    if (isUpdateError) resetUpdateMutation();
  }, [isUpdateError, resetUpdateMutation]);

  const headerActions = useMemo(
    () => (
      <Button variant="ghost" size="sm" onClick={flushSave} disabled={saveStatus !== 'dirty' && saveStatus !== 'error'} style={{ height: 28, fontSize: 11 }}>
        <Icon name="Check" size="sm" />
        {saveLabel}
      </Button>
    ),
    [flushSave, saveLabel, saveStatus],
  );

  if (!project) return null;

  const isHomeProject = project.workspaceKind === 'home';

  return (
    <>
      {headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}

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

      <RecordingsTtlSelect
        id={`${fieldPrefix}-recordingsTtlDays`}
        label={uiText('projects.recording.retention.a1b2e0')}
        value={recordingsTtl}
        disabled={updateMutation.isPending}
        onChange={(next) => {
          clearSaveError();
          setRecordingsTtl(next);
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

      {saveStatus === 'error' ? (
        <InlineStatus tone="error" compact role="alert">
          {updateMutation.error?.message ?? uiText('projects.could.not.save.changes.f2ac73')}
        </InlineStatus>
      ) : null}

      {!isHomeProject && (
        <div style={harnessGitCardStyle}>
          {requiresPortableMigration ? (
            <InlineStatus tone={portableMigrationPreview.data?.canMigrate === false ? 'error' : 'warning'} compact>
              <div style={{ display: 'grid', gap: 8 }}>
                <span>{uiText('projects.portable.migration.required.83a0c2')}</span>
                {portableMigrationPreview.data ? (
                  <span>
                    <code>{portableMigrationPreview.data.sourceRoot}</code> → <code>{portableMigrationPreview.data.destinationRoot}</code>
                    {' · '}
                    {portableMigrationPreview.data.files} {uiText('projects.portable.migration.files.83a0c3')}
                  </span>
                ) : null}
                <Button
                  size="sm"
                  variant="accent"
                  style={compactButtonStyle}
                  disabled={!portableMigrationPreview.data?.canMigrate || executePortableMigration.isPending}
                  onClick={() => executePortableMigration.mutate({ projectId })}
                >
                  {executePortableMigration.isPending
                    ? uiText('projects.portable.migration.running.83a0c4')
                    : uiText('projects.portable.migration.action.83a0c5')}
                </Button>
                {executePortableMigration.error ? <span role="alert">{executePortableMigration.error.message}</span> : null}
              </div>
            </InlineStatus>
          ) : null}
          <Toggle
            on={project.harnessSharingEnabled}
            disabled={requiresPortableMigration || setSharing.isPending || ensureSharingFromDisk.isPending}
            onChange={(enabled) => setSharing.mutate({ projectId, enabled })}
            label={
              harnessStatus.data?.harnessMode === 'dedicated'
                ? uiText('projects.synchronize.harness.repository.83a0c1')
                : uiText('projects.share.this.project.s.harness.b0df47')
            }
            helpText={uiText('projects.yes.keeps.portable.resources.in.git.no.stops.new.46d2bc')}
            ariaLabel={
              harnessStatus.data?.harnessMode === 'dedicated'
                ? uiText('projects.synchronize.harness.repository.83a0c1')
                : uiText('projects.share.this.project.s.harness.b0df47')
            }
          />

          {ensureSharingFromDisk.isPending ? <InlineStatus compact>{uiText('components.validating.a82d53')}</InlineStatus> : null}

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

          {ensureSharingFromDisk.isError ? (
            <InlineStatus tone="error" compact role="alert">
              {ensureSharingFromDisk.error?.message ?? uiText('projects.could.not.verify.harness.6d4170')}
            </InlineStatus>
          ) : null}

          {harnessStatus.data?.harnessPath ? (
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
              {harnessStatus.data.harnessMode === 'dedicated'
                ? uiText('components.dedicated.harness.root.920f7f')
                : uiText('projects.harness.embedded.in.project.9311fe')}
              : <code>{harnessStatus.data.harnessPath}</code>
            </div>
          ) : null}

          {orphanedHarnessPath ? (
            <InlineStatus tone="warning" compact>
              {uiText('projects.the.previous.harness.remains.on.disk.at.61a186')} <code>{orphanedHarnessPath}</code>{' '}
              {uiText('projects.and.is.no.longer.linked.to.this.project.remove.2a0da8')}
            </InlineStatus>
          ) : null}

          {hasUnboundAcp ? (
            <InlineStatus tone="warning" compact>
              {uiText('projects.configure.acp.backends.in.profile.your.selection.applies.across.6fb3f5')}
              <Button variant="ghost" size="sm" onClick={() => navigate(personalSettingsPath('account'))}>
                {uiText('projects.open.profile.51eeda')}
              </Button>
            </InlineStatus>
          ) : null}

          {harnessStatus.data?.reconciliation?.decisionBindings?.length ? (
            <HarnessDecisionBindings
              key={projectId}
              projectId={projectId}
              requirements={harnessStatus.data.reconciliation.decisionBindings}
              onReconciled={async () => {
                await harnessStatus.refetch();
                await refetch();
              }}
            />
          ) : null}

          {harnessStatus.data?.error ? (
            <InlineStatus tone="error" compact role="alert">
              {harnessStatus.data.error}
            </InlineStatus>
          ) : null}

          <details style={advancedSectionStyle}>
            <summary style={advancedSummaryStyle}>{uiText('projects.dedicated.harness.repository.223c2f')}</summary>
            <div style={{ ...fieldGroupStyle, marginTop: 12 }}>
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
              {harnessRepoPath.trim() || project?.harnessRepositoryPath ? (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {harnessRepoPath.trim() ? (
                    <Button
                      size="sm"
                      variant="accent"
                      style={compactButtonStyle}
                      disabled={
                        project.harnessSharingEnabled || setHarnessRepository.isPending || harnessRepoPath.trim() === (project?.harnessRepositoryPath ?? '')
                      }
                      onClick={() => setHarnessRepository.mutate({ projectId, repositoryPath: harnessRepoPath.trim() })}
                    >
                      {uiText('projects.link.repository.16018c')}
                    </Button>
                  ) : null}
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
              ) : null}
              {setHarnessRepository.isError ? (
                <InlineStatus tone="error" compact role="alert">
                  {setHarnessRepository.error?.message ?? uiText('projects.could.not.link.the.harness.repository.b12e5a')}
                </InlineStatus>
              ) : null}
              {project?.harnessRepositoryPath && harnessStatus.data && !harnessStatus.data.configured ? (
                <InlineStatus tone="info" compact>
                  {uiText('projects.the.dedicated.repository.does.not.yet.contain.a.harness.5c4e8e')}
                </InlineStatus>
              ) : null}
            </div>
          </details>
        </div>
      )}

      {projectId ? (
        <div style={harnessGitCardStyle}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('projects.chat.context.a1c032')}</div>
              <p style={helperStyle}>{uiText('projects.chat.context.help.a1c033')}</p>
            </div>
            <Toggle
              on={injectMemoryContext}
              label={uiText('projects.inject.memory.context.a1c034')}
              helpText={uiText('projects.inject.memory.context.help.a1c035')}
              onChange={setInjectMemoryContext}
            />
            <BehaviorAgencyRunningIndicator agencyId={memoryExtractionAgencyId} label={uiText('projects.memory.extraction.running.label.a1c038')} />
          </div>
          <SessionContextSection projectId={projectId} />
        </div>
      ) : null}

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
