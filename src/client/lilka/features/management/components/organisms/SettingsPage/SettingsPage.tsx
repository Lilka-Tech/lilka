import type React from 'react';
import { useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { TabItem } from '../../../../cowork/components/molecules/TabItem/TabItem';
import { HistoryPanel } from '../../../../cowork/components/organisms/HistoryPanel/HistoryPanel';
import { GeneralSettings } from '../../../../cowork/components/organisms/SettingsBalloon/GeneralSettings';
import { McpForm } from '../../../../cowork/components/organisms/SettingsBalloon/McpForm';
import { McpSettings } from '../../../../cowork/components/organisms/SettingsBalloon/McpSettings';
import { ModelsSettings } from '../../../../cowork/components/organisms/SettingsBalloon/ModelsSettings';
import { ProvidersSettings } from '../../../../cowork/components/organisms/SettingsBalloon/ProvidersSettings';
import { useMcpForm } from '../../../../cowork/components/organisms/SettingsBalloon/useMcpForm';
import './SettingsPage.css';

type Tab = 'general' | 'providers' | 'models' | 'mcps' | 'history';

export const SettingsPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const { toast, hideToast } = useToast();
  const mcpForm = useMcpForm();

  return (
    <div className="settings-page">
      <div className="settings-page__tabs">
        <TabItem
          label="Geral"
          active={activeTab === 'general'}
          onClick={() => setActiveTab('general')}
        />
        <TabItem
          label="Provedores"
          active={activeTab === 'providers'}
          onClick={() => setActiveTab('providers')}
        />
        <TabItem
          label="Modelos"
          active={activeTab === 'models'}
          onClick={() => setActiveTab('models')}
        />
        <TabItem label="MCPs" active={activeTab === 'mcps'} onClick={() => setActiveTab('mcps')} />
        <TabItem
          label="Histórico"
          active={activeTab === 'history'}
          onClick={() => setActiveTab('history')}
        />
      </div>

      <div className="settings-page__body">
        {activeTab === 'general' && <GeneralSettings />}
        {activeTab === 'providers' && <ProvidersSettings />}
        {activeTab === 'models' && <ModelsSettings />}
        {activeTab === 'mcps' && (
          <div className="mcps-section">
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
