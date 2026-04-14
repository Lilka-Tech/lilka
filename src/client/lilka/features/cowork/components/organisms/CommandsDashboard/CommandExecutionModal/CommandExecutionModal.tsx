import { useCommandExecution } from '@client/lilka/features/cowork/hooks/useExecution';
import type React from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import './CommandExecutionModal.css';

interface CommandExecutionModalProps {
  commandId: string;
  commandName: string;
  agentId: string;
  inputTemplate?: string;
  onClose: () => void;
}

export const CommandExecutionModal: React.FC<CommandExecutionModalProps> = ({
  commandId,
  commandName,
  agentId,
  inputTemplate,
  onClose,
}) => {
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

  return (
    <div className="command-execution-overlay" onClick={onClose}>
      <div className="command-execution-modal" onClick={(e) => e.stopPropagation()}>
        <div className="command-execution-header">
          <Typography variant="title">Executar: {commandName}</Typography>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Fechar
          </Button>
        </div>
        <div className="command-execution-body">
          <Typography variant="label" color="surface-variant">
            Input
          </Typography>
          <textarea
            className="command-execution-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Digite o input para o comando..."
            disabled={execution.isExecuting}
          />
          <Button
            variant="primary"
            onClick={handleExecute}
            disabled={execution.isExecuting || !input.trim()}
          >
            {execution.isExecuting ? 'Executando...' : 'Executar'}
          </Button>
          {output && (
            <div className="command-execution-output">
              <Typography variant="label" color="surface-variant">
                Saída:
              </Typography>
              <pre>{output}</pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
