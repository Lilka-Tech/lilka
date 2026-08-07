import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { trpc } from '@/client/lilka/service';
import type { SkillFileResponse, SkillGroupResponse, SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';

const labelStyle = consoleLabelStyle;
const sectionBodyStyle = consoleSectionBodyStyle;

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
}

export function SkillEditorPanel({ skill, groups, isCreating, onCreated, onDeleted }: SkillEditorPanelProps) {
  const utils = trpc.useUtils();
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

  const skillFilesQuery = trpc.skillRouter.querySkillFiles.useQuery({ skillId: skill?.id ?? '' }, { enabled: !!skill && !isCreating });

  const files = useMemo(() => [...(skillFilesQuery.data ?? [])].sort((left, right) => left.path.localeCompare(right.path)), [skillFilesQuery.data]);
  const activeFile = useMemo(() => files.find((file) => file.id === activeFileId) ?? null, [activeFileId, files]);

  const createSkill = trpc.skillRouter.createSkill.useMutation({
    onSuccess: (created) => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      if (created) onCreated(created.id);
      setActiveFileId(null);
      setFormError(null);
      setStatusMessage('Skill criada.');
    },
    onError: (err) => setFormError(err.message || 'Falha ao criar skill.'),
  });

  const updateSkill = trpc.skillRouter.updateSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setFormError(null);
      setStatusMessage('Skill salva.');
    },
    onError: (err) => setFormError(err.message || 'Falha ao atualizar skill.'),
  });

  const deleteSkillMutation = trpc.skillRouter.deleteSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      void utils.skillGroupRouter.querySkillGroups.invalidate();
      setPendingDelete(null);
      setDeleteError(null);
      setStatusMessage('Skill removida.');
      onDeleted();
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao remover skill.'),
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
    if (!trimmedName) return setFormError('Informe um nome para a skill.');
    if (!trimmedDescription) return setFormError('Informe uma descrição para explicar quando usar esta skill.');
    const payload = { name: trimmedName, description: trimmedDescription, groupId: groupId || undefined };
    if (isCreating) {
      createSkill.mutate(payload);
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
      setFileError('Informe o caminho do arquivo.');
      return;
    }
    createSkillFile.mutate({ skillId: skill.id, path, content: newFileContent });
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

  return (
    <>
      {statusMessage && (
        <InlineStatus tone="success" compact>
          {statusMessage}
        </InlineStatus>
      )}

      <CollapsibleCard defaultExpanded title={isCreating ? 'Nova skill' : (skill?.name ?? 'Skill')} subtitle="Nome e descrição">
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
                {deleteSkillMutation.isPending ? 'Removendo skill...' : 'Remover skill'}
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

      {!isCreating && skill && (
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
                    <input value={filePath} onChange={(event) => setFilePath(event.target.value)} style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }} />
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

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Remover skill"
        message={pendingDelete ? `Remover a skill "${pendingDelete.name}"? Esta ação não pode ser desfeita.` : ''}
        confirmLabel="Remover skill"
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
    </>
  );
}
