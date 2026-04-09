import { describe, expect, it } from 'bun:test';
import { CommandInputMolecule } from '@/client/lilka/modes/cowork/components/molecules/CommandInput/CommandInputMolecule';

describe('CommandInputMolecule', () => {
  it('exports CommandInputMolecule component', () => {
    expect(CommandInputMolecule).toBeDefined();
    expect(typeof CommandInputMolecule).toBe('function');
  });
});
