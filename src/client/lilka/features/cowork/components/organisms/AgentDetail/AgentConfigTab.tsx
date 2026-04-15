import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { cn } from '@/client/lilka/lib/utils';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Button } from '@/client/lilka/components/ui/button';
import { ModalityBadges } from '../../ModalityBadges/ModalityBadges';
import { ModelPicker } from '../../ModelPicker/ModelPicker';
import type { AgentConfigState } from './useAgentConfig';

interface ModelValue {
  id: string;
  name?: string;
}

interface AgentConfigTabProps {
  config: AgentConfigState;
  selectedAgentId: string;
  model: ModelValue | null | undefined;
  temperature?: number | null;
  maxTokens?: number | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
  onModelChange: (modelId: string) => void;
  onDelete: () => void;
}

const sectionCls =
  'flex flex-col gap-[var(--spacing-3)] rounded-lg border border-[var(--outline-variant)] p-[var(--spacing-4)]';
const sectionHeaderCls = 'flex items-center justify-between';
const sectionActionsCls = 'flex gap-[var(--spacing-1)]';
const legendCls = 'flex gap-[var(--spacing-4)] mb-[var(--spacing-2)]';
const legendItemCls =
  'flex items-center gap-[var(--spacing-1-5)] text-xs text-[var(--on-surface-variant)]';
const legendDotCls = 'w-[10px] h-[10px] rounded-full';
const chipsListCls = 'grid gap-[var(--spacing-2)] grid-cols-[repeat(auto-fill,minmax(150px,1fr))]';
const chipBase =
  'px-[var(--spacing-4)] py-[var(--spacing-1-5)] text-sm font-medium font-sans rounded-md border bg-transparent cursor-pointer transition-colors text-center break-words';
const chipDefault =
  'border-[var(--outline-variant)] text-[var(--on-surface-variant)] hover:bg-[hsl(var(--surface-container))] hover:border-[var(--outline)] hover:text-[var(--on-surface)]';
const chipDenied =
  'bg-[rgba(244,71,71,0.08)] border-[var(--error)] text-[var(--error)] hover:bg-[rgba(244,71,71,0.12)] hover:brightness-110';
const chipAllowed =
  'bg-[var(--accent-container)] border-accent text-accent hover:brightness-110';
const chipAsk =
  'bg-[var(--warning-container)] border-[var(--warning)] text-[var(--warning)] hover:brightness-110';

const getToolChipClass = (state: 'denied' | 'allowed' | 'ask') => {
  if (state === 'denied') return cn(chipBase, chipDenied);
  if (state === 'allowed') return cn(chipBase, chipAllowed);
  return cn(chipBase, chipAsk);
};

