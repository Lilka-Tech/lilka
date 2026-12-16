import { ResourceModelsSelectorPanel } from '@/client/lilka/features/workshop/components/ResourceModelsSelectorPanel';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsHookModelsConfig } from '@/shared/dotagents-sdk';

interface HookModelsSelectorPanelProps {
  scope: 'user' | 'project';
  projectId: string | null;
  packSlug: string;
  hookSlug?: string | null;
  currentModels?: DotAgentsHookModelsConfig | null;
  readOnly?: boolean;
  compact?: boolean;
  onSaved?: () => void;
  toast: {
    showSuccess: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

export function HookModelsSelectorPanel({
  scope,
  projectId,
  packSlug,
  hookSlug = null,
  currentModels = null,
  readOnly = false,
  compact = false,
  onSaved,
  toast,
}: HookModelsSelectorPanelProps) {
  const updateModels = trpc.hookConfigurationRouter.updateDotAgentsHookModels.useMutation({
    onSuccess: () => {
      toast.showSuccess(hookSlug ? `Modelos do hook "${hookSlug}" salvos.` : `Modelos do pacote "${packSlug}" salvos.`);
      onSaved?.();
    },
    onError: (err) => toast.showError(err.message),
  });

  return (
    <ResourceModelsSelectorPanel
      resourceKind="hook"
      isItemLevel={Boolean(hookSlug)}
      packSlug={packSlug}
      itemSlug={hookSlug}
      currentModels={currentModels}
      readOnly={readOnly}
      compact={compact}
      isSaving={updateModels.isPending}
      onSave={(models) => {
        updateModels.mutate({
          scope,
          projectId: scope === 'project' ? projectId : null,
          packSlug,
          hookSlug,
          models,
        });
      }}
    />
  );
}
