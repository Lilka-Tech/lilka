import { type CSSProperties, useCallback, useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { FolderPickerDialog } from '@/client/lilka/components/molecules/FolderPickerDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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

const toggleRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  padding: '10px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
};

const toggleCopyStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const toggleTitleStyle: CSSProperties = {
  fontSize: 12.5,
  fontWeight: 650,
  color: 'var(--lk-fg)',
};

const integrationCardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  paddingTop: 4,
};

const dangerSeparatorStyle: CSSProperties = {
  borderTop: '1px solid var(--lk-border)',
  marginTop: 12,
  paddingTop: 20,
};

/**
 * Inner content for the General harness section.
 * Combines project config and danger zone — HarnessContentShell provides the outer card/header.
 */
export function HarnessGeneralContent() {
  const navigate = useNavigate();
  const { projectId, project, refetch } = useActiveProject();
  const fieldPrefix = `proj-config-${useId().replace(/:/g, '')}`;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [recordingsTtlDays, setRecordingsTtlDays] = useState('');
  const [autoIntegrateAgencyTasks, setAutoIntegrateAgencyTasks] = useState(false);
  const [autoIntegrateConversations, setAutoIntegrateConversations] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!project) return;
    setName(project.name ?? '');
    setDescription(project.description ?? '');
    setLocalFolderPath(project.localFolderPath ?? '');
    setRecordingsTtlDays(project.recordingsTtlDays ? String(project.recordingsTtlDays) : '');
    setAutoIntegrateAgencyTasks(project.autoIntegrateAgencyTasks ?? false);
    setAutoIntegrateConversations(project.autoIntegrateConversations ?? false);
  }, [project]);

  const isDirty = Boolean(
    project &&
      (name.trim() !== (project.name ?? '') ||
        description.trim() !== (project.description ?? '') ||
        localFolderPath.trim() !== (project.localFolderPath ?? '') ||
        (recordingsTtlDays.trim() || null) !== (project.recordingsTtlDays ? String(project.recordingsTtlDays) : null) ||
        autoIntegrateAgencyTasks !== (project.autoIntegrateAgencyTasks ?? false) ||
        autoIntegrateConversations !== (project.autoIntegrateConversations ?? false)),
  );

  const updateMutation = trpc.projectRouter.updateProject.useMutation({
    onSuccess: () => {
      setLastSavedAt(Date.now());
      refetch();
    },
  });

  const deleteMutation = trpc.projectRouter.deleteProject.useMutation({
    onSuccess: () => navigate('/projects'),
  });

  const saveStatus: FormSaveStatus = updateMutation.isPending
    ? 'saving'
    : updateMutation.isError
      ? 'error'
      : isDirty
        ? 'dirty'
        : lastSavedAt != null
          ? 'saved'
          : 'idle';

  const saveLabel = saveStatus === 'saving' ? 'Salvando...' : saveStatus === 'saved' ? 'Salvo' : 'Salvar alterações';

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
      autoIntegrateAgencyTasks,
      autoIntegrateConversations,
    });
  }, [projectId, canSave, name, description, localFolderPath, recordingsTtlDays, autoIntegrateAgencyTasks, autoIntegrateConversations, updateMutation]);

  const handleDelete = useCallback(() => {
    if (!projectId) return;
    deleteMutation.mutate({ id: projectId });
  }, [projectId, deleteMutation]);

  const clearSaveError = useCallback(() => {
    if (updateMutation.isError) updateMutation.reset();
  }, [updateMutation]);

  if (!project) return null;

  return (
    <>
      {/* Config section */}
      <FormField
        id={`${fieldPrefix}-name`}
        label="Nome do projeto"
        placeholder="Ex: Planejamento Q3"
        value={name}
        onChange={(e) => {
          clearSaveError();
          setName(e.target.value);
        }}
        maxLength={100}
      />

      <div style={fieldGroupStyle}>
        <label htmlFor={`${fieldPrefix}-localFolderPath`}>
          <span style={labelStyle}>Pasta local</span>
        </label>
        <div style={folderRowStyle}>
          <input
            id={`${fieldPrefix}-localFolderPath`}
            placeholder="Ex: ~/Projetos/MeuApp"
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
            aria-label="Escolher pasta"
          >
            <Icon name="FolderOpen" size="sm" />
          </Button>
        </div>
        <p style={helperStyle}>
          {project.workspaceKind === 'repository_container'
            ? `Workspace compartilhado com ${project.gitRepositories.length} repositório(s). O Lilka não altera a estrutura Git e não cria worktrees por conversa neste modo.`
            : 'Selecione a raiz de um repositório Git ou uma pasta que contenha repositórios.'}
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

      <FormField
        id={`${fieldPrefix}-recordingsTtlDays`}
        label="TTL de gravações (dias)"
        placeholder="Ex: 30"
        type="number"
        value={recordingsTtlDays}
        onChange={(e) => {
          clearSaveError();
          setRecordingsTtlDays(e.target.value);
        }}
        helperText="Opcional. Quantidade de dias para manter as gravações antes de serem deletadas automaticamente."
      />

      <div style={fieldGroupStyle}>
        <label htmlFor={`${fieldPrefix}-description`}>
          <span style={labelStyle}>Descrição</span>
        </label>
        <textarea
          id={`${fieldPrefix}-description`}
          placeholder="O que esse projeto reúne?"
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
        <p style={helperStyle}>Opcional. Até 500 caracteres.</p>
      </div>

      <div style={fieldGroupStyle}>
        <span style={labelStyle}>Integração automática</span>
        <p style={helperStyle}>
          Controle quando alterações de tasks e conversas são aplicadas ao repositório original do projeto. Com integração manual, você continua revisando e integrando pela aba Alterações.
        </p>
        <div style={integrationCardStyle}>
          <label style={toggleRowStyle}>
            <input
              type="checkbox"
              checked={autoIntegrateAgencyTasks}
              disabled={!project.supportsConversationChanges}
              onChange={(event) => {
                clearSaveError();
                setAutoIntegrateAgencyTasks(event.target.checked);
              }}
            />
            <span style={toggleCopyStyle}>
              <span style={toggleTitleStyle}>Tasks de agência</span>
              <span style={helperStyle}>
                Integra automaticamente quando a task raiz e toda a cadeia de tasks criadas durante a execução estiverem concluídas.
              </span>
            </span>
          </label>
          <label style={toggleRowStyle}>
            <input
              type="checkbox"
              checked={autoIntegrateConversations}
              disabled={!project.supportsConversationChanges}
              onChange={(event) => {
                clearSaveError();
                setAutoIntegrateConversations(event.target.checked);
              }}
            />
            <span style={toggleCopyStyle}>
              <span style={toggleTitleStyle}>Conversas no workspace</span>
              <span style={helperStyle}>
                Mantém o chat no workspace isolado, mas envia cada alteração para o repositório original. O diff continua acumulado desde o commit inicial do workspace.
              </span>
            </span>
          </label>
        </div>
      </div>

      <div style={footerStyle}>
        <div style={footerHintStyle}>
          {saveStatus === 'dirty' ? (
            <InlineStatus tone="warning" compact>
              Alterações não salvas
            </InlineStatus>
          ) : null}
          {saveStatus === 'saving' ? <InlineStatus compact>Salvando configurações...</InlineStatus> : null}
          {saveStatus === 'saved' ? (
            <InlineStatus tone="success" compact>
              Configurações salvas
            </InlineStatus>
          ) : null}
          {saveStatus === 'error' ? (
            <InlineStatus tone="error" compact role="alert">
              {updateMutation.error?.message ?? 'Não foi possível salvar as alterações'}
            </InlineStatus>
          ) : null}
          {saveStatus === 'idle' ? <span style={idleHintStyle}>Nenhuma alteração pendente</span> : null}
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

      {/* Danger zone */}
      <div style={dangerSeparatorStyle}>
        <div style={dangerCardStyle}>
          <div style={dangerRowStyle}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>Excluir projeto</div>
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Essa ação é irreversível. Todas as conversas e gravações do projeto serão perdidas.</div>
            </div>
            <Button
              variant="default"
              size="sm"
              onClick={() => setConfirmDeleteOpen(true)}
              style={{ ...compactButtonStyle, color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}
            >
              Excluir projeto
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        title="Excluir projeto"
        message={`Tem certeza que deseja excluir "${project.name}"? Essa ação é irreversível e todas as conversas, gravações e configurações do projeto serão apagadas permanentemente.`}
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteMutation.error?.message ?? null}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}
