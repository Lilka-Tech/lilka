import type React from 'react';
import { useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import {
  GeneralSettings,
  HistoryPanel,
  McpForm,
  McpSettings,
  ModelsSettings,
  ProvidersSettings,
  useMcpForm,
} from '@/client/lilka/features/cowork/components/organisms';
import { cn } from '@/client/lilka/lib/utils';

type Tab = 'general' | 'providers' | 'models' | 'mcps' | 'history';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'general', label: 'Geral' },
  { id: 'providers', label: 'Provedores' },
  { id: 'models', label: 'Modelos' },
  { id: 'mcps', label: 'MCPs' },
  { id: 'history', label: 'Histórico' },
];

export const SettingsPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const { toast, hideToast } = useToast();
  const mcpForm = useMcpForm();

  return (
    <div className="flex h-full flex-col overflow-auto bg-bg px-8 py-6">
      <div className="mb-6 flex flex-shrink-0 gap-0 border-b border-border">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                '-mb-px cursor-pointer select-none whitespace-nowrap border-0 border-b-2 border-transparent bg-transparent px-4 py-2 font-sans text-sm transition-colors duration-fast ease-out',
                isActive ? 'border-b-accent text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="max-w-[680px] flex-1 overflow-auto">
        {activeTab === 'general' && <GeneralSettings />}
        {activeTab === 'providers' && <ProvidersSettings />}
        {activeTab === 'models' && <ModelsSettings />}
        {activeTab === 'mcps' && (
          <div className="mcps-section divide-y divide-border">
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

      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ConfirmDialog {...mcpForm.confirmDialogProps} />
    </div>
  );
};
