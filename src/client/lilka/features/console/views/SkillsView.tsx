import { Sparkles } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar, TopBarTitle } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import type { SkillFileResponse, SkillResponse } from '@/server/lilka/skills/inbound/response-dtos/skill.response-dto';
import type { SkillGroupResponse } from '@/server/lilka/skills/inbound/response-dtos/skill-group.response-dto';

type SkillMode = 'local' | 'groups' | 'online';

const splitStyle: CSSProperties = {
  flex: 1,
  display: 'grid',
  gridTemplateColumns: '320px minmax(0, 1fr)',
  minHeight: 0,
};

const railStyle: CSSProperties = {
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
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

const editorGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 14,
  padding: 20,
  overflow: 'auto',
  minHeight: 0,
};

const groupsGridStyle: CSSProperties = {
  flex: 1,
  display: 'grid',
  gridTemplateColumns: '320px minmax(0, 1fr)',
  minHeight: 0,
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
};

export function SkillsView() {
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
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineSearchQuery, setOnlineSearchQuery] = useState('');

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({});
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const skillFilesQuery = trpc.skillRouter.querySkillFiles.useQuery({ skillId: selectedId ?? '' }, { enabled: !!selectedId && !isCreating });

  const createSkill = trpc.skillRouter.createSkill.useMutation({
    onSuccess: (skill) => {
      void utils.skillRouter.querySkills.invalidate();
      void skillsQuery.refetch();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setSelectedId(skill.id);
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
      setSelectedId(skill.id);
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
  const findOnline = trpc.skillRouter.searchSkillCatalog.useQuery(
    {
      query: onlineSearchQuery,
      // biome-ignore lint/style/useNamingConvention: backend/catalog contract uses tool-style snake_case.
      include_files: true,
      limit: 24,
    },
    { enabled: onlineSearchQuery.length > 0 },
  );
  const installSkill = trpc.skillRouter.installCatalogSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
    },
  });

  const skills = skillsQuery.data ?? [];
  const groups = groupsQuery.data ?? [];
  const files = useMemo(() => [...(skillFilesQuery.data ?? [])].sort((left, right) => left.path.localeCompare(right.path)), [skillFilesQuery.data]);
  const selected = useMemo(() => skills.find((skill) => skill.id === selectedId) ?? null, [selectedId, skills]);
  const activeFile = useMemo(() => files.find((file) => file.id === activeFileId) ?? null, [activeFileId, files]);
  const selectedGroup = useMemo(() => groups.find((group) => group.id === selectedGroupId) ?? null, [groups, selectedGroupId]);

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
    if (!trimmedName) return setFormError('Nome é obrigatório.');
    if (!trimmedDescription) return setFormError('Descrição é obrigatória.');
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
      setFileError('Caminho do arquivo é obrigatório.');
      return;
    }
    createSkillFile.mutate({ skillId: selected.id, path, content: newFileContent });
  };

  const handleSaveFile = () => {
    if (!activeFile) return;
    const path = filePath.trim();
    setFileError(null);
    if (!path) {
      setFileError('Caminho do arquivo é obrigatório.');
      return;
    }
    updateSkillFile.mutate({ id: activeFile.id, path, content: fileContent });
  };

  const handleSaveGroup = () => {
    if (!selectedGroup) return;
    const trimmedName = groupName.trim();
    setGroupError(null);
    if (!trimmedName) {
      setGroupError('Nome do grupo é obrigatório.');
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
      setGroupError('Nome do grupo é obrigatório.');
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

  const runOnlineSearch = () => {
    const query = onlineQuery.trim();
    if (!query) return;
    if (query === onlineSearchQuery) {
      void findOnline.refetch();
      return;
    }
    setOnlineSearchQuery(query);
  };

  return (
    <>
      <TopBar
        title={<TopBarTitle icon="Sparkles" title="Skills" subtitle="Capacidades e instruções reutilizáveis." />}
        tabs={[
          { id: 'local', label: 'Biblioteca', icon: 'Sparkles', count: skills.length },
          { id: 'groups', label: 'Grupos', icon: 'Layers', count: groups.length },
          { id: 'online', label: 'Buscar', icon: 'Search' },
        ]}
        activeTab={mode}
        onTabChange={(id) => setMode(id as SkillMode)}
        right={
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={startCreate}>
            Nova skill
          </Button>
        }
      />

      {mode === 'local' ? (
        <div style={splitStyle}>
          <aside style={railStyle} aria-label="Lista de skills">
            <div style={{ padding: 10 }}>
              <div style={{ position: 'relative' }}>
                <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
                <input
                  placeholder="Buscar skill..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  style={{ ...inputStyle, paddingLeft: 28 }}
                />
              </div>
            </div>
            <div style={railListStyle}>
              {statusMessage && <div style={{ color: 'var(--lk-ok)', fontSize: 12, padding: '0 2px' }}>{statusMessage}</div>}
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
                          <div style={{ fontSize: 13, lineHeight: 1.35, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
              {!skillsQuery.isLoading && grouped.length === 0 && (
                <EmptyState icon={Sparkles} title="Nenhuma skill encontrada" description="Crie uma skill local ou busque uma skill online para instalar." />
              )}
            </div>
          </aside>

          <div style={editorGridStyle}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
              <Card title={isCreating ? 'Nova skill' : (selected?.name ?? 'Skill')} subtitle="Nome e descrição">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={labelStyle}>Nome</span>
                    <input value={name} onChange={(event) => setName(event.target.value)} style={inputStyle} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={labelStyle}>Descrição</span>
                    <textarea
                      rows={5}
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
                  {formError && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{formError}</div>}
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
                        {deleteSkill.isPending ? 'Removendo...' : 'Remover'}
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
              </Card>

              {!isCreating && selected && (
                <Card
                  title="Arquivos da skill"
                  subtitle={`${files.length} arquivo${files.length === 1 ? '' : 's'} versionado${files.length === 1 ? '' : 's'} com a skill`}
                >
                  <div style={fileEditorGridStyle}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                      <div style={fileListStyle}>
                        {skillFilesQuery.isLoading && <div style={{ padding: 10, color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando arquivos...</div>}
                        {!skillFilesQuery.isLoading && files.length === 0 && (
                          <div style={{ padding: 10, color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhum arquivo ainda.</div>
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
                        <input value={newFilePath} onChange={(event) => setNewFilePath(event.target.value)} placeholder="scripts/run.py" style={inputStyle} />
                        <textarea
                          rows={5}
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
                          {fileError && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{fileError}</div>}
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
                          Selecione um arquivo ou crie um novo.
                        </div>
                      )}
                    </div>
                  </div>
                </Card>
              )}
            </div>
          </div>
        </div>
      ) : mode === 'groups' ? (
        <GroupsPanel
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
      ) : (
        <div style={{ padding: 20, overflow: 'auto', flex: 1 }}>
          <Card title="Buscar skills online" subtitle="Usa o backend existente de descoberta/instalação de skills">
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={onlineQuery}
                onChange={(event) => setOnlineQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') runOnlineSearch();
                }}
                placeholder="Ex.: browser automation, testing, design..."
                style={inputStyle}
              />
              <Button
                variant="primary"
                leftIcon={<Icon name="Search" size="sm" />}
                disabled={findOnline.isFetching || !onlineQuery.trim()}
                onClick={runOnlineSearch}
              >
                Buscar
              </Button>
            </div>
            {findOnline.error && <div style={{ marginTop: 10, color: 'var(--lk-err)', fontSize: 12 }}>{findOnline.error.message}</div>}
            {installSkill.error && <div style={{ marginTop: 10, color: 'var(--lk-err)', fontSize: 12 }}>{installSkill.error.message}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10, marginTop: 14 }}>
              {(findOnline.data ?? []).map((result) => (
                <div
                  key={`${result.ref}:${result.name}`}
                  style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12, background: 'var(--lk-bg-2)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)' }} />
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{result.name}</div>
                  </div>
                  <div style={{ marginTop: 6, color: 'var(--lk-fg-3)', fontSize: 11.5, lineHeight: 1.45 }}>{result.description || 'Sem descrição.'}</div>
                  <div className="lk-mono" style={{ marginTop: 8, fontSize: 10.5, color: 'var(--lk-fg-4)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {result.source} · {result.ref}
                  </div>
                  {result.files && result.files.length > 0 && (
                    <div style={{ marginTop: 8, color: 'var(--lk-fg-3)', fontSize: 10.5 }}>
                      {result.files.length} arquivo{result.files.length === 1 ? '' : 's'} encontrado{result.files.length === 1 ? '' : 's'}
                    </div>
                  )}
                  <Button
                    style={{ marginTop: 10, width: '100%', justifyContent: 'center' }}
                    size="sm"
                    leftIcon={<Icon name="Download" size="sm" />}
                    disabled={installSkill.isPending || result.installed}
                    onClick={() => installSkill.mutate({ ref: result.ref })}
                  >
                    {result.installed ? 'Instalada' : 'Instalar'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Remover skill"
        message={pendingDelete ? `Tem certeza que deseja remover a skill "${pendingDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Remover"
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
        message={pendingDeleteFile ? `Tem certeza que deseja remover "${pendingDeleteFile.path}" desta skill?` : ''}
        confirmLabel="Remover"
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
        message={pendingDeleteGroup ? `Tem certeza que deseja remover o grupo "${pendingDeleteGroup.name}"? As skills associadas ficarão sem grupo.` : ''}
        confirmLabel="Remover"
        variant="danger"
        isPending={deleteGroup.isPending}
        onConfirm={() => {
          if (!pendingDeleteGroup) return;
          deleteGroup.mutate(pendingDeleteGroup.id);
        }}
        onCancel={() => setPendingDeleteGroup(null)}
      />
    </>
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
    <div style={groupsGridStyle}>
      <aside style={railStyle} aria-label="Lista de grupos de skills">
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
          {groups.length === 0 && <EmptyState icon={Sparkles} title="Nenhum grupo ainda" description="Crie grupos para organizar a biblioteca de skills." />}
        </div>
      </aside>

      <div style={{ padding: 20, overflow: 'auto', minHeight: 0 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            <Card title={selectedGroup ? selectedGroup.name : 'Grupo'} subtitle="Edite nome, descrição e veja as skills associadas">
              {selectedGroup ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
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
                  {groupError && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{groupError}</div>}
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
                <div style={{ color: 'var(--lk-fg-3)', fontSize: 13 }}>Selecione um grupo para editar.</div>
              )}
            </Card>

            {selectedGroup && (
              <Card title="Skills neste grupo" subtitle="Associe ou remova skills deste grupo">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {skills.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhuma skill cadastrada.</div>}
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
                          <div style={{ fontSize: 13, lineHeight: 1.35, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {skill.name}
                          </div>
                          <div
                            style={{ color: 'var(--lk-fg-3)', fontSize: 11, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >
                            {skill.description}
                          </div>
                        </div>
                        {skill.groupId && skill.groupId !== selectedGroup.id && <Chip className="lk-mono">{skill.group?.name ?? 'outro grupo'}</Chip>}
                      </div>
                    );
                  })}
                  {skills.length > 0 && selectedGroupSkillCount === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhuma skill associada.</div>}
                </div>
              </Card>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Card title="Novo grupo" subtitle="Crie uma categoria para organizar skills">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <input value={newGroupName} onChange={(event) => onNewGroupNameChange(event.target.value)} placeholder="Nome do grupo" style={inputStyle} />
                <textarea
                  rows={3}
                  value={newGroupDescription}
                  onChange={(event) => onNewGroupDescriptionChange(event.target.value)}
                  placeholder="Descrição opcional"
                  style={{ ...inputStyle, height: 'auto', minHeight: 86, resize: 'vertical', padding: '10px 12px' }}
                />
                <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled={!newGroupName.trim() || isCreatingGroup} onClick={onCreateGroup}>
                  Criar grupo
                </Button>
              </div>
            </Card>

            <Card title="Resumo">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <Summary label="skills" value={skillsCount} />
                <Summary label="grupos" value={groups.length} />
              </div>
            </Card>
          </div>
        </div>
      </div>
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
