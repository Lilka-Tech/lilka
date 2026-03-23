import type React from 'react';
import { useState } from 'react';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { TabItem } from '../../molecules/TabItem/TabItem';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { McpForm } from './McpForm';
import { McpSettings } from './McpSettings';
import { ProvidersSettings } from './ProvidersSettings';
import { useMcpForm } from './useMcpForm';
import './SettingsBalloon.css';

export interface SettingsBalloonProps {
  isOpen: boolean;
  onClose: () => void;
}

type Tab = 'providers' | 'mcps';

export const SettingsBalloon: React.FC<SettingsBalloonProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<Tab>('providers');
  const { toast, hideToast } = useToast();
  const mcpForm = useMcpForm();

  if (!isOpen) return null;

  return (
    <div className="lilka-settings-overlay" onClick={onClose}>
      <div className="lilka-settings-balloon" onClick={(e) => e.stopPropagation()}>
        <div className="settings-balloon-header">
          <Typography variant="title">Configurações</Typography>
          <button type="button" className="balloon-close-btn" onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="settings-tabs">
          <TabItem
            label="Provedores"
            active={activeTab === 'providers'}
            onClick={() => setActiveTab('providers')}
          />
          <TabItem
            label="MCPs"
            active={activeTab === 'mcps'}
            onClick={() => setActiveTab('mcps')}
          />
        </div>

        <div className="settings-balloon-body">
          {activeTab === 'providers' && <ProvidersSettings />}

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
        </div>
      </div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
