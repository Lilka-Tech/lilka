import type React from 'react';
import { useEffect, useState } from 'react';
import { Typography } from '@/client/lilka/components/ui/typography';
import { Button } from '@/client/lilka/components/ui/button';
import { useCommandExecution } from '@client/lilka/features/cowork/hooks/useExecution';

interface CommandExecutionModalProps {
  commandId: string;
  commandName: string;
  agentId: string;
  inputTemplate?: string;
  onClose: () => void;
}

export const CommandExecutionModal: React.FC<CommandExecutionModalProps> = ({ commandId, commandName, agentId, inputTemplate, onClose }) => {
  const [input, setInput] = useState(inputTemplate || '');
  const [output, setOutput] = useState('');

  const execution = useCommandExecution({
    commandId,
    agentId,
    onChunk: (chunk) => setOutput((prev) => prev + chunk),
    onError: (err) => setOutput(`Erro: ${err.message}`),
  });

  const handleExecute = () => {
    setOutput('');
    execution.execute(input);
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(0,0,0,0.6)]">
      <button type="button" aria-label="Fechar modal" className="absolute inset-0 cursor-default border-0 bg-transparent" onClick={onClose} />
      <section className="relative flex max-h-[80vh] w-[600px] max-w-[90vw] flex-col overflow-hidden rounded-lg border border-[var(--outline-variant)] bg-[hsl(var(--surface-container-high))]">
        <div className="flex items-center justify-between border-b border-[var(--outline-variant)] px-[var(--spacing-6)] py-[var(--spacing-4)]">
          <Typography variant="title">Executar: {commandName}</Typography>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Fechar
          </Button>
        </div>
        <div className="flex flex-col gap-[var(--spacing-4)] overflow-y-auto p-[var(--spacing-6)]">
          <Typography variant="label" color="surface-variant">
            Input
          </Typography>
          <textarea
            className="min-h-[80px] resize-y rounded-sm border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] p-[var(--spacing-3)] font-sans text-sm text-[var(--on-surface)] focus:border-accent focus:outline-none"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Digite o input para o comando..."
            disabled={execution.isExecuting}
          />
          <Button variant="primary" onClick={handleExecute} disabled={execution.isExecuting || !input.trim()}>
            {execution.isExecuting ? 'Executando...' : 'Executar'}
          </Button>
          {output && (
            <div className="flex flex-col gap-[var(--spacing-2)]">
              <Typography variant="label" color="surface-variant">
                Saída:
              </Typography>
              <pre className="m-0 max-h-[300px] overflow-y-auto whitespace-pre-wrap break-words rounded-sm bg-[hsl(var(--surface-container))] p-[var(--spacing-4)] text-sm text-[var(--on-surface)]">
                {output}
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
