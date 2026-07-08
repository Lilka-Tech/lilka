import { type CSSProperties, useCallback, useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { FolderPickerDialog } from '@/client/lilka/components/molecules/FolderPickerDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { trpc } from '@/client/lilka/service';
import { ProjectTeamPanel } from '../../components/ProjectTeamPanel';
import { ShareProjectBanner } from '../../components/ShareProjectBanner';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  maxWidth: 680,
  marginInline: 'auto',
  width: '100%',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const dangerCardStyle: CSSProperties = {
  ...cardStyle,
  borderColor: 'color-mix(in oklab, var(--lk-err) 40%, var(--lk-border))',
};

const sectionTitleStyle: CSSProperties = {
  fontSize: 15,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};

const sectionDescStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  marginTop: 2,
};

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
  justifyContent: 'flex-end',
  gap: 8,
  paddingTop: 8,
  borderTop: '1px solid var(--lk-border)',
  marginTop: 4,
};

const dangerRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  minWidth: 0,
};

const compactButtonStyle: CSSProperties = { minHeight: 32, height: 32 };

export function ProjectGeneralSection() {
  const navigate = useNavigate();
  const { projectId, project, refetch, isShared } = useActiveProject();
  const fieldPrefix = `proj-general-${useId().replace(/:/g, '')}`;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [recordingsTtlDays, setRecordingsTtlDays] = useState('');
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Hydrate form from project data
  useEffect(() => {
    if (!project) return;
    setName(project.name ?? '');
    setDescription(project.description ?? '');
    setLocalFolderPath(project.localFolderPath ?? '');
    setRecordingsTtlDays(project.recordingsTtlDays ? String(project.recordingsTtlDays) : '');
  }, [project]);

  const isDirty = Boolean(
    project &&
      (name.trim() !== (project.name ?? '') ||
        description.trim() !== (project.description ?? '') ||
        localFolderPath.trim() !== (project.localFolderPath ?? '') ||
        (recordingsTtlDays.trim() || null) !== (project.recordingsTtlDays ? String(project.recordingsTtlDays) : null)),
  );

  const updateMutation = trpc.projectRouter.updateProject.useMutation({
    onSuccess: () => refetch(),
  });

  const deleteMutation = trpc.projectRouter.deleteProject.useMutation({
    onSuccess: () => navigate('/projects'),
  });

  const handleSave = useCallback(() => {
    if (!projectId || !isDirty) return;

    const trimmedTtl = recordingsTtlDays.trim();
    updateMutation.mutate({
      id: projectId,
      name: name.trim() || undefined,
      emoji: null,
      description: description.trim() || null,
      localFolderPath: localFolderPath.trim() || null,
      recordingsTtlDays: trimmedTtl ? Number.parseInt(trimmedTtl, 10) : null,
    });
  }, [projectId, isDirty, name, description, localFolderPath, recordingsTtlDays, updateMutation]);

  const handleDelete = useCallback(() => {
    if (!projectId) return;
    deleteMutation.mutate({ id: projectId });
  }, [projectId, deleteMutation]);

  if (!project) return null;

  return (
    <div style={sectionStyle}>
      {!isShared ? <ShareProjectBanner projectId={projectId} projectName={project?.name ?? 'Projeto'} /> : null}

      <div>
        <div style={sectionTitleStyle}>Geral</div>
        <div style={sectionDescStyle}>Configurações básicas do projeto.</div>
      </div>

      <div style={cardStyle}>
        <FormField
          id={`${fieldPrefix}-name`}
          label="Nome do projeto"
          placeholder="Ex: Planejamento Q3"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={100}
          autoFocus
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
              onChange={(e) => setLocalFolderPath(e.target.value)}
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
          <p style={helperStyle}>Opcional. Aceita ~/ para representar a pasta home.</p>
        </div>

        <FolderPickerDialog
          isOpen={folderPickerOpen}
          initialPath={localFolderPath || undefined}
          onSelect={(path) => {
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
          onChange={(e) => setRecordingsTtlDays(e.target.value)}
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
            onChange={(e) => setDescription(e.target.value)}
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

        <div style={footerStyle}>
          <Button variant="accent" size="sm" onClick={handleSave} disabled={!isDirty || updateMutation.isPending} style={compactButtonStyle}>
            {updateMutation.isPending ? 'Salvando...' : 'Salvar alterações'}
          </Button>
        </div>
      </div>

      {/* Team panel */}
      <ProjectTeamPanel />

      {/* Danger zone */}
      <div style={dangerCardStyle}>
        <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--lk-err)' }}>Zona de perigo</div>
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
    </div>
  );
}
