import type React from 'react';
import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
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
import './SettingsBalloon.css';

export interface SettingsBalloonProps {
  isOpen: boolean;
  onClose: () => void;
}

type Tab = 'general' | 'providers' | 'models' | 'mcps' | 'history';

export const SettingsBalloon: React.FC<SettingsBalloonProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<Tab>('general');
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
          <TabItem
            label="MCPs"
            active={activeTab === 'mcps'}
            onClick={() => setActiveTab('mcps')}
          />
          <TabItem
            label="Histórico"
            active={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
          />
        </div>

        <div className="settings-balloon-body">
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
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ConfirmDialog {...mcpForm.confirmDialogProps} />
    </div>
  );
};
