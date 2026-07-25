import { Sparkles } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import {
  consoleBodyStyle,
  consoleMainStyle,
  consolePanelContentStyle,
  consolePanelStyle,
  consoleTabSectionsCss,
  consoleViewRootStyle,
} from '@/client/lilka/features/console/consoleViewLayout';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { SkillFileResponse, SkillGroupResponse, SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';

type SkillMode = 'local' | 'groups';

const railStyle: CSSProperties = {
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
};

const railListStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '0 10px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 4px 2px',
};

const skillButtonStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '11px 12px',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 12,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
};

const sectionBodyStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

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

export function SkillsView() {
  const { consoleListSidebarHidden } = useWorkspaceChrome();
  const utils = trpc.useUtils();
  const [mode, setMode] = useState<SkillMode>('local');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState<string>('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDescription, setNewGroupDescription] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SkillResponse | null>(null);
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<SkillGroupResponse | null>(null);
  const [pendingDeleteFile, setPendingDeleteFile] = useState<SkillFileResponse | null>(null);
  const [_showPublishWizard, setShowPublishWizard] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [filePath, setFilePath] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [newFilePath, setNewFilePath] = useState('');
  const [newFileContent, setNewFileContent] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({});
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const skillFilesQuery = trpc.skillRouter.querySkillFiles.useQuery({ skillId: selectedId ?? '' }, { enabled: !!selectedId && !isCreating });

  const createSkill = trpc.skillRouter.createSkill.useMutation({
    onSuccess: (skill) => {
      void utils.skillRouter.querySkills.invalidate();
      void skillsQuery.refetch();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      if (skill) setSelectedId(skill.id);
      setIsCreating(false);
      setActiveFileId(null);
      setFormError(null);
      setStatusMessage('Skill criada.');
    },
    onError: (err) => setFormError(err.message || 'Falha ao criar skill.'),
  });
  const updateSkill = trpc.skillRouter.updateSkill.useMutation({
    onSuccess: (skill) => {
      void utils.skillRouter.querySkills.invalidate();
      void skillsQuery.refetch();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      if (skill) setSelectedId(skill.id);
      setIsCreating(false);
      setFormError(null);
      setStatusMessage('Skill salva.');
    },
    onError: (err) => setFormError(err.message || 'Falha ao atualizar skill.'),
  });
  const updateSkillGroupAssignment = trpc.skillRouter.updateSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setGroupError(null);
    },
    onError: (err) => setGroupError(err.message || 'Falha ao atualizar skill no grupo.'),
  });
  const deleteSkill = trpc.skillRouter.deleteSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      void skillsQuery.refetch();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setPendingDelete(null);
      setSelectedId(null);
      setDeleteError(null);
      setStatusMessage('Skill removida.');
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao remover skill.'),
  });
  const createGroup = trpc.skillGroupRouter.createSkillGroup.useMutation({
    onSuccess: (group) => {
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setSelectedGroupId(group.id);
      setNewGroupName('');
      setNewGroupDescription('');
      setGroupError(null);
    },
    onError: (err) => setGroupError(err.message || 'Falha ao criar grupo.'),
  });
  const updateGroup = trpc.skillGroupRouter.updateSkillGroup.useMutation({
    onSuccess: (group) => {
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setSelectedGroupId(group.id);
      setGroupError(null);
    },
    onError: (err) => setGroupError(err.message || 'Falha ao atualizar grupo.'),
  });
  const deleteGroup = trpc.skillGroupRouter.deleteSkillGroup.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setPendingDeleteGroup(null);
      setSelectedGroupId(null);
      setGroupError(null);
    },
    onError: (err) => setGroupError(err.message || 'Falha ao remover grupo.'),
  });
  const createSkillFile = trpc.skillRouter.createSkillFile.useMutation({
    onSuccess: (file) => {
      void utils.skillRouter.querySkillFiles.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      setActiveFileId(file.id);
      setNewFilePath('');
      setNewFileContent('');
      setFileError(null);
    },
    onError: (err) => setFileError(err.message || 'Falha ao criar arquivo.'),
  });
  const updateSkillFile = trpc.skillRouter.updateSkillFile.useMutation({
    onSuccess: (file) => {
      void utils.skillRouter.querySkillFiles.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      setActiveFileId(file.id);
      setFileError(null);
    },
    onError: (err) => setFileError(err.message || 'Falha ao salvar arquivo.'),
  });
  const deleteSkillFile = trpc.skillRouter.deleteSkillFileById.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkillFiles.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      setPendingDeleteFile(null);
      setActiveFileId(null);
      setFilePath('');
      setFileContent('');
      setFileError(null);
    },
    onError: (err) => setFileError(err.message || 'Falha ao remover arquivo.'),
  });

  const skills = skillsQuery.data ?? [];
  const groups = groupsQuery.data ?? [];
  const files = useMemo(() => [...(skillFilesQuery.data ?? [])].sort((left, right) => left.path.localeCompare(right.path)), [skillFilesQuery.data]);
  const selected = useMemo(() => skills.find((skill) => skill.id === selectedId) ?? null, [selectedId, skills]);
  const activeFile = useMemo(() => files.find((file) => file.id === activeFileId) ?? null, [activeFileId, files]);
  const selectedGroup = useMemo(() => groups.find((group) => group.id === selectedGroupId) ?? null, [groups, selectedGroupId]);
  const tabs = useMemo<TopBarTabDef[]>(
    () => [
      { id: 'local', label: 'Library', icon: 'Sparkles', count: skills.length },
      { id: 'groups', label: 'Groups', icon: 'Layers', count: groups.length },
    ],
    [groups.length, skills.length],
  );

  useEffect(() => {
    if (isCreating) return;
    if (!selected && skills[0]) setSelectedId(skills[0].id);
  }, [isCreating, selected, skills]);

  useEffect(() => {
    if (!selectedGroup && groups[0]) setSelectedGroupId(groups[0].id);
  }, [groups, selectedGroup]);

  useEffect(() => {
    if (isCreating) {
      setName('');
      setDescription('');
      setGroupId('');
      return;
    }
    if (!selected) return;
    setName(selected.name);
    setDescription(selected.description);
    setGroupId(selected.groupId ?? '');
  }, [isCreating, selected]);

  useEffect(() => {
    if (!selectedGroup) {
      setGroupName('');
      setGroupDescription('');
      return;
    }
    setGroupName(selectedGroup.name);
    setGroupDescription(selectedGroup.description ?? '');
  }, [selectedGroup]);

  useEffect(() => {
    if (!selected || isCreating || skillFilesQuery.isFetching) return;
    if (activeFileId && files.some((file) => file.id === activeFileId)) return;
    setActiveFileId(files.find((file) => file.path === 'SKILL.md')?.id ?? files[0]?.id ?? null);
  }, [activeFileId, files, isCreating, selected, skillFilesQuery.isFetching]);

  useEffect(() => {
    if (!activeFile) {
      setFilePath('');
      setFileContent('');
      return;
    }
    setFilePath(activeFile.path);
    setFileContent(activeFile.content);
  }, [activeFile]);

  const grouped = useMemo(() => groupSkills(skills, groups, search), [groups, search, skills]);

  const startCreate = () => {
    setIsCreating(true);
    setSelectedId(null);
    setActiveFileId(null);
    setFilePath('');
    setFileContent('');
    setFileError(null);
    setFormError(null);
    setStatusMessage(null);
  };

  const handleSubmit = () => {
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    setFormError(null);
    setStatusMessage(null);
    if (!trimmedName) return setFormError('Informe um nome para a skill.');
    if (!trimmedDescription) return setFormError('Informe uma descrição para explicar quando usar esta skill.');
    const payload = { name: trimmedName, description: trimmedDescription, groupId: groupId || undefined };
    if (isCreating) {
      createSkill.mutate(payload);
      return;
    }
    if (!selected) return;
    updateSkill.mutate({ id: selected.id, ...payload, groupId: groupId || null });
  };

  const handleCreateFile = () => {
    if (!selected) return;
    const path = newFilePath.trim();
    setFileError(null);
    if (!path) {
      setFileError('Informe o caminho do arquivo.');
      return;
    }
    createSkillFile.mutate({ skillId: selected.id, path, content: newFileContent });
  };

  const handleSaveFile = () => {
    if (!activeFile) return;
    const path = filePath.trim();
    setFileError(null);
    if (!path) {
      setFileError('Informe o caminho do arquivo.');
      return;
    }
    updateSkillFile.mutate({ id: activeFile.id, path, content: fileContent });
  };

  const handleSaveGroup = () => {
    if (!selectedGroup) return;
    const trimmedName = groupName.trim();
    setGroupError(null);
    if (!trimmedName) {
      setGroupError('Informe um nome para o grupo.');
      return;
    }
    updateGroup.mutate({
      id: selectedGroup.id,
      name: trimmedName,
      description: groupDescription.trim() || undefined,
    });
  };

  const handleCreateGroup = () => {
    const trimmedName = newGroupName.trim();
    setGroupError(null);
    if (!trimmedName) {
      setGroupError('Informe um nome para o grupo.');
      return;
    }
    createGroup.mutate({ name: trimmedName, description: newGroupDescription.trim() || undefined });
  };

  const handleToggleSkillGroup = (skill: SkillResponse, checked: boolean) => {
    if (!selectedGroup) return;
    updateSkillGroupAssignment.mutate({
      id: skill.id,
      groupId: checked ? selectedGroup.id : null,
    });
  };

  return (
    <section style={consoleViewRootStyle} aria-label="Skills">
      <style>
        {`
          @media (max-width: 760px) {
            .lk-skills-split,
            .lk-skills-groups-grid,
            .lk-skills-groups-editor-grid {
              grid-template-columns: minmax(0, 1fr) !important;
            }

            .lk-skills-rail {
              border-right: 0 !important;
              border-bottom: 1px solid var(--lk-border);
              max-height: 34dvh;
            }
          }
        `}
      </style>
      <TopBar
        ariaLabel="Skills sections"
        tabs={tabs}
        activeTab={mode}
        onTabChange={(id) => setMode(id as SkillMode)}
        right={
          <>
            <Button variant="ghost" size="sm" leftIcon={<Icon name="FolderOpen" size="sm" />} onClick={() => setShowPublishWizard(true)}>
              Publish to project...
            </Button>
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={startCreate}>
              New skill
            </Button>
          </>
        }
      />

      {mode === 'local' ? (
        <div style={consoleBodyStyle}>
          {!consoleListSidebarHidden ? (
            <WorkspaceSidebar title={`Skills · ${skills.length}`} icon="Sparkles" ariaLabel="Skills library" minWidth={240} maxWidth={400} hideCollapseToggle>
              <aside className="lk-skills-rail" style={{ ...railStyle, borderRight: 'none', flex: 1, minHeight: 0 }} aria-label="Skills list">
                <div style={{ padding: 10 }}>
                  <div style={{ position: 'relative' }}>
                    <Icon
                      name="Search"
                      size="sm"
                      style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }}
                    />
                    <input
                      aria-label="Buscar skill"
                      placeholder="Buscar skill..."
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      style={{ ...inputStyle, paddingLeft: 28 }}
                    />
                  </div>
                </div>
                <div style={railListStyle}>
                  {statusMessage && (
                    <InlineStatus tone="success" compact>
                      {statusMessage}
                    </InlineStatus>
                  )}
                  {skillsQuery.isLoading && <InlineStatus compact>Carregando biblioteca de skills e grupos.</InlineStatus>}
                  {skillsQuery.isError && (
                    <InlineStatus tone="error" compact>
                      Não foi possível carregar skills. Atualize a Console antes de criar, editar ou remover arquivos.
                    </InlineStatus>
                  )}
                  {groupsQuery.isError && !skillsQuery.isLoading && (
                    <InlineStatus tone="warning" compact>
                      Os grupos não carregaram. A biblioteca continua acessível, mas a organização por grupo pode estar incompleta.
                    </InlineStatus>
                  )}
                  {grouped.map((section) => (
                    <div key={section.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={sectionHeaderStyle}>
                        <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-3)' }}>{section.title}</span>
                        <Chip className="lk-mono">{section.items.length}</Chip>
                      </div>
                      {section.items.map((skill) => {
                        const active = !isCreating && selectedId === skill.id;
                        return (
                          <button
                            key={skill.id}
                            type="button"
                            onClick={() => {
                              setIsCreating(false);
                              setSelectedId(skill.id);
                              setActiveFileId(null);
                              setFilePath('');
                              setFileContent('');
                              setFileError(null);
                              setFormError(null);
                            }}
                            style={{
                              ...skillButtonStyle,
                              background: active ? 'var(--lk-panel)' : 'transparent',
                              borderColor: active ? 'var(--lk-border)' : 'transparent',
                              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                            }}
                          >
                            <Icon name="Sparkles" size="sm" style={{ color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)', flexShrink: 0 }} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{ fontSize: 13, lineHeight: 1.35, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                              >
                                {skill.name}
                              </div>
                              <div
                                style={{
                                  fontSize: 11.5,
                                  lineHeight: 1.35,
                                  color: 'var(--lk-fg-3)',
                                  marginTop: 2,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {skill.description}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                  {!skillsQuery.isLoading && !skillsQuery.isError && grouped.length === 0 && (
                    <EmptyState
                      icon={Sparkles}
                      title={skills.length === 0 ? 'Crie a primeira skill local' : 'A busca não encontrou skills'}
                      description={
                        skills.length === 0
                          ? 'Skills guardam instruções e arquivos reutilizáveis para agentes. Comece com nome, descrição e depois adicione SKILL.md.'
                          : 'Limpe o filtro ou busque por nome, descrição ou grupo para voltar à biblioteca.'
                      }
                      actions={
                        skills.length === 0
                          ? [{ label: 'Nova skill', variant: 'primary', onClick: startCreate }]
                          : [{ label: 'Limpar busca', variant: 'secondary', onClick: () => setSearch('') }]
                      }
                    />
                  )}
                </div>
              </aside>
            </WorkspaceSidebar>
          ) : null}

          <main style={consoleMainStyle}>
            <div style={consolePanelStyle} role="tabpanel">
              <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
                <style>{consoleTabSectionsCss}</style>
                <CollapsibleCard defaultExpanded title={isCreating ? 'Nova skill' : (selected?.name ?? 'Skill')} subtitle="Nome e descrição">
                  <div style={sectionBodyStyle}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={labelStyle}>Nome</span>
                      <input aria-label="Nome da skill" value={name} onChange={(event) => setName(event.target.value)} style={inputStyle} />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={labelStyle}>Descrição</span>
                      <textarea
                        rows={5}
                        aria-label="Descrição da skill"
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                        style={{ ...inputStyle, minHeight: 140, height: 'auto', resize: 'vertical', padding: '10px 12px', lineHeight: 1.5 }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={labelStyle}>Grupo opcional</span>
                      <select value={groupId} onChange={(event) => setGroupId(event.target.value)} style={inputStyle}>
                        <option value="">Sem grupo</option>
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
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                      {!isCreating && selected && (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Icon name="Trash" size="sm" />}
                          disabled={deleteSkill.isPending}
                          onClick={() => {
                            setDeleteError(null);
                            setStatusMessage(null);
                            setPendingDelete(selected);
                          }}
                        >
                          {deleteSkill.isPending ? 'Removendo skill...' : 'Remover skill'}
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
                        {isCreating ? 'Criar skill' : 'Salvar skill'}
                      </Button>
                    </div>
                  </div>
                </CollapsibleCard>

                {!isCreating && selected && (
                  <CollapsibleCard
                    defaultExpanded={false}
                    title="Arquivos da skill"
                    subtitle={`${files.length} arquivo${files.length === 1 ? '' : 's'} versionado${files.length === 1 ? '' : 's'} com a skill`}
                    right={<Chip className="lk-mono">{files.length}</Chip>}
                  >
                    <div style={fileEditorGridStyle}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                        <div style={fileListStyle}>
                          {skillFilesQuery.isLoading && (
                            <InlineStatus compact style={{ margin: 10 }}>
                              Carregando arquivos versionados da skill.
                            </InlineStatus>
                          )}
                          {skillFilesQuery.isError && (
                            <InlineStatus tone="error" compact style={{ margin: 10 }}>
                              Não foi possível carregar arquivos desta skill. Tente selecionar a skill novamente.
                            </InlineStatus>
                          )}
                          {!skillFilesQuery.isLoading && !skillFilesQuery.isError && files.length === 0 && (
                            <InlineStatus compact style={{ margin: 10 }}>
                              Adicione SKILL.md ou outro arquivo para dar instruções executáveis a esta skill.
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
                          <span style={labelStyle}>Novo arquivo</span>
                          <input
                            aria-label="Caminho do novo arquivo da skill"
                            value={newFilePath}
                            onChange={(event) => setNewFilePath(event.target.value)}
                            placeholder="scripts/run.py"
                            style={inputStyle}
                          />
                          <textarea
                            rows={5}
                            aria-label="Conteúdo inicial do novo arquivo da skill"
                            value={newFileContent}
                            onChange={(event) => setNewFileContent(event.target.value)}
                            placeholder="Conteúdo inicial"
                            style={{ ...inputStyle, minHeight: 120, height: 'auto', resize: 'vertical', padding: '10px 12px', fontFamily: 'var(--lk-ff-mono)' }}
                          />
                          <Button
                            size="sm"
                            leftIcon={<Icon name="Plus" size="sm" />}
                            disabled={createSkillFile.isPending || !newFilePath.trim()}
                            onClick={handleCreateFile}
                          >
                            Adicionar arquivo
                          </Button>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                        {activeFile ? (
                          <>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <span style={labelStyle}>Caminho</span>
                              <input
                                value={filePath}
                                onChange={(event) => setFilePath(event.target.value)}
                                style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }}
                              />
                            </label>
                            <label style={{ display: 'flex', flex: 1, flexDirection: 'column', gap: 6, minHeight: 0 }}>
                              <span style={labelStyle}>Conteúdo</span>
                              <textarea
                                value={fileContent}
                                onChange={(event) => setFileContent(event.target.value)}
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
                                Remover arquivo
                              </Button>
                              <Button
                                variant="primary"
                                size="sm"
                                leftIcon={<Icon name="Check" size="sm" />}
                                disabled={updateSkillFile.isPending}
                                onClick={handleSaveFile}
                              >
                                Salvar arquivo
                              </Button>
                            </div>
                          </>
                        ) : (
                          <div style={{ display: 'grid', placeItems: 'center', minHeight: 280, color: 'var(--lk-fg-3)', fontSize: 13 }}>
                            Selecione um arquivo existente ou crie SKILL.md para editar o conteúdo.
                          </div>
                        )}
                      </div>
                    </div>
                  </CollapsibleCard>
                )}
              </div>
            </div>
          </main>
        </div>
      ) : (
        <GroupsPanel
          listSidebarHidden={consoleListSidebarHidden}
          groups={groups}
          skills={skills}
          skillsCount={skills.length}
          selectedGroup={selectedGroup}
          selectedGroupId={selectedGroupId}
          onSelectGroup={setSelectedGroupId}
          groupName={groupName}
          onGroupNameChange={setGroupName}
          groupDescription={groupDescription}
          onGroupDescriptionChange={setGroupDescription}
          newGroupName={newGroupName}
          onNewGroupNameChange={setNewGroupName}
          newGroupDescription={newGroupDescription}
          onNewGroupDescriptionChange={setNewGroupDescription}
          groupError={groupError}
          onCreateGroup={handleCreateGroup}
          onSaveGroup={handleSaveGroup}
          onDeleteGroup={() => {
            if (selectedGroup) setPendingDeleteGroup(selectedGroup);
          }}
          onToggleSkill={handleToggleSkillGroup}
          isCreatingGroup={createGroup.isPending}
          isUpdatingGroup={updateGroup.isPending}
          isDeletingGroup={deleteGroup.isPending}
          isUpdatingSkillGroup={updateSkillGroupAssignment.isPending}
        />
      )}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Remover skill"
        message={pendingDelete ? `Remover a skill "${pendingDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Remover skill"
        variant="danger"
        isPending={deleteSkill.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteSkill.mutate({ id: pendingDelete.id });
        }}
        onCancel={() => {
          if (deleteSkill.isPending) return;
          setPendingDelete(null);
          setDeleteError(null);
        }}
      />
      <ConfirmDialog
        isOpen={pendingDeleteFile !== null}
        title="Remover arquivo"
        message={pendingDeleteFile ? `Remover "${pendingDeleteFile.path}" desta skill?` : ''}
        confirmLabel="Remover arquivo"
        variant="danger"
        isPending={deleteSkillFile.isPending}
        onConfirm={() => {
          if (!pendingDeleteFile) return;
          deleteSkillFile.mutate({ fileId: pendingDeleteFile.id });
        }}
        onCancel={() => setPendingDeleteFile(null)}
      />
      <ConfirmDialog
        isOpen={pendingDeleteGroup !== null}
        title="Remover grupo"
        message={pendingDeleteGroup ? `Remover o grupo "${pendingDeleteGroup.name}"? As skills associadas ficarão sem grupo.` : ''}
        confirmLabel="Remover grupo"
        variant="danger"
        isPending={deleteGroup.isPending}
        onConfirm={() => {
          if (!pendingDeleteGroup) return;
          deleteGroup.mutate(pendingDeleteGroup.id);
        }}
        onCancel={() => setPendingDeleteGroup(null)}
      />
    </section>
  );
}

const labelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

interface GroupsPanelProps {
  listSidebarHidden: boolean;
  groups: SkillGroupResponse[];
  skills: SkillResponse[];
  skillsCount: number;
  selectedGroup: SkillGroupResponse | null;
  selectedGroupId: string | null;
  onSelectGroup: (id: string) => void;
  groupName: string;
  onGroupNameChange: (value: string) => void;
  groupDescription: string;
  onGroupDescriptionChange: (value: string) => void;
  newGroupName: string;
  onNewGroupNameChange: (value: string) => void;
  newGroupDescription: string;
  onNewGroupDescriptionChange: (value: string) => void;
  groupError: string | null;
  onCreateGroup: () => void;
  onSaveGroup: () => void;
  onDeleteGroup: () => void;
  onToggleSkill: (skill: SkillResponse, checked: boolean) => void;
  isCreatingGroup: boolean;
  isUpdatingGroup: boolean;
  isDeletingGroup: boolean;
  isUpdatingSkillGroup: boolean;
}

function GroupsPanel({
  listSidebarHidden,
  groups,
  skills,
  skillsCount,
  selectedGroup,
  selectedGroupId,
  onSelectGroup,
  groupName,
  onGroupNameChange,
  groupDescription,
  onGroupDescriptionChange,
  newGroupName,
  onNewGroupNameChange,
  newGroupDescription,
  onNewGroupDescriptionChange,
  groupError,
  onCreateGroup,
  onSaveGroup,
  onDeleteGroup,
  onToggleSkill,
  isCreatingGroup,
  isUpdatingGroup,
  isDeletingGroup,
  isUpdatingSkillGroup,
}: GroupsPanelProps) {
  const selectedGroupSkillCount = selectedGroup ? skills.filter((skill) => skill.groupId === selectedGroup.id).length : 0;

  return (
    <div style={consoleBodyStyle}>
      {!listSidebarHidden ? (
        <WorkspaceSidebar title={`Groups · ${groups.length}`} icon="Layers" ariaLabel="Skill groups" minWidth={240} maxWidth={400} hideCollapseToggle>
          <aside className="lk-skills-rail" style={{ ...railStyle, borderRight: 'none', flex: 1, minHeight: 0 }} aria-label="Skill groups list">
            <div style={{ padding: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6 }}>Grupos</div>
            </div>
            <div style={railListStyle}>
              {groups.map((group) => {
                const active = group.id === selectedGroupId;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => onSelectGroup(group.id)}
                    style={{
                      ...skillButtonStyle,
                      background: active ? 'var(--lk-panel)' : 'transparent',
                      borderColor: active ? 'var(--lk-border)' : 'transparent',
                      boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                    }}
                  >
                    <Icon name="Layers" size="sm" style={{ color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)', flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, lineHeight: 1.35, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {group.name}
                      </div>
                      <div style={{ fontSize: 11.5, lineHeight: 1.35, color: 'var(--lk-fg-3)', marginTop: 2 }}>{group.skills.length} skills</div>
                    </div>
                  </button>
                );
              })}
              {groups.length === 0 && (
                <EmptyState
                  icon={Sparkles}
                  title="Organize skills em grupos"
                  description="Grupos ajudam a separar skills por contexto, agente ou rotina. Crie um grupo e associe skills existentes no editor."
                />
              )}
            </div>
          </aside>
        </WorkspaceSidebar>
      ) : null}

      <main style={consoleMainStyle}>
        <div style={consolePanelStyle} role="tabpanel">
          <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
            <style>{consoleTabSectionsCss}</style>
            <div className="lk-skills-groups-editor-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 14, minWidth: 0 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
                <CollapsibleCard
                  defaultExpanded
                  title={selectedGroup ? selectedGroup.name : 'Grupo'}
                  subtitle="Edite nome, descrição e veja as skills associadas"
                >
                  {selectedGroup ? (
                    <div style={sectionBodyStyle}>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span style={labelStyle}>Nome</span>
                        <input value={groupName} onChange={(event) => onGroupNameChange(event.target.value)} style={inputStyle} />
                      </label>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span style={labelStyle}>Descrição</span>
                        <textarea
                          rows={4}
                          value={groupDescription}
                          onChange={(event) => onGroupDescriptionChange(event.target.value)}
                          style={{ ...inputStyle, minHeight: 110, height: 'auto', resize: 'vertical', padding: '10px 12px', lineHeight: 1.5 }}
                        />
                      </label>
                      {groupError && (
                        <InlineStatus tone="error" compact>
                          {groupError}
                        </InlineStatus>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                        <Button variant="ghost" size="sm" leftIcon={<Icon name="Trash" size="sm" />} disabled={isDeletingGroup} onClick={onDeleteGroup}>
                          Remover grupo
                        </Button>
                        <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={isUpdatingGroup} onClick={onSaveGroup}>
                          Salvar grupo
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <InlineStatus compact>Selecione um grupo para editar.</InlineStatus>
                  )}
                </CollapsibleCard>

                {selectedGroup && (
                  <CollapsibleCard
                    defaultExpanded={false}
                    title="Skills neste grupo"
                    subtitle="Associe ou remova skills deste grupo"
                    right={<Chip className="lk-mono">{selectedGroupSkillCount}</Chip>}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {skills.length === 0 && <InlineStatus compact>Crie uma skill na Biblioteca antes de associar itens a este grupo.</InlineStatus>}
                      {skills.map((skill) => {
                        const checked = skill.groupId === selectedGroup.id;
                        return (
                          <div
                            key={skill.id}
                            style={{
                              border: '1px solid var(--lk-border)',
                              borderRadius: 8,
                              padding: 12,
                              background: checked ? 'var(--lk-panel)' : 'var(--lk-bg-2)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 12,
                            }}
                          >
                            <Toggle
                              on={checked}
                              disabled={isUpdatingSkillGroup}
                              ariaLabel={`${checked ? 'Remover' : 'Associar'} skill ${skill.name} ao grupo ${selectedGroup.name}`}
                              onChange={(next) => onToggleSkill(skill, next)}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{ fontSize: 13, lineHeight: 1.35, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                              >
                                {skill.name}
                              </div>
                              <div
                                style={{
                                  color: 'var(--lk-fg-3)',
                                  fontSize: 11,
                                  marginTop: 2,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {skill.description}
                              </div>
                            </div>
                            {skill.groupId && skill.groupId !== selectedGroup.id && <Chip className="lk-mono">{skill.group?.name ?? 'outro grupo'}</Chip>}
                          </div>
                        );
                      })}
                      {skills.length > 0 && selectedGroupSkillCount === 0 && (
                        <InlineStatus compact>Marque skills abaixo para associá-las a este grupo.</InlineStatus>
                      )}
                    </div>
                  </CollapsibleCard>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <CollapsibleCard defaultExpanded title="Novo grupo" subtitle="Crie uma categoria para organizar skills">
                  <div style={sectionBodyStyle}>
                    <input
                      aria-label="Nome do novo grupo de skills"
                      value={newGroupName}
                      onChange={(event) => onNewGroupNameChange(event.target.value)}
                      placeholder="Nome do grupo"
                      style={inputStyle}
                    />
                    <textarea
                      rows={3}
                      aria-label="Descrição do novo grupo de skills"
                      value={newGroupDescription}
                      onChange={(event) => onNewGroupDescriptionChange(event.target.value)}
                      placeholder="Descrição opcional"
                      style={{ ...inputStyle, height: 'auto', minHeight: 86, resize: 'vertical', padding: '10px 12px' }}
                    />
                    <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled={!newGroupName.trim() || isCreatingGroup} onClick={onCreateGroup}>
                      Criar grupo
                    </Button>
                  </div>
                </CollapsibleCard>

                <CollapsibleCard defaultExpanded={false} title="Resumo" subtitle="Contagem de skills e grupos">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <Summary label="skills" value={skillsCount} />
                    <Summary label="grupos" value={groups.length} />
                  </div>
                </CollapsibleCard>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ border: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)', borderRadius: 8, padding: 12 }}>
      <div className="lk-mono" style={{ fontSize: 18, fontWeight: 700 }}>
        {value}
      </div>
      <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>{label}</div>
    </div>
  );
}

function groupSkills(skills: SkillResponse[], groups: Array<{ id: string; name: string }>, queryRaw: string) {
  const query = queryRaw.trim().toLowerCase();
  const filtered = skills.filter((skill) => {
    if (!query) return true;
    return `${skill.name} ${skill.description} ${skill.group?.name ?? ''}`.toLowerCase().includes(query);
  });
  const sections = groups
    .map((group) => ({
      id: group.id,
      title: group.name,
      items: filtered.filter((skill) => skill.groupId === group.id),
    }))
    .filter((section) => section.items.length > 0);
  const ungrouped = filtered.filter((skill) => !skill.groupId);
  if (ungrouped.length > 0) sections.push({ id: 'ungrouped', title: 'Sem grupo', items: ungrouped });
  return sections;
}
