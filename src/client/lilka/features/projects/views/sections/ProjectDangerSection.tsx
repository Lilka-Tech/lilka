import { type CSSProperties, useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { trpc } from '@/client/lilka/service';
import { HarnessSection } from '../../components/HarnessSection';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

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

const compactButtonStyle: CSSProperties = { minHeight: 32, height: 32 };

export function ProjectDangerSection() {
  const navigate = useNavigate();
  const { projectId, project } = useActiveProject();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const deleteMutation = trpc.projectRouter.deleteProject.useMutation({
    onSuccess: () => navigate('/projects'),
  });

  const handleDelete = useCallback(() => {
    if (!projectId) return;
    deleteMutation.mutate({ id: projectId });
  }, [projectId, deleteMutation]);

  if (!project) return null;

  return (
    <HarnessSection id="harness-danger" icon="Flag" title="Zona de perigo" description="Ações irreversíveis para este projeto.">
      <div style={dangerCardStyle}>
        <div style={dangerRowStyle}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>Excluir projeto</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
              Essa ação é irreversível. Todas as conversas e gravações do projeto serão perdidas.
            </div>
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
    </HarnessSection>
  );
}
