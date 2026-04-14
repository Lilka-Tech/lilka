import { describe, expect, it } from 'bun:test';
import { FileItem } from '@/client/lilka/features/cowork/components/molecules/FileItem/FileItem';

describe('FileItem', () => {
  it('exports FileItem component', () => {
    expect(FileItem).toBeDefined();
    expect(typeof FileItem).toBe('function');
  });
});
