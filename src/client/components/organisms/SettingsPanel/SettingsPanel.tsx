import type React from 'react';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { FormField } from '../../molecules/FormField/FormField';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import './SettingsPanel.css';

export const SettingsPanel: React.FC = () => {
  return (
    <div className="lilka-settings-panel">
      <PanelHeader title="Configurações & Provedores" icon="folder" />
      <div className="settings-content">
        <Typography variant="body" color="surface-variant" className="settings-desc">
          Gerencie suas chaves de API, preferências de usuário, provedores MCP e Triggers.
        </Typography>

        <div className="settings-section">
          <Typography variant="title">Provedores (LLMs)</Typography>
          <div className="settings-form">
            <FormField label="OpenAI API Key" placeholder="sk-..." type="password" />
            <FormField label="Anthropic API Key" placeholder="sk-ant-..." type="password" />
          </div>
          <Button variant="primary">Salvar Provedores</Button>
        </div>

        <div className="settings-section">
          <Typography variant="title">Integração MCP</Typography>
          <div className="settings-form">
            <FormField label="Stitch MCP Server URL" placeholder="http://localhost:8080" />
            <FormField label="Github MCP Token" placeholder="ghp_..." type="password" />
          </div>
          <Button variant="secondary">Testar Conexões</Button>
        </div>
      </div>
    </div>
  );
};
