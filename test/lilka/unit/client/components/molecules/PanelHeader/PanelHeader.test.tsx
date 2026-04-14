import { describe, expect, it } from 'bun:test';
import { PanelHeader } from '@/client/lilka/features/cowork/components/molecules/PanelHeader/PanelHeader';

describe('PanelHeader', () => {
  it('exports PanelHeader component', () => {
    expect(PanelHeader).toBeDefined();
    expect(typeof PanelHeader).toBe('function');
  });
});
