import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Button } from '@/client/lilka/components/ui/button';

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
    <div className="flex flex-col gap-[var(--spacing-3)]">
      <Typography variant="label" color="surface-variant">
        Input de Execução
      </Typography>
      <textarea
        className="box-border min-h-[60px] w-full resize-y rounded-sm border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] p-[var(--spacing-3)] text-sm text-[var(--on-surface)] font-sans focus:border-accent focus:outline-none"
        value={input}
        onChange={(e) => onInputChange(e.target.value)}
        placeholder="Digite o input para a agência..."
        disabled={isExecuting}
      />
      <Button variant="primary" onClick={onExecute} disabled={isExecuting || !input}>
        {isExecuting ? 'Executando...' : 'Executar Agência'}
      </Button>
      {output && (
        <div className="max-h-[300px] overflow-y-auto rounded-sm bg-[hsl(var(--surface-container))] p-[var(--spacing-3)]">
          <Typography variant="label" color="surface-variant">
            Saída:
          </Typography>
          <pre className="m-0 whitespace-pre-wrap break-words font-mono text-sm text-[var(--on-surface)]">
            {output}
          </pre>
        </div>
      )}
    </div>
  );
};
