import type React from 'react';
import { useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { Typography } from '@/client/lilka/components/ui/typography';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { HistoryPanel } from '../HistoryPanel/HistoryPanel';
import { GeneralSettings } from './GeneralSettings';
import { McpForm } from './McpForm';
import { McpSettings } from './McpSettings';
import { ModelsSettings } from './ModelsSettings';
import { ProvidersSettings } from './ProvidersSettings';
import { useMcpForm } from './useMcpForm';

export interface SettingsBalloonProps {
  isOpen: boolean;
  onClose: () => void;
}

type Tab = 'general' | 'providers' | 'models' | 'mcps' | 'history';

export const SettingsBalloon: React.FC<SettingsBalloonProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const { toast, hideToast } = useToast();
  const mcpForm = useMcpForm();

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[rgba(12,14,16,0.7)] p-[var(--spacing-4)] backdrop-blur-sm">
      <button type="button" aria-label="Fechar configurações" className="absolute inset-0 cursor-default border-0 bg-transparent" onClick={onClose} />
      <section className="relative flex max-h-[80vh] w-full max-w-[720px] animate-scale-in flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--outline-variant)] bg-surface-container shadow-[var(--shadow-xl)]">
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--outline-variant)] p-[var(--spacing-6)]">
          <Typography variant="title">Configurações</Typography>
          <button
            type="button"
            className="flex cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent p-[var(--spacing-2)] text-[var(--on-surface-variant)] transition-colors duration-[var(--transition-fast)] hover:bg-surface-container-high hover:text-[var(--on-surface)]"
            onClick={onClose}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="flex shrink-0 gap-[var(--spacing-2)] border-b border-[var(--outline-variant)] px-[var(--spacing-6)]">
          <TabItem label="Geral" active={activeTab === 'general'} onClick={() => setActiveTab('general')} />
          <TabItem label="Provedores" active={activeTab === 'providers'} onClick={() => setActiveTab('providers')} />
          <TabItem label="Modelos" active={activeTab === 'models'} onClick={() => setActiveTab('models')} />
          <TabItem label="MCPs" active={activeTab === 'mcps'} onClick={() => setActiveTab('mcps')} />
          <TabItem label="Histórico" active={activeTab === 'history'} onClick={() => setActiveTab('history')} />
        </div>

        <div className="flex-1 overflow-y-auto p-[var(--spacing-5)]">
          {activeTab === 'general' && <GeneralSettings />}

          {activeTab === 'providers' && <ProvidersSettings />}

          {activeTab === 'models' && <ModelsSettings />}

          {activeTab === 'mcps' && (
            <div className="grid h-full grid-cols-[1fr_1.5fr] gap-[var(--spacing-6)]">
              <McpSettings
                mcps={mcpForm.mcps}
                isLoading={mcpForm.mcpsLoading}
                editingId={mcpForm.editingId}
                onEdit={mcpForm.handleEdit}
                onDelete={mcpForm.handleDelete}
                onNew={mcpForm.resetForm}
              />
              <McpForm
                editingId={mcpForm.editingId}
                formState={mcpForm.formState}
                useJsonMode={mcpForm.useJsonMode}
                jsonError={mcpForm.jsonError}
                isPending={mcpForm.isPending}
                onFormChange={mcpForm.handleFormChange}
                onJsonModeToggle={mcpForm.handleJsonModeToggle}
                onSave={mcpForm.handleSave}
                onCancel={mcpForm.resetForm}
              />
            </div>
          )}

          {activeTab === 'history' && <HistoryPanel />}
        </div>
      </section>
      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ConfirmDialog {...mcpForm.confirmDialogProps} />
    </div>
  );
};
