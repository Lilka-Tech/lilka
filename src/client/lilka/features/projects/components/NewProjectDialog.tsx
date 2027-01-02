import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ProjectForm } from '@/client/lilka/components/molecules/ProjectForm';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';

export interface NewProjectDialogProps {
  onClose: () => void | Promise<unknown>;
  onSubmit: (values: ProjectFormValues) => void | Promise<unknown>;
}

/**
 * NewProjectDialog — floating modal wrapping `ProjectForm`. Behavior
 * (focus, Escape, top layer) comes from the shared Dialog primitive.
 */
export function NewProjectDialog({ onClose, onSubmit }: NewProjectDialogProps) {
  return (
    <Dialog open onClose={onClose} width={560} title={uiText('chat.new.project.77aee6')} description={uiText('projects.hub.dialog.description')}>
      <ProjectForm onSubmit={onSubmit} onCancel={onClose} showInitializeHarnessOption />
    </Dialog>
  );
}
