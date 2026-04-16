import { describe, expect, it } from 'bun:test';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';

describe('FormField', () => {
  it('exports FormField component', () => {
    expect(FormField).toBeDefined();
    expect(typeof FormField).toBe('function');
  });
});
