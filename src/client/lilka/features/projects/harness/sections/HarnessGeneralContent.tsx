import { type CSSProperties, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { FolderPickerDialog } from '@/client/lilka/components/molecules/FolderPickerDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { RecordingsTtlSelect } from '@/client/lilka/components/molecules/RecordingsTtlSelect/RecordingsTtlSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EditorialBadge, EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { type RecordingTtlValue, recordingsTtlFromDays, recordingsTtlToDays } from '@/client/lilka/lib/recordingsTtl';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

type FormSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const AUTO_SAVE_DELAY_MS = 800;
const compactButtonStyle: CSSProperties = { minHeight: 34, height: 34 };

type HarnessGeneralContentProps = {
  headerActionsTarget?: HTMLElement | null;
};

/**
 * Inner content for the General harness section.
 * Organized into 3 editorial panels:
 * 1. Identity & Workspace
 * 2. Agent Control Folder (.agents) & Subprojects (memory + skills only)
 * 3. Danger Zone
 */
export function HarnessGeneralContent({ headerActionsTarget = null }: HarnessGeneralContentProps) {
  const utils = trpc.useUtils();
  const navigate = useNavigate();
  const { projectId, project, refetch } = useActiveProject();
  const fieldPrefix = `proj-config-${useId().replace(/:/g, '')}`;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [recordingsTtl, setRecordingsTtl] = useState<RecordingTtlValue>({ kind: 'never' });
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [orphanedHarnessPath, setOrphanedHarnessPath] = useState<string | null>(null);
  const [preservedHarnessPath, setPreservedHarnessPath] = useState<string | null>(null);
  const [formHydrated, setFormHydrated] = useState(false);
  const [newSubprojectName, setNewSubprojectName] = useState('');
  const [newSubprojectRelPath, setNewSubprojectRelPath] = useState('');
  const [subprojectError, setSubprojectError] = useState<string | null>(null);

  const isDirty = Boolean(
    formHydrated &&
      project &&
      (name.trim() !== (project.name ?? '') ||
        description.trim() !== (project.description ?? '') ||
        localFolderPath.trim() !== (project.localFolderPath ?? '') ||
        recordingsTtlToDays(recordingsTtl) !== (project.recordingsTtlDays ?? null)),
  );

  const updateMutation = trpc.projectRouter.updateProject.useMutation({
    onSuccess: async (updated) => {
      setOrphanedHarnessPath(updated?.orphanedHarnessPath ?? null);
      setSubprojectError(null);
      await Promise.all([
        refetch(),
        utils.harnessRouter.status.invalidate({ id: projectId }),
        utils.projectRouter?.listProjectFolderCandidates?.invalidate?.({ id: projectId }),
      ]);
      setLastSavedAt(Date.now());
    },
    onError: (err) => {
      setSubprojectError(err.message);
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
    setFormHydrated(true);
  }, [project]);

  useEffect(() => {
    if (!project?.id) return;
    resetUpdateMutation();
    setSubprojectError(null);
  }, [project, resetUpdateMutation]);

  const deleteMutation = trpc.projectRouter.deleteProject.useMutation({
    onSuccess: async () => {
      await utils.projectRouter.queryProjects.invalidate();
      navigate('/projects');
    },
  });

  const harnessStatus = trpc.harnessRouter.status.useQuery(
    { id: projectId },
    { enabled: Boolean(projectId && (project?.localFolderPath || project?.harnessRepositoryPath)) },
  );
  const folderCandidatesQuery = trpc.projectRouter.listProjectFolderCandidates?.useQuery?.(
    { id: projectId },
    { enabled: Boolean(projectId && project?.localFolderPath && project?.workspaceKind !== 'home') },
  );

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
      await Promise.all([harnessStatus.refetch(), utils.projectRouter?.listProjectFolderCandidates?.invalidate?.({ id: projectId })]);
      refetch();
    },
  });

  useEffect(() => {
    setHarnessRepoPath(project?.harnessRepositoryPath ?? '');
  }, [project?.harnessRepositoryPath]);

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
      recordingsTtlToDays(recordingsTtl) === (project.recordingsTtlDays ?? null)
    ) {
      return;
    }

    const trimmedFolderPath = localFolderPath.trim();
    const folderPathChanged = trimmedFolderPath !== (project.localFolderPath ?? '').trim();
    if (folderPathChanged && !trimmedFolderPath) return;
    updateProject({
      id: projectId,
      name: name.trim() || undefined,
      emoji: null,
      description: description.trim() || null,
      ...(folderPathChanged ? { localFolderPath: trimmedFolderPath || null } : {}),
      recordingsTtlDays: recordingsTtlToDays(recordingsTtl),
    });
  }, [formHydrated, projectId, project, name, description, localFolderPath, recordingsTtl, isUpdatePending, updateProject]);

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
  const registeredSubprojects = project.subprojects ?? [];
  const folderCandidates = folderCandidatesQuery?.data ?? [];
  const discoveredUnregisteredSubprojects = folderCandidates.filter((c) => c.hasDotAgents && !c.isRegisteredSubproject && !c.isControlFolder);

  const handleAddSubproject = (nameInput: string, relPathInput: string) => {
    const cleanRel = relPathInput
      .trim()
      .replaceAll('\\', '/')
      .replace(/^\.\//, '')
      .replace(/^\/+|\/+$/g, '');
    if (!cleanRel) return;
    setSubprojectError(null);
    const label = nameInput.trim() || cleanRel.split('/').pop() || cleanRel;
    const next = [...registeredSubprojects.filter((s) => s.relativePath !== cleanRel), { name: label, relativePath: cleanRel }];
    updateProject({ id: projectId, subprojects: next });
    setNewSubprojectName('');
    setNewSubprojectRelPath('');
  };

  const handleRemoveSubproject = (relativePath: string) => {
    setSubprojectError(null);
    const next = registeredSubprojects.filter((s) => s.relativePath !== relativePath);
    updateProject({ id: projectId, subprojects: next });
  };

  const localFolderHelper =
    project.workspaceKind === 'repository_container'
      ? uiText('projects.logical.workspace.with.repository.repositories.each.chat.or.1832f8', { value0: project.gitRepositories.length })
      : project.workspaceKind === 'plain_folder'
        ? uiText('projects.plain.folder.workspace.no.git.features.a7f3c2')
        : uiText('components.select.a.git.repository.root.or.a.folder.whose.57d779');

  return (
    <div className={editorialStyles.stack}>
      {headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}

      {/* Panel 1: Identity & Workspace */}
      <EditorialPanel
        eyebrow="Projeto"
        title={uiText('harness.general.identity.title')}
        description={uiText('harness.general.identity.description')}
        badge={
          <EditorialBadge tone={isHomeProject ? 'accent' : 'neutral'}>
            {isHomeProject ? 'Home (~/.agents)' : project.workspaceKind === 'repository_container' ? 'Multi-repo' : 'Workspace local'}
          </EditorialBadge>
        }
      >
        <div className={editorialStyles.grid2}>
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
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <FormField
              id={`${fieldPrefix}-localFolderPath`}
              label={uiText('components.local.folder.d596fa')}
              placeholder={uiText('projects.e.g.projects.myapp.b73888')}
              value={localFolderPath}
              helperText={localFolderHelper}
              onChange={(e) => {
                clearSaveError();
                setLocalFolderPath(e.target.value);
              }}
            />
          </div>
          <Button
            type="button"
            variant="default"
            size="sm"
            iconOnly
            style={{ ...compactButtonStyle, width: 34, marginBottom: 22 }}
            onClick={() => setFolderPickerOpen(true)}
            aria-label={uiText('components.choose.folder.7753c1')}
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </div>

        <div style={{ display: 'grid', gap: 6 }}>
          <label htmlFor={`${fieldPrefix}-description`} style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>
            {uiText('components.description.469768')}
          </label>
          <textarea
            id={`${fieldPrefix}-description`}
            className={editorialStyles.textarea}
            placeholder={uiText('projects.what.does.this.project.bring.together.c3caa6')}
            value={description}
            onChange={(e) => {
              clearSaveError();
              setDescription(e.target.value);
            }}
            maxLength={500}
            rows={3}
          />
          <p style={{ margin: 0, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{uiText('projects.optional.up.to.500.characters.4a8b1e')}</p>
        </div>

        {saveStatus === 'error' ? (
          <InlineStatus tone="error" compact role="alert">
            {updateMutation.error?.message ?? uiText('projects.could.not.save.changes.f2ac73')}
          </InlineStatus>
        ) : null}
      </EditorialPanel>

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
        initialPath={harnessRepoPath || localFolderPath || undefined}
        onSelect={(path) => {
          setHarnessRepoPath(path);
          setHarnessRepoPickerOpen(false);
        }}
        onCancel={() => setHarnessRepoPickerOpen(false)}
      />

      {/* Panel 2: Control Folder (.agents) & Subprojects */}
      {!isHomeProject ? (
        <EditorialPanel
          eyebrow="DotAgents"
          title={uiText('harness.general.controlFolder.title')}
          description={uiText('harness.general.controlFolder.description')}
          badge={
            <EditorialBadge tone={project.harnessRepositoryPath ? 'ok' : 'neutral'}>
              {project.harnessRepositoryPath ? 'Pasta dedicada' : 'Padrão (.agents)'}
            </EditorialBadge>
          }
        >
          <Toggle
            on={project.harnessSharingEnabled}
            disabled={setSharing.isPending || ensureSharingFromDisk.isPending}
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
            <div
              className={editorialStyles.scopePath}
              style={{ padding: '7px 10px', borderRadius: 'var(--lk-r-sm)', background: 'var(--lk-bg)', border: '1px solid var(--lk-border-soft)' }}
            >
              {harnessStatus.data.harnessMode === 'dedicated' ? 'Pasta de Controle: ' : `${uiText('projects.harness.embedded.in.project.9311fe')}: `}
              {harnessStatus.data.harnessPath}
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
              {uiText('projects.select.local.acp.connection.for.project')}
            </InlineStatus>
          ) : null}

          {harnessStatus.data?.error ? (
            <InlineStatus tone="error" compact role="alert">
              {harnessStatus.data.error}
            </InlineStatus>
          ) : null}

          <hr className={editorialStyles.divider} />

          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('harness.general.controlFolder.heading')}</div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>
              {uiText('harness.general.controlFolder.help.prefix')} <code>{uiText('paths.dotAgents')}</code>{' '}
              {uiText('harness.general.controlFolder.help.suffix')}
            </p>

            {folderCandidates.length > 0 ? (
              <FormSelect
                id={`${fieldPrefix}-control-folder-select`}
                label={uiText('harness.general.controlFolder.selectLabel')}
                value={folderCandidates.find((c) => c.absolutePath === harnessRepoPath.trim())?.absolutePath ?? ''}
                disabled={project.harnessSharingEnabled || setHarnessRepository.isPending}
                onChange={(event) => setHarnessRepoPath(event.target.value)}
              >
                <option value="">{uiText('harness.general.controlFolder.defaultOption')}</option>
                {folderCandidates.map((candidate) => (
                  <option key={candidate.absolutePath} value={candidate.absolutePath}>
                    {candidate.relativePath}
                    {candidate.isControlFolder ? ' (atual)' : ''}
                  </option>
                ))}
              </FormSelect>
            ) : null}

            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <FormField
                  id={`${fieldPrefix}-harness-repo`}
                  label={uiText('harness.general.controlFolder.pathLabel')}
                  value={harnessRepoPath}
                  placeholder={uiText('harness.general.controlFolder.pathPlaceholder')}
                  onChange={(event) => setHarnessRepoPath(event.target.value)}
                />
              </div>
              <Button size="sm" variant="default" style={compactButtonStyle} onClick={() => setHarnessRepoPickerOpen(true)}>
                {uiText('components.choose.dbbdb9')}
              </Button>
            </div>

            {project.harnessSharingEnabled ? (
              <InlineStatus tone="info" compact>
                {uiText('harness.general.controlFolder.sharingDisabled')}
              </InlineStatus>
            ) : null}

            {harnessRepoPath.trim() || project?.harnessRepositoryPath ? (
              <div className={editorialStyles.inlineActions}>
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
                    {uiText('harness.general.controlFolder.apply')}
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
                    {uiText('harness.general.controlFolder.useDefault')}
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

          {project.localFolderPath ? (
            <>
              <hr className={editorialStyles.divider} />
              <div style={{ display: 'grid', gap: 10 }}>
                <div className={editorialStyles.panelTitleRow} style={{ justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('harness.general.subprojects.title')}</span>
                  <EditorialBadge mono>{uiText('harness.general.subprojects.count', { count: registeredSubprojects.length })}</EditorialBadge>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>
                  {uiText('harness.general.subprojects.help.prefix')}
                  <code>{uiText('paths.agentsMd')}</code>, <code>{uiText('paths.domains')}</code>, <code>{uiText('paths.facts')}</code>,{' '}
                  <code>{uiText('paths.chronicles')}</code>, <code>{uiText('paths.work')}</code>
                  {uiText('harness.general.subprojects.help.andSkills')} <code>{uiText('paths.skills')}</code> {uiText('harness.general.subprojects.help.in')}{' '}
                  <code>{uiText('paths.subprojectAgents')}</code>
                  {uiText('harness.general.subprojects.help.trailing')}
                </p>

                {registeredSubprojects.length > 0 ? (
                  <div className={editorialStyles.rowList} style={{ border: '1px solid var(--lk-border-soft)', borderRadius: 'var(--lk-r-md)' }}>
                    {registeredSubprojects.map((sub) => (
                      <div key={sub.relativePath} className={editorialStyles.rowItem}>
                        <div className={editorialStyles.rowItemText}>
                          <span className={editorialStyles.rowItemTitle}>{sub.name}</span>
                          <span className={editorialStyles.rowItemMono}>{`${sub.relativePath}/.agents`}</span>
                        </div>
                        <Button size="sm" variant="ghost" disabled={updateMutation.isPending} onClick={() => handleRemoveSubproject(sub.relativePath)}>
                          {uiText('common.remove')}
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('harness.general.subprojects.empty')}</div>
                )}

                {discoveredUnregisteredSubprojects.length > 0 ? (
                  <div style={{ display: 'grid', gap: 6 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('harness.general.subprojects.discovered')}</span>
                    <div className={editorialStyles.rowList} style={{ border: '1px solid var(--lk-border-soft)', borderRadius: 'var(--lk-r-md)' }}>
                      {discoveredUnregisteredSubprojects.map((candidate) => (
                        <div key={candidate.relativePath} className={editorialStyles.rowItem}>
                          <div className={editorialStyles.rowItemText}>
                            <span className={editorialStyles.rowItemTitle}>{candidate.name}</span>
                            <span className={editorialStyles.rowItemMono}>{`${candidate.relativePath}/.agents`}</span>
                          </div>
                          <Button
                            size="sm"
                            variant="default"
                            disabled={updateMutation.isPending}
                            onClick={() => handleAddSubproject(candidate.name, candidate.relativePath)}
                          >
                            {uiText('harness.general.subprojects.register')}
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                    <FormField
                      label={uiText('common.name')}
                      placeholder={uiText('harness.general.subprojects.namePlaceholder')}
                      value={newSubprojectName}
                      onChange={(e) => setNewSubprojectName(e.target.value)}
                    />
                  </div>
                  <div style={{ flex: '2 1 220px', minWidth: 0 }}>
                    <FormField
                      label={uiText('harness.general.subprojects.pathLabel')}
                      placeholder={uiText('harness.general.subprojects.pathPlaceholder')}
                      value={newSubprojectRelPath}
                      onChange={(e) => setNewSubprojectRelPath(e.target.value)}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="default"
                    style={compactButtonStyle}
                    disabled={updateMutation.isPending || !newSubprojectRelPath.trim()}
                    onClick={() => handleAddSubproject(newSubprojectName, newSubprojectRelPath)}
                  >
                    {uiText('harness.general.subprojects.add')}
                  </Button>
                </div>

                {subprojectError ? (
                  <InlineStatus tone="error" compact role="alert">
                    {subprojectError}
                  </InlineStatus>
                ) : null}
              </div>
            </>
          ) : null}
        </EditorialPanel>
      ) : null}

      {/* Panel 3: Danger Zone */}
      {!isHomeProject ? (
        <EditorialPanel
          eyebrow="Zona de Perigo"
          title={uiText('projects.delete.project.05e1fb')}
          description={uiText('projects.linked.resources.block.deletion.remove.them.through.their.own.35598f')}
          tone="danger"
          actions={
            <Button
              variant="default"
              size="sm"
              onClick={() => setConfirmDeleteOpen(true)}
              style={{ ...compactButtonStyle, color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}
            >
              {uiText('projects.delete.project.05e1fb')}
            </Button>
          }
        >
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('harness.general.danger.description')}</span>
        </EditorialPanel>
      ) : null}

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
    </div>
  );
}
