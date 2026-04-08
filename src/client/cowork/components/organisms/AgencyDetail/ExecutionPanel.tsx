import type React from 'react';
import { Button } from '@/client/shared/components/atoms/Button';
import { Typography } from '@/client/shared/components/atoms/Typography';

interface ExecutionPanelProps {
  input: string;
  output: string;
  isExecuting: boolean;
  onInputChange: (value: string) => void;
  onExecute: () => void;
}

export const ExecutionPanel: React.FC<ExecutionPanelProps> = ({
  input,
  output,
  isExecuting,
  onInputChange,
  onExecute,
}) => {
  return (
    <div className="execution-panel">
      <Typography variant="label" color="surface-variant">
        Input de Execução
      </Typography>
      <textarea
        className="execution-input"
        value={input}
        onChange={(e) => onInputChange(e.target.value)}
        placeholder="Digite o input para a agência..."
        disabled={isExecuting}
      />
      <Button variant="primary" onClick={onExecute} disabled={isExecuting || !input}>
        {isExecuting ? 'Executando...' : 'Executar Agência'}
      </Button>
      {output && (
        <div className="execution-output">
          <Typography variant="label" color="surface-variant">
            Saída:
          </Typography>
          <pre>{output}</pre>
        </div>
      )}
    </div>
  );
};
