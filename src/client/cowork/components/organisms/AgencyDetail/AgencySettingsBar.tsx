import type React from 'react';
import type { AgencyDto } from '@/server/modules/lilka/agencies/inbound/dtos/agency.dtos';
import { Button } from '@/client/shared/components/atoms/Button';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { Input } from '@/client/shared/components/atoms/Input';
import { Select } from '@/client/shared/components/atoms/Select';
import { DirectoryPicker } from './DirectoryPicker';
import { useAgencySettings } from './useAgencySettings';
import './AgencySettingsBar.css';

interface AgencySettingsBarProps {
  agency: AgencyDto;
  agencyId: string;
}

export const AgencySettingsBar: React.FC<AgencySettingsBarProps> = ({ agency, agencyId }) => {
  const {
    agencyForm,
    triggerForm,
    showTrigger,
    isDirty,
    isSaving,
    showBrowser,
    browsePath,
    directories,
    parentOptions,
    handleAgencyChange,
    handleTriggerChange,
    handleSave,
    handleToggleTrigger,
    handleToggleBrowser,
    handleNavigateUp,
    handleSelectDirectory,
    onNavigate,
  } = useAgencySettings(agencyId, agency);

  return (
    <div className="agency-settings-bar">
      <div className="settings-row">
        <div className="settings-field settings-field--name">
          <span className="settings-label">Nome</span>
          <Input
            fullWidth
            value={agencyForm.name}
            onChange={(e) => handleAgencyChange('name', e.target.value)}
          />
        </div>
        <div className="settings-field">
          <span className="settings-label">Descrição</span>
          <Input
            fullWidth
            value={agencyForm.description}
            onChange={(e) => handleAgencyChange('description', e.target.value)}
          />
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-field">
          <span className="settings-label">
            <Icon name="folder" size={14} /> Pasta de Saída
          </span>
          <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
            <Input
              fullWidth
              value={agencyForm.outputPath}
              onChange={(e) => handleAgencyChange('outputPath', e.target.value)}
              placeholder="/caminho/de/saida"
            />
            <Button variant="ghost" size="sm" onClick={handleToggleBrowser}>
              <Icon name="folder" size={14} />
            </Button>
          </div>
          {showBrowser && (
            <DirectoryPicker
              browsePath={browsePath}
              directories={directories}
              onNavigate={onNavigate}
              onNavigateUp={handleNavigateUp}
              onSelect={handleSelectDirectory}
            />
          )}
        </div>
        <div className="settings-field" style={{ maxWidth: 120 }}>
          <span className="settings-label">Formato</span>
          <Select
            fullWidth
            value={agencyForm.outputFormat}
            onChange={(e) => handleAgencyChange('outputFormat', e.target.value)}
          >
            <option value="md">Markdown (.md)</option>
            <option value="txt">Texto (.txt)</option>
            <option value="json">JSON (.json)</option>
          </Select>
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-field">
          <span className="settings-label">Agência Pai</span>
          <Select
            fullWidth
            value={agencyForm.parentAgencyId}
            onChange={(e) => handleAgencyChange('parentAgencyId', e.target.value)}
          >
            <option value="">Nenhuma</option>
            {parentOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="settings-field settings-field--checkbox">
          <label className="settings-checkbox">
            <input
              type="checkbox"
              checked={agencyForm.enableDirectChat}
              onChange={(e) => handleAgencyChange('enableDirectChat', e.target.checked)}
            />
            Chat Direto
          </label>
        </div>
      </div>

      {/* Trigger Section */}
      <div className="settings-trigger-toggle">
        <label className="settings-checkbox">
          <input
            type="checkbox"
            checked={showTrigger}
            onChange={(e) => handleToggleTrigger(e.target.checked)}
          />
          Habilitar Trigger (File Watcher)
        </label>
      </div>

      {showTrigger && (
        <div className="settings-trigger">
          <div className="settings-row">
            <div className="settings-field">
              <span className="settings-label">Pasta do Trigger</span>
              <Input
                fullWidth
                value={triggerForm.folderPath}
                onChange={(e) => handleTriggerChange('folderPath', e.target.value)}
                placeholder="/pasta/monitorada"
              />
            </div>
            <div className="settings-field">
              <span className="settings-label">Padrão de Arquivo (regex)</span>
              <Input
                fullWidth
                value={triggerForm.filePattern}
                onChange={(e) => handleTriggerChange('filePattern', e.target.value)}
                placeholder="Ex: \.csv$"
              />
            </div>
          </div>
          <div className="settings-trigger-checks">
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={triggerForm.isActive}
                onChange={(e) => handleTriggerChange('isActive', e.target.checked)}
              />
              Ativo
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={triggerForm.watchForAdditions}
                onChange={(e) => handleTriggerChange('watchForAdditions', e.target.checked)}
              />
              Observar adições
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={triggerForm.watchForModifications}
                onChange={(e) => handleTriggerChange('watchForModifications', e.target.checked)}
              />
              Observar modificações
            </label>
          </div>
        </div>
      )}

      {isDirty && (
        <div className="settings-save-row">
          <Button variant="primary" size="sm" onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Salvando...' : 'Salvar Configurações'}
          </Button>
        </div>
      )}
    </div>
  );
};
