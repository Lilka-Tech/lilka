import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/code/components/organisms/CodeChatPanel/CodeChatPanel.tsx'), 'utf-8');

describe('CodeChatPanel streaming controls', () => {
  it('wires the stopGeneration hook action into visible stop controls', () => {
    const code = source();
    expect(code).toContain('stopGeneration');
    expect(code).toContain('const handleStop = useCallback');
    expect(code).toContain('onClick={handleStop}');
    expect(code).toContain('aria-label="Parar geração"');
  });

  it('only renders the spec flow for agency selections', () => {
    const code = source();
    expect(code).toContain('const isAgencySelection = selection?.type ===');
    expect(code).toContain('isAgencySelection');
    expect(code).toContain('AgencyTaskWorkspace');
  });

  it('uses target-specific composer copy for agent and agency chats', () => {
    const code = source();
    expect(code).toContain('const composerPlaceholder =');
    expect(code).toContain('Descreva a tarefa para o agente');
  });
});
