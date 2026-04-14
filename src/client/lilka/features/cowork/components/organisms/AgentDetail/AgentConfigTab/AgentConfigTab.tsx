import { ModalityBadges } from '@client/lilka/features/cowork/components/atoms/ModalityBadges/ModalityBadges';
import { ModelPicker } from '@client/lilka/features/cowork/components/molecules/ModelPicker/ModelPicker';
import type React from 'react';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import type { AgentConfigState } from '../useAgentConfig';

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

      <div className="agent-config-section">
        <div className="agent-config-section-header">
          <Typography variant="title">Ferramentas</Typography>
          <div className="agent-config-section-actions">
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
        <div className="tool-state-legend">
          <span className="tool-legend-item">
            <span className="tool-legend-dot tool-legend-dot--denied" /> Negado
          </span>
          <span className="tool-legend-item">
            <span className="tool-legend-dot tool-legend-dot--allowed" /> Permitido
          </span>
          <span className="tool-legend-item">
            <span className="tool-legend-dot tool-legend-dot--ask" /> Perguntar
          </span>
        </div>
        <FormField
          placeholder="Filtrar ferramentas..."
          value={toolsFilter}
          onChange={(e) => setToolsFilter(e.target.value)}
        />

        {filteredToolGroups.length > 0 ? (
          filteredToolGroups.map((group) => (
            <div key={group.id} className="tool-group-section">
              <div className="tool-group-header">
                <Typography variant="subtitle">{group.name}</Typography>
                <div className="tool-group-actions">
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
              <div className="agent-chips-list">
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
                      className={`agent-chip agent-chip--tool-${tool.permissionState}`}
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

      <div className="agent-config-section">
        <div className="agent-config-section-header">
          <Typography variant="title">Skills</Typography>
          <div className="agent-config-section-actions">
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
        <div className="tool-state-legend">
          <span className="tool-legend-item">
            <span className="tool-legend-dot tool-legend-dot--denied" /> Desativada
          </span>
          <span className="tool-legend-item">
            <span className="tool-legend-dot tool-legend-dot--allowed" /> Ativada
          </span>
        </div>
        <FormField
          placeholder="Filtrar skills..."
          value={skillsFilter}
          onChange={(e) => setSkillsFilter(e.target.value)}
        />

        {filteredSkillGroups.length > 0 ? (
          filteredSkillGroups.map((group) => (
            <div key={group.id ?? 'ungrouped'} className="tool-group-section">
              <div className="tool-group-header">
                <Typography variant="subtitle">{group.name}</Typography>
                <div className="tool-group-actions">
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
              <div className="agent-chips-list">
                {group.skills.map((skill) => (
                  <button
                    key={skill.id}
                    type="button"
                    className={`agent-chip ${skill.isEnabled ? 'agent-chip--active' : 'agent-chip--inactive'}`}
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

      <div className="agent-actions">
        <Button variant="ghost" onClick={onDelete} style={{ color: 'var(--error)' }}>
          Excluir Agente
        </Button>
      </div>
    </div>
  );
};
