import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Select } from '@/client/lilka/components/molecules/Select';
import { Button } from '@/client/lilka/components/ui/button';
import { Input } from '@/client/lilka/components/ui/input';
import type { AgencyDto } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import { DirectoryPicker } from './DirectoryPicker';
import { useAgencySettings } from './useAgencySettings';

const rowCls = 'flex items-end gap-[var(--spacing-3)]';
const fieldCls = 'flex flex-1 flex-col gap-[var(--spacing-1)]';
const labelCls =
  'flex items-center gap-[var(--spacing-1)] text-sm text-[var(--on-surface-variant)]';
const checkboxCls =
  'flex cursor-pointer items-center gap-[var(--spacing-2)] whitespace-nowrap text-sm text-[var(--on-surface)]';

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
    <div className="flex flex-col gap-[var(--spacing-3)] rounded-md border border-[var(--outline-variant)] bg-[hsl(var(--surface-container-low))] p-[var(--spacing-4)]">
      <div className={rowCls}>
        <div className={`${fieldCls} flex-[0.7]`}>
          <span className={labelCls}>Nome</span>
          <Input
            fullWidth
            value={agencyForm.name}
            onChange={(e) => handleAgencyChange('name', e.target.value)}
          />
        </div>
        <div className={fieldCls}>
          <span className={labelCls}>Descrição</span>
          <Input
            fullWidth
            value={agencyForm.description}
            onChange={(e) => handleAgencyChange('description', e.target.value)}
          />
        </div>
      </div>

      <div className={rowCls}>
        <div className={fieldCls}>
          <span className={labelCls}>
            <Icon name="folder" size={14} /> Pasta de Saída
          </span>
          <div className="flex gap-[var(--spacing-2)]">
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
        <div className={`${fieldCls} max-w-[120px]`}>
          <span className={labelCls}>Formato</span>
          <Select
            fullWidth
            value={agencyForm.outputFormat}
            onValueChange={(val) => handleAgencyChange('outputFormat', val)}
            options={[
              { value: 'md', label: 'Markdown (.md)' },
              { value: 'txt', label: 'Texto (.txt)' },
              { value: 'json', label: 'JSON (.json)' },
            ]}
          />
        </div>
      </div>

      <div className={rowCls}>
        <div className={fieldCls}>
          <span className={labelCls}>Agência Pai</span>
          <Select
            fullWidth
            value={agencyForm.parentAgencyId}
            onValueChange={(val) => handleAgencyChange('parentAgencyId', val)}
            placeholder="Nenhuma"
            options={parentOptions.map((a) => ({ value: a.id, label: a.name }))}
          />
        </div>
        <div className="flex min-w-fit flex-none flex-col justify-end gap-[var(--spacing-1)]">
          <label className={checkboxCls}>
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
      <div className="border-t border-[var(--outline-variant)] pt-[var(--spacing-2)]">
        <label className={checkboxCls}>
          <input
            type="checkbox"
            checked={showTrigger}
            onChange={(e) => handleToggleTrigger(e.target.checked)}
          />
          Habilitar Trigger (File Watcher)
        </label>
      </div>

      {showTrigger && (
        <div className="flex flex-col gap-[var(--spacing-3)] rounded-sm border border-dashed border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] p-[var(--spacing-3)]">
          <div className={rowCls}>
            <div className={fieldCls}>
              <span className={labelCls}>Pasta do Trigger</span>
              <Input
                fullWidth
                value={triggerForm.folderPath}
                onChange={(e) => handleTriggerChange('folderPath', e.target.value)}
                placeholder="/pasta/monitorada"
              />
            </div>
            <div className={fieldCls}>
              <span className={labelCls}>Padrão de Arquivo (regex)</span>
              <Input
                fullWidth
                value={triggerForm.filePattern}
                onChange={(e) => handleTriggerChange('filePattern', e.target.value)}
                placeholder="Ex: \.csv$"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-[var(--spacing-4)]">
            <label className={checkboxCls}>
              <input
                type="checkbox"
                checked={triggerForm.isActive}
                onChange={(e) => handleTriggerChange('isActive', e.target.checked)}
              />
              Ativo
            </label>
            <label className={checkboxCls}>
              <input
                type="checkbox"
                checked={triggerForm.watchForAdditions}
                onChange={(e) => handleTriggerChange('watchForAdditions', e.target.checked)}
              />
              Observar adições
            </label>
            <label className={checkboxCls}>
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
        <div className="flex justify-end border-t border-[var(--outline-variant)] pt-[var(--spacing-2)]">
          <Button variant="primary" size="sm" onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Salvando...' : 'Salvar Configurações'}
          </Button>
        </div>
      )}
    </div>
  );
};
