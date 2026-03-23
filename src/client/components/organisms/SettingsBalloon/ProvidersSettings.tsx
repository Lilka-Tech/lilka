import type React from 'react';
import { Button } from '../../atoms/Button/Button';
import { FormField } from '../../molecules/FormField/FormField';

export const ProvidersSettings: React.FC = () => {
  return (
    <div className="settings-section">
      <div className="settings-form">
        <FormField label="OpenAI API Key" placeholder="sk-..." type="password" id="openai-key" />
        <FormField
          label="Anthropic API Key"
          placeholder="sk-ant-..."
          type="password"
          id="anthropic-key"
        />
      </div>
      <Button variant="primary" fullWidth>
        Salvar Provedores
      </Button>
    </div>
  );
};
