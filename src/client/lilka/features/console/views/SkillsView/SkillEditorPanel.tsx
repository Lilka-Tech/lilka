import { type CSSProperties, useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { SecretReferenceTextarea } from '@/client/lilka/components/molecules/SecretReferenceField/SecretReferenceTextarea';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { SkillFileResponse, SkillGroupResponse, SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import { buildScriptSkillFiles, type ScriptSkillDraft } from './script-skill-draft';

const labelStyle = consoleLabelStyle;
const sectionBodyStyle = consoleSectionBodyStyle;

const buildDefaultSkillToolYaml = (slug: string): string => `name: ${slug}
description: Execute scripts for ${slug}
scripts:
  - name: run
    script: scripts/run.sh
    runtime: bash
    description: Run skill script
    requires_approval: false
`;

const fileListStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 180,
  maxHeight: 'min(52vh, 520px)',
  overflowX: 'hidden',
  overflowY: 'auto',
};

const fileButtonBaseStyle: CSSProperties = {
  border: 0,
  borderBottom: '1px solid var(--lk-border)',
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11,
  lineHeight: 1.4,
  padding: '8px 10px',
  textAlign: 'left',
  width: '100%',
  overflowWrap: 'anywhere',
  whiteSpace: 'normal',
};

const fileEditorGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
  gap: 12,
  minHeight: 420,
  minWidth: 0,
};

export interface SkillEditorPanelProps {
  skill: SkillResponse | null;
  groups: SkillGroupResponse[];
  isCreating: boolean;
  onCreated: (id: string) => void;
  onDeleted: () => void;
  projectId?: string;
  bindToAgentId?: string;
}

