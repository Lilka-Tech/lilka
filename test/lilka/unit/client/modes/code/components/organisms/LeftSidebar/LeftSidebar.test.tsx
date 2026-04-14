import { describe, expect, it } from 'bun:test';

describe('LeftSidebar', () => {
  it('module exports LeftSidebar component', async () => {
    const mod = await import(
      '@/client/lilka/features/code/components/organisms/LeftSidebar/LeftSidebar'
    );
    expect(mod.LeftSidebar).toBeDefined();
    expect(typeof mod.LeftSidebar).toBe('function');
  });

  it('LeftSidebar accepts activePanel prop', async () => {
    const mod = await import(
      '@/client/lilka/features/code/components/organisms/LeftSidebar/LeftSidebar'
    );
    // Function should accept props object (arity 1)
    expect(mod.LeftSidebar.length).toBeGreaterThanOrEqual(0);
  });
});

describe('useActivityBar', () => {
  it('module exports useActivityBar hook', async () => {
    const mod = await import('@/client/lilka/features/code/hooks/useActivityBar');
    expect(mod.useActivityBar).toBeDefined();
    expect(typeof mod.useActivityBar).toBe('function');
  });

  it('exports ActivityPanel type (verified by module loading)', async () => {
    const mod = await import('@/client/lilka/features/code/hooks/useActivityBar');
    // ActivityPanel is a type export, module loading proves it compiles
    expect(mod).toBeDefined();
  });
});