export const AgentConfigTab: React.FC<AgentConfigTabProps> = ({
  config,
  selectedAgentId,
  model,
  temperature,
  maxTokens,
  inputModalities,
  outputModalities,
  onModelChange,
  onDelete,
}) => {
  const {
    models,
    toolsFilter,
    setToolsFilter,
    skillsFilter,
    setSkillsFilter,
    filteredToolGroups,
    filteredSkillGroups,
    handleToolPermissionChange,
    handleAllowAllTools,
    handleDenyAllTools,
    handleAllowGroupTools,
    handleDenyGroupTools,
    handleSkillToggle,
    handleAllowAllSkills,
    handleDisableAllSkills,
    handleActivateGroupSkills,
    handleDeactivateGroupSkills,
  } = config;

  return (
    <div className="flex flex-1 flex-col gap-[var(--spacing-5)] min-h-0 overflow-y-auto p-[var(--spacing-4)]">
      <div className={sectionCls}>
        <Typography variant="title">Modelo</Typography>
        <ModelPicker
          models={models}
          value={model?.id || ''}
          onChange={(modelId) => {
            if (!selectedAgentId) return;
            onModelChange(modelId);
          }}
          placeholder="Selecione um modelo..."
        />
        <div className="flex flex-wrap gap-[var(--spacing-2)]">
          {temperature != null && (
            <Badge label={`Temp: ${temperature}`} variant="outline" size="sm" />
          )}
          {maxTokens != null && (
            <Badge label={`Max Tokens: ${maxTokens}`} variant="outline" size="sm" />
          )}
        </div>
        <ModalityBadges
          inputModalities={inputModalities ?? null}
          outputModalities={outputModalities ?? null}
        />
      </div>

      <div className={sectionCls}>
        <div className={sectionHeaderCls}>
          <Typography variant="title">Ferramentas</Typography>
          <div className={sectionActionsCls}>
            <Button variant="ghost" size="sm" onClick={handleAllowAllTools}>
              Permitir Tudo
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDenyAllTools}
              style={{ color: 'var(--error)' }}
            >
              Negar Tudo
            </Button>
          </div>
        </div>
        <div className={legendCls}>
          <span className={legendItemCls}>
            <span className={cn(legendDotCls, 'bg-[var(--error)]')} /> Negado
          </span>
          <span className={legendItemCls}>
            <span className={cn(legendDotCls, 'bg-accent')} /> Permitido
          </span>
          <span className={legendItemCls}>
            <span className={cn(legendDotCls, 'bg-[var(--warning)]')} /> Perguntar
          </span>
        </div>
        <FormField
          placeholder="Filtrar ferramentas..."
          value={toolsFilter}
          onChange={(e) => setToolsFilter(e.target.value)}
        />

        {filteredToolGroups.length > 0 ? (
          filteredToolGroups.map((group) => (
            <div key={group.id} className="mb-[var(--spacing-4)]">
              <div className="mb-[var(--spacing-2)] flex items-center justify-between">
                <Typography variant="subtitle">{group.name}</Typography>
                <div className="flex gap-[var(--spacing-2)]">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleAllowGroupTools(group.slug)}
                  >
                    Permitir Todas
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDenyGroupTools(group.slug)}
                    style={{ color: 'var(--error)' }}
                  >
                    Negar Todas
                  </Button>
                </div>
              </div>
              <div className={chipsListCls}>
                {group.tools.map((tool) => {
                  const nextState =
                    tool.permissionState === 'denied'
                      ? 'allowed'
                      : tool.permissionState === 'allowed'
                        ? 'ask'
                        : 'denied';
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      className={getToolChipClass(tool.permissionState)}
                      onClick={() => handleToolPermissionChange(tool.id, nextState)}
                      title={`${tool.name}: ${tool.permissionState === 'denied' ? 'Negado' : tool.permissionState === 'allowed' ? 'Permitido' : 'Perguntar'}`}
                    >
                      {tool.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        ) : (
          <Typography variant="body" color="surface-variant">
            Nenhuma ferramenta disponivel.
          </Typography>
        )}
      </div>

      <div className={sectionCls}>
        <div className={sectionHeaderCls}>
          <Typography variant="title">Skills</Typography>
          <div className={sectionActionsCls}>
            <Button variant="ghost" size="sm" onClick={handleAllowAllSkills}>
              Ativar Tudo
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDisableAllSkills}
              style={{ color: 'var(--error)' }}
            >
              Desativar Tudo
            </Button>
          </div>
        </div>
        <div className={legendCls}>
          <span className={legendItemCls}>
            <span className={cn(legendDotCls, 'bg-[var(--error)]')} /> Desativada
          </span>
          <span className={legendItemCls}>
            <span className={cn(legendDotCls, 'bg-accent')} /> Ativada
          </span>
        </div>
        <FormField
          placeholder="Filtrar skills..."
          value={skillsFilter}
          onChange={(e) => setSkillsFilter(e.target.value)}
        />

        {filteredSkillGroups.length > 0 ? (
          filteredSkillGroups.map((group) => (
            <div key={group.id ?? 'ungrouped'} className="mb-[var(--spacing-4)]">
              <div className="mb-[var(--spacing-2)] flex items-center justify-between">
                <Typography variant="subtitle">{group.name}</Typography>
                <div className="flex gap-[var(--spacing-2)]">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleActivateGroupSkills(group.id)}
                  >
                    Ativar Todas
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeactivateGroupSkills(group.id)}
                    style={{ color: 'var(--error)' }}
                  >
                    Desativar Todas
                  </Button>
                </div>
              </div>
              <div className={chipsListCls}>
                {group.skills.map((skill) => (
                  <button
                    key={skill.id}
                    type="button"
                    className={cn(chipBase, skill.isEnabled ? chipAllowed : chipDenied)}
                    onClick={() => handleSkillToggle(skill.id, !skill.isEnabled)}
                  >
                    {skill.name}
                  </button>
                ))}
              </div>
            </div>
          ))
        ) : (
          <Typography variant="body" color="surface-variant">
            Nenhuma skill disponivel.
          </Typography>
        )}
      </div>

      <div className="flex gap-[var(--spacing-3)]">
        <Button variant="ghost" onClick={onDelete} style={{ color: 'var(--error)' }}>
          Excluir Agente
        </Button>
      </div>
    </div>
  );
};