export function SkillEditorPanel({ skill: summarySkill, groups, isCreating, onCreated, onDeleted, projectId, bindToAgentId }: SkillEditorPanelProps) {
  const utils = trpc.useUtils();
  const contentFieldId = useId();
  const fullSkillQuery = trpc.skillRouter.querySkillById.useQuery(
    { id: summarySkill?.id ?? '' },
    { enabled: Boolean(summarySkill?.metadataProjected) && !isCreating },
  );
  const skill = summarySkill?.metadataProjected ? (fullSkillQuery.data ?? null) : summarySkill;
  const [scriptDraft, setScriptDraft] = useState<ScriptSkillDraft>({
    enabled: false,
    name: 'run',
    runtime: 'sh',
    arguments: '',
    effects: '',
    content: 'printf "QA_MARKER\\n"\n',
  });
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SkillResponse | null>(null);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [filePath, setFilePath] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [newFilePath, setNewFilePath] = useState('');
  const [newFileContent, setNewFileContent] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [pendingDeleteFile, setPendingDeleteFile] = useState<SkillFileResponse | null>(null);
  const [toolYamlDraft, setToolYamlDraft] = useState('');
  const [toolYamlStatus, setToolYamlStatus] = useState<string | null>(null);
  const [toolYamlError, setToolYamlError] = useState<string | null>(null);

  const skillFilesQuery = trpc.skillRouter.querySkillFiles.useQuery({ skillId: skill?.id ?? '' }, { enabled: !!skill && !isCreating });
  const skillToolQuery = trpc.skillRouter.getSkillTool.useQuery({ skillId: skill?.id ?? '' }, { enabled: !!skill && !isCreating });
  const skillEnvDriftQuery = trpc.skillRouter.getSkillEnvDrift.useQuery({ skillId: skill?.id ?? '' }, { enabled: !!skill && !isCreating });
  const usagesQuery = trpc.skillRouter.querySkillUsages.useQuery({ skillId: pendingDelete?.id ?? '' }, { enabled: Boolean(pendingDelete) });

  const files = useMemo(() => [...(skillFilesQuery.data ?? [])].sort((left, right) => left.path.localeCompare(right.path)), [skillFilesQuery.data]);
  const activeFile = useMemo(() => files.find((file) => file.id === activeFileId) ?? null, [activeFileId, files]);

  const createSkill = trpc.skillRouter.createSkill.useMutation({
    onSuccess: (created) => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillRouter.querySkillCatalog.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      if (created) onCreated(created.id);
      setActiveFileId(null);
      setFormError(null);
      setStatusMessage(uiText('components.skill.created.196932'));
    },
    onError: (err) => setFormError(err.message || uiText('console.failed.to.create.the.skill.615ebe')),
  });

  const updateSkill = trpc.skillRouter.updateSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillRouter.querySkillCatalog.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setFormError(null);
      setStatusMessage(uiText('components.skill.saved.4a1aab'));
    },
    onError: (err) => setFormError(err.message || uiText('console.failed.to.update.the.skill.bae105')),
  });

  const deleteSkillMutation = trpc.skillRouter.deleteSkill.useMutation({
    onSuccess: () => {
      void utils.marketplaceCatalogRouter.listMarketplaceInstallations.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillRouter.querySkillCatalog.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setPendingDelete(null);
      setDeleteError(null);
      setStatusMessage(uiText('components.skill.removed.8d3e19'));
      onDeleted();
    },
    onError: (err) => setDeleteError(err.message || uiText('console.failed.to.remove.the.skill.71a37d')),
  });

  const createSkillFile = trpc.skillRouter.createSkillFile.useMutation({
    onSuccess: (file) => {
      void utils.skillRouter.querySkillFiles.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillRouter.querySkillCatalog.invalidate();
      setActiveFileId(file.id);
      setNewFilePath('');
      setNewFileContent('');
      setFileError(null);
    },
    onError: (err) => setFileError(err.message || uiText('console.failed.to.create.the.file.fbe1e2')),
  });

  const updateSkillFile = trpc.skillRouter.updateSkillFile.useMutation({
    onSuccess: (file) => {
      void utils.skillRouter.querySkillFiles.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillRouter.querySkillCatalog.invalidate();
      setActiveFileId(file.id);
      setFileError(null);
    },
    onError: (err) => setFileError(err.message || uiText('console.failed.to.save.the.file.8c058c')),
  });

  const deleteSkillFile = trpc.skillRouter.deleteSkillFileById.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkillFiles.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillRouter.querySkillCatalog.invalidate();
      setPendingDeleteFile(null);
      setActiveFileId(null);
      setFilePath('');
      setFileContent('');
      setFileError(null);
    },
    onError: (err) => setFileError(err.message || uiText('console.failed.to.remove.the.file.2bce60')),
  });

  const saveSkillTool = trpc.skillRouter.saveSkillTool.useMutation({
    onSuccess: () => {
      void utils.skillRouter.getSkillTool.invalidate();
      void utils.skillRouter.getSkillEnvDrift.invalidate();
      void utils.skillRouter.querySkillFiles.invalidate();
      setToolYamlError(null);
      setToolYamlStatus('tool.yaml saved without modifying SKILL.md.');
    },
    onError: (err) => {
      setToolYamlStatus(null);
      setToolYamlError(err.message || 'Failed to save tool.yaml');
    },
  });

  const deleteSkillTool = trpc.skillRouter.deleteSkillTool.useMutation({
    onSuccess: () => {
      void utils.skillRouter.getSkillTool.invalidate();
      void utils.skillRouter.querySkillFiles.invalidate();
      setToolYamlDraft('');
      setToolYamlError(null);
      setToolYamlStatus('tool.yaml removed.');
    },
    onError: (err) => {
      setToolYamlStatus(null);
      setToolYamlError(err.message || 'Failed to delete tool.yaml');
    },
  });

  // Sync form state from skill
  useEffect(() => {
    if (isCreating) {
      setName('');
      setDescription('');
      setGroupId('');
      setStatusMessage(null);
      return;
    }
    if (!skill) return;
    setName(skill.name);
    setDescription(skill.description);
    setGroupId(skill.groupId ?? '');
    setStatusMessage(null);
  }, [isCreating, skill]);

  // Sync tool.yaml state from query
  const activeSkillId = skill?.id;
  useEffect(() => {
    if (isCreating || !activeSkillId) {
      setToolYamlDraft('');
      setToolYamlStatus(null);
      setToolYamlError(null);
      return;
    }
    setToolYamlDraft(skillToolQuery.data?.rawYaml ?? '');
    setToolYamlStatus(null);
    setToolYamlError(null);
  }, [isCreating, activeSkillId, skillToolQuery.data?.rawYaml]);

  // Auto-select first file
  useEffect(() => {
    if (!skill || isCreating || skillFilesQuery.isFetching) return;
    if (activeFileId && files.some((file) => file.id === activeFileId)) return;
    setActiveFileId(files.find((file) => file.path === 'SKILL.md')?.id ?? files[0]?.id ?? null);
  }, [activeFileId, files, isCreating, skill, skillFilesQuery.isFetching]);

  // Sync active file content
  useEffect(() => {
    if (!activeFile) {
      setFilePath('');
      setFileContent('');
      return;
    }
    setFilePath(activeFile.path);
    setFileContent(activeFile.content);
  }, [activeFile]);

  const handleSubmit = () => {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    setFormError(null);
    setStatusMessage(null);
    if (!trimmedName) return setFormError(uiText('console.enter.a.skill.name.1e243f'));
    if (!trimmedDescription) return setFormError(uiText('console.enter.a.description.explaining.when.to.use.this.skill.db0857'));
    const payload = { name: trimmedName, description: trimmedDescription, groupId: groupId || undefined };
    if (isCreating) {
      if (!projectId) return setFormError('Select a project before creating a skill.');
      try {
        createSkill.mutate({ ...payload, projectId, bindToAgentId, files: buildScriptSkillFiles(scriptDraft, trimmedName, trimmedDescription) });
      } catch (error) {
        setFormError(error instanceof Error ? error.message : 'Invalid script draft');
      }
      return;
    }
    if (!skill) return;
    updateSkill.mutate({ id: skill.id, ...payload, groupId: groupId || null });
  };

  const handleCreateFile = () => {
    if (!skill) return;
    const path = newFilePath.trim();
    setFileError(null);
    if (!path) {
      setFileError(uiText('console.enter.the.file.path.abef81'));
      return;
    }
    createSkillFile.mutate({ skillId: skill.id, path, content: newFileContent });
  };

  const handleSaveFile = () => {
    if (!activeFile) return;
    const path = filePath.trim();
    setFileError(null);
    if (!path) {
      setFileError(uiText('console.enter.the.file.path.abef81'));
      return;
    }
    updateSkillFile.mutate({ id: activeFile.id, path, content: fileContent });
  };

  const handleSaveToolYaml = () => {
    if (!skill) return;
    const trimmed = toolYamlDraft.trim();
    setToolYamlError(null);
    setToolYamlStatus(null);
    if (!trimmed) {
      setToolYamlError('Enter valid YAML content for tool.yaml.');
      return;
    }
    saveSkillTool.mutate({ skillId: skill.id, rawYaml: toolYamlDraft });
  };

  if (summarySkill?.metadataProjected && !fullSkillQuery.data && !isCreating)
    return (
      <InlineStatus tone={fullSkillQuery.isError ? 'error' : 'info'}>
        {fullSkillQuery.isError ? fullSkillQuery.error.message : uiText('components.loading.9e0a40')}
      </InlineStatus>
    );
  return (
    <>
      {statusMessage && (
        <InlineStatus tone="success" compact>
          {statusMessage}
        </InlineStatus>
      )}

      <CollapsibleCard
        defaultExpanded
        title={isCreating ? uiText('console.new.skill.ea235e') : (skill?.name ?? 'Skill')}
        subtitle={uiText('console.name.and.description.84845c')}
      >
        <div style={sectionBodyStyle}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={labelStyle}>{uiText('account.name.13030d')}</span>
            <input aria-label={uiText('console.skill.name.21942a')} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={labelStyle}>{uiText('components.description.469768')}</span>
            <textarea
              rows={5}
              aria-label={uiText('console.skill.description.551844')}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              style={{ ...inputStyle, minHeight: 140, height: 'auto', resize: 'vertical', padding: '10px 12px', lineHeight: 1.5 }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={labelStyle}>{uiText('components.optional.group.46093d')}</span>
            <select className="lk-select lk-control-compact" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
              <option value="">{uiText('console.no.group.576edc')}</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </label>
          {formError && (
            <InlineStatus tone="error" compact>
              {formError}
            </InlineStatus>
          )}
          {isCreating && (
            <CollapsibleCard title={uiText('skill.script.wizard')}>
              <label>
                <input
                  type="checkbox"
                  checked={scriptDraft.enabled}
                  onChange={(event) => setScriptDraft((draft) => ({ ...draft, enabled: event.target.checked }))}
                />
                {uiText('skill.script.include')}
              </label>
              {scriptDraft.enabled && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <label>
                    {uiText('skill.script.name')}
                    <input
                      aria-label={uiText('skill.script.name')}
                      value={scriptDraft.name}
                      onChange={(event) => setScriptDraft((draft) => ({ ...draft, name: event.target.value }))}
                    />
                  </label>
                  <label>
                    {uiText('skill.script.runtime')}
                    <select
                      value={scriptDraft.runtime}
                      onChange={(event) => setScriptDraft((draft) => ({ ...draft, runtime: event.target.value as ScriptSkillDraft['runtime'] }))}
                    >
                      <option value="sh">{uiText('skill.script.runtime.shell')}</option>
                      <option value="python">{uiText('skill.script.runtime.python')}</option>
                      <option value="javascript">{uiText('skill.script.runtime.javascript')}</option>
                    </select>
                  </label>
                  <p>
                    {uiText('skill.script.entrypoint')}: {uiText('skill.script.pathPrefix')}
                    {scriptDraft.name || 'run'}.{{ sh: 'sh', python: 'py', javascript: 'js' }[scriptDraft.runtime]}
                  </p>
                  <label>
                    {uiText('skill.script.arguments')}
                    <input value={scriptDraft.arguments} onChange={(event) => setScriptDraft((draft) => ({ ...draft, arguments: event.target.value }))} />
                  </label>
                  <label>
                    {uiText('skill.script.effects')}
                    <input value={scriptDraft.effects} onChange={(event) => setScriptDraft((draft) => ({ ...draft, effects: event.target.value }))} />
                  </label>
                  <label>
                    {uiText('skill.script.source')}
                    <textarea
                      rows={6}
                      value={scriptDraft.content}
                      onChange={(event) => setScriptDraft((draft) => ({ ...draft, content: event.target.value }))}
                    />
                  </label>
                </div>
              )}
            </CollapsibleCard>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            {!isCreating && skill && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Icon name="Trash" size="sm" />}
                disabled={deleteSkillMutation.isPending}
                onClick={() => {
                  setDeleteError(null);
                  setStatusMessage(null);
                  setPendingDelete(skill);
                }}
              >
                {deleteSkillMutation.isPending ? uiText('components.removing.skill.d48faf') : uiText('console.remove.skill.a07e01')}
              </Button>
            )}
            <div style={{ flex: 1 }} />
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Icon name="Check" size="sm" />}
              disabled={createSkill.isPending || updateSkill.isPending}
              onClick={handleSubmit}
            >
              {isCreating ? uiText('console.create.skill.e11dae') : uiText('console.save.skill.751770')}
            </Button>
          </div>
        </div>
      </CollapsibleCard>

      {!isCreating && skill && (
        <CollapsibleCard
          defaultExpanded={false}
          title={uiText('skills.toolAdapter.title')}
          subtitle={
            skillToolQuery.data?.slug
              ? `.agents/skills/${skillToolQuery.data.slug}/tool.yaml — adapts scripts for search_tools / call_tool without altering SKILL.md`
              : 'Adapts skill scripts for search_tools / call_tool without altering SKILL.md'
          }
          right={
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Chip className="lk-mono">{skillToolQuery.data?.exists ? 'configured' : 'none'}</Chip>
              {skillEnvDriftQuery.data?.hasEnvExample && (
                <Chip className="lk-mono">
                  {skillEnvDriftQuery.data.missingKeys.length > 0 ? `env drift (${skillEnvDriftQuery.data.missingKeys.length})` : 'env ok'}
                </Chip>
              )}
            </div>
          }
        >
          <div style={sectionBodyStyle}>
            <InlineStatus compact tone="info">
              {uiText('skills.toolAdapter.intro')} <code>{uiText('paths.toolYaml')}</code> {uiText('skills.toolAdapter.beside')}{' '}
              <code>{uiText('paths.skillMd')}</code>
              {uiText('skills.toolAdapter.note')} <code>{uiText('paths.skillMd')}</code>.
            </InlineStatus>

            {skillEnvDriftQuery.data?.hasEnvExample && (
              <InlineStatus compact tone={skillEnvDriftQuery.data.missingKeys.length > 0 ? 'error' : 'success'}>
                {skillEnvDriftQuery.data.missingKeys.length > 0
                  ? `.env drift detected (${skillEnvDriftQuery.data.envFileExists ? '.env incomplete' : '.env missing'}): execution is blocked until missing keys are set: ${skillEnvDriftQuery.data.missingKeys.join(', ')}`
                  : `.env validated against .env.example (${skillEnvDriftQuery.data.requiredKeys.length} required key(s) present).`}
              </InlineStatus>
            )}

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={labelStyle}>{uiText('paths.toolYaml')}</span>
              <textarea
                aria-label={uiText('skills.toolAdapter.manifestLabel')}
                value={toolYamlDraft}
                onChange={(event) => setToolYamlDraft(event.target.value)}
                spellCheck={false}
                placeholder={buildDefaultSkillToolYaml(skillToolQuery.data?.slug ?? skill.name)}
                style={{
                  ...inputStyle,
                  minHeight: 220,
                  height: 'auto',
                  resize: 'vertical',
                  padding: '12px',
                  fontFamily: 'var(--lk-ff-mono)',
                  fontSize: 12,
                  lineHeight: 1.5,
                }}
              />
            </label>

            {toolYamlError && (
              <InlineStatus tone="error" compact>
                {toolYamlError}
              </InlineStatus>
            )}
            {toolYamlStatus && (
              <InlineStatus tone="success" compact>
                {toolYamlStatus}
              </InlineStatus>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                {!toolYamlDraft.trim() && (
                  <Button variant="ghost" size="sm" onClick={() => setToolYamlDraft(buildDefaultSkillToolYaml(skillToolQuery.data?.slug ?? skill.name))}>
                    {uiText('skills.toolAdapter.insertTemplate')}
                  </Button>
                )}
                {skillToolQuery.data?.exists && (
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Icon name="Trash" size="sm" />}
                    disabled={deleteSkillTool.isPending}
                    onClick={() => deleteSkillTool.mutate({ skillId: skill.id })}
                  >
                    {uiText('skills.toolAdapter.remove')}
                  </Button>
                )}
              </div>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Icon name="Check" size="sm" />}
                disabled={saveSkillTool.isPending || !toolYamlDraft.trim()}
                onClick={handleSaveToolYaml}
              >
                {uiText('skills.toolAdapter.save')}
              </Button>
            </div>
          </div>
        </CollapsibleCard>
      )}

      {!isCreating && skill && (
        <CollapsibleCard
          defaultExpanded={false}
          title={uiText('console.skill.files.666827')}
          subtitle={uiText('console.file.versioned.with.the.skill.283798', { value0: files.length, count: files.length })}
          right={<Chip className="lk-mono">{files.length}</Chip>}
        >
          <div style={fileEditorGridStyle}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
              <div style={fileListStyle}>
                {skillFilesQuery.isLoading && (
                  <InlineStatus compact style={{ margin: 10 }}>
                    {uiText('console.loading.versioned.skill.files.eb6984')}
                  </InlineStatus>
                )}
                {skillFilesQuery.isError && (
                  <InlineStatus tone="error" compact style={{ margin: 10 }}>
                    {uiText('console.could.not.load.this.skill.s.files.try.selecting.5c74d2')}
                  </InlineStatus>
                )}
                {!skillFilesQuery.isLoading && !skillFilesQuery.isError && files.length === 0 && (
                  <InlineStatus compact style={{ margin: 10 }}>
                    {uiText('console.add.skill.md.or.another.file.to.provide.executable.0346ba')}
                  </InlineStatus>
                )}
                {files.map((file) => {
                  const active = file.id === activeFileId;
                  return (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => setActiveFileId(file.id)}
                      style={{
                        ...fileButtonBaseStyle,
                        background: active ? 'var(--lk-panel)' : 'transparent',
                        color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                        fontWeight: active ? 700 : 500,
                      }}
                    >
                      {file.path}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={labelStyle}>{uiText('code.new.file.cf9b44')}</span>
                <input
                  aria-label={uiText('console.new.skill.file.path.57d785')}
                  value={newFilePath}
                  onChange={(event) => setNewFilePath(event.target.value)}
                  placeholder="scripts/run.py"
                />
                <SecretReferenceTextarea
                  rows={5}
                  aria-label={uiText('console.initial.contents.of.the.new.skill.file.fe9923')}
                  projectId={projectId}
                  value={newFileContent}
                  onChange={setNewFileContent}
                  placeholder={uiText('console.initial.contents.51c1ab')}
                  style={{ ...inputStyle, minHeight: 120, height: 'auto', resize: 'vertical', padding: '10px 12px', fontFamily: 'var(--lk-ff-mono)' }}
                />
                <Button
                  size="sm"
                  leftIcon={<Icon name="Plus" size="sm" />}
                  disabled={createSkillFile.isPending || !newFilePath.trim()}
                  onClick={handleCreateFile}
                >
                  {uiText('console.add.file.bffecf')}
                </Button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
              {activeFile ? (
                <>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={labelStyle}>{uiText('components.path.05bdb2')}</span>
                    <input value={filePath} onChange={(event) => setFilePath(event.target.value)} style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }} />
                  </label>
                  <label htmlFor={contentFieldId} style={{ display: 'flex', flex: 1, flexDirection: 'column', gap: 6, minHeight: 0 }}>
                    <span style={labelStyle}>{uiText('components.content.bdc1d8')}</span>
                    <SecretReferenceTextarea
                      id={contentFieldId}
                      projectId={projectId ?? skill?.projectId}
                      value={fileContent}
                      onChange={setFileContent}
                      spellCheck={false}
                      style={{
                        ...inputStyle,
                        flex: 1,
                        minHeight: 320,
                        height: 'auto',
                        resize: 'vertical',
                        padding: '12px',
                        fontFamily: 'var(--lk-ff-mono)',
                        fontSize: 12,
                        lineHeight: 1.5,
                      }}
                    />
                  </label>
                  {fileError && (
                    <InlineStatus tone="error" compact>
                      {fileError}
                    </InlineStatus>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <Button variant="ghost" size="sm" leftIcon={<Icon name="Trash" size="sm" />} onClick={() => setPendingDeleteFile(activeFile)}>
                      {uiText('console.remove.file.9d6e65')}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Icon name="Check" size="sm" />}
                      disabled={updateSkillFile.isPending}
                      onClick={handleSaveFile}
                    >
                      {uiText('console.save.file.592265')}
                    </Button>
                  </div>
                </>
              ) : (
                <div style={{ display: 'grid', placeItems: 'center', minHeight: 280, color: 'var(--lk-fg-3)', fontSize: 13 }}>
                  {uiText('console.select.an.existing.file.or.create.skill.md.to.fdd3e1')}
                </div>
              )}
            </div>
          </div>
        </CollapsibleCard>
      )}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={uiText('console.remove.skill.a07e01')}
        message={
          pendingDelete
            ? `${uiText('console.remove.skill.this.action.cannot.be.undone.4cdf9d', { value0: pendingDelete.name })}${
                usagesQuery.data?.length
                  ? ` Consumers: ${usagesQuery.data.map((usage) => `${usage.consumerType} ${usage.consumerName}`).join(', ')}. Direct agent bindings will be detached.`
                  : ''
              }`
            : ''
        }
        confirmLabel={uiText('console.remove.skill.a07e01')}
        variant="danger"
        isPending={deleteSkillMutation.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteSkillMutation.mutate({ id: pendingDelete.id });
        }}
        onCancel={() => {
          if (deleteSkillMutation.isPending) return;
          setPendingDelete(null);
          setDeleteError(null);
        }}
      />
      <ConfirmDialog
        isOpen={pendingDeleteFile !== null}
        title={uiText('console.remove.file.9d6e65')}
        message={pendingDeleteFile ? uiText('console.remove.from.this.skill.946206', { value0: pendingDeleteFile.path }) : ''}
        confirmLabel={uiText('console.remove.file.9d6e65')}
        variant="danger"
        isPending={deleteSkillFile.isPending}
        onConfirm={() => {
          if (!pendingDeleteFile) return;
          deleteSkillFile.mutate({ fileId: pendingDeleteFile.id });
        }}
        onCancel={() => setPendingDeleteFile(null)}
      />
    </>
  );
}
