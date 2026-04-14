import { describe, expect, it } from 'bun:test';
import { CommandInputMolecule } from '@/client/lilka/features/cowork/components/molecules/CommandInput/CommandInputMolecule';

describe('CommandInputMolecule', () => {
  it('exports CommandInputMolecule component', () => {
    expect(CommandInputMolecule).toBeDefined();
    expect(typeof CommandInputMolecule).toBe('function');
  });
});
