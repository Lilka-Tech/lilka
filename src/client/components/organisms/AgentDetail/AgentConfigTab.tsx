import type React from 'react';
import { Badge } from '../../atoms/Badge/Badge';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';
import { ModelPicker } from '../../molecules/ModelPicker/ModelPicker';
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
  onModelChange: (modelId: string) => void;
  onDelete: () => void;
}

export const AgentConfigTab: React.FC<AgentConfigTabProps> = ({
  config,
  selectedAgentId,
  model,
  temperature,
  maxTokens,
  onModelChange,
  onDelete,
}) => {
  const {
    models,
    toolsFilter,
    setToolsFilter,
    skillsFilter,
    setSkillsFilter,
    filteredTools,
    filteredSkills,
    getToolState,
    handleToolPermissionChange,
    handleAllowAllTools,
    handleDenyAllTools,
    agentSkills,
    handleSkillToggle,
    handleAllowAllSkills,
    handleDisableAllSkills,
  } = config;

  return (
    <div className="agent-tab-content agent-config-tab">
      <div className="agent-config-section">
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
        <div className="agent-info-badges">
          {temperature != null && <Badge label={`Temp: ${temperature}`} variant="outline" size="sm" />}
          {maxTokens != null && (
            <Badge label={`Max Tokens: ${maxTokens}`} variant="outline" size="sm" />
          )}
        </div>
      </div>

      <div className="agent-config-section">
        <div className="agent-config-section-header">
          <Typography variant="title">Ferramentas</Typography>
          <div className="agent-config-section-actions">
            <Button variant="ghost" size="sm" onClick={handleAllowAllTools}>
              Permitir Tudo
            </Button>
            <Button variant="ghost" size="sm" onClick={handleDenyAllTools} style={{ color: 'var(--error)' }}>
              Negar Tudo
            </Button>
          </div>
        </div>
        <div className="tool-state-legend">
          <span className="tool-legend-item"><span className="tool-legend-dot tool-legend-dot--denied" /> Negado</span>
          <span className="tool-legend-item"><span className="tool-legend-dot tool-legend-dot--allowed" /> Permitido</span>
          <span className="tool-legend-item"><span className="tool-legend-dot tool-legend-dot--ask" /> Perguntar</span>
        </div>
        <FormField
          placeholder="Filtrar ferramentas..."
          value={toolsFilter}
          onChange={(e) => setToolsFilter(e.target.value)}
        />
        <div className="agent-chips-list">
          {filteredTools.length > 0 ? (
            filteredTools.map((tool) => {
              const state = getToolState(tool.id);
              const nextState = state === 'denied' ? 'allowed' : state === 'allowed' ? 'ask' : 'denied';
              return (
                <button
                  key={tool.id}
                  type="button"
                  className={`agent-chip agent-chip--tool-${state}`}
                  onClick={() => handleToolPermissionChange(tool.id, nextState)}
                  title={`${tool.name}: ${state === 'denied' ? 'Negado' : state === 'allowed' ? 'Permitido' : 'Perguntar'}`}
                >
                  {tool.name}
                </button>
              );
            })
          ) : (
            <Typography variant="body" color="surface-variant">Nenhuma ferramenta disponivel.</Typography>
          )}
        </div>
      </div>

      <div className="agent-config-section">
        <div className="agent-config-section-header">
          <Typography variant="title">Skills</Typography>
          <div className="agent-config-section-actions">
            <Button variant="ghost" size="sm" onClick={handleAllowAllSkills}>
              Ativar Tudo
            </Button>
            <Button variant="ghost" size="sm" onClick={handleDisableAllSkills} style={{ color: 'var(--error)' }}>
              Desativar Tudo
            </Button>
          </div>
        </div>
        <div className="tool-state-legend">
          <span className="tool-legend-item"><span className="tool-legend-dot tool-legend-dot--denied" /> Desativada</span>
          <span className="tool-legend-item"><span className="tool-legend-dot tool-legend-dot--allowed" /> Ativada</span>
        </div>
        <FormField
          placeholder="Filtrar skills..."
          value={skillsFilter}
          onChange={(e) => setSkillsFilter(e.target.value)}
        />
        <div className="agent-chips-list">
          {filteredSkills.length > 0 ? (
            filteredSkills.map((skill) => {
              const isEnabled = agentSkills.some((item) => item.id === skill.id);
              return (
                <button
                  key={skill.id}
                  type="button"
                  className={`agent-chip ${isEnabled ? 'agent-chip--active' : 'agent-chip--inactive'}`}
                  onClick={() => handleSkillToggle(skill.id, !isEnabled)}
                >
                  {skill.name}
                </button>
              );
            })
          ) : (
            <Typography variant="body" color="surface-variant">Nenhuma skill disponivel.</Typography>
          )}
        </div>
      </div>

      <div className="agent-actions">
        <Button variant="ghost" onClick={onDelete} style={{ color: 'var(--error)' }}>
          Excluir Agente
        </Button>
      </div>
    </div>
  );
};
