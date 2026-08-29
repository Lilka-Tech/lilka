import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Marketplace and Harness editorial UI contract', () => {
  it('keeps shared shell changes opt-in', () => {
    const contentShell = read('src/client/lilka/components/shells/ContentShell.tsx');
    const contextNav = read('src/client/lilka/components/shells/ContextNav.tsx');
    const resourceExplorer = read('src/client/lilka/components/shells/ResourceExplorer.tsx');

    for (const source of [contentShell, contextNav, resourceExplorer]) {
      expect(source).toContain("variant?: 'default' | 'editorial'");
      expect(source).toContain("variant = 'default'");
    }
  });

  it('uses the editorial marketplace while keeping one install action in the header', () => {
    const layout = read('src/client/lilka/features/console/views/MarketView/MarketplaceLayout.tsx');
    const detail = read('src/client/lilka/features/console/views/MarketView/MarketplaceDetailPanel.tsx');

    expect(layout).toContain('variant="editorial"');
    expect(layout).toContain('badge={item.active');
    expect(layout).toContain('selectedItem.active');
    expect(detail).toContain('onPreview: (item: MarketItem) => void');
    expect(detail).not.toContain('onInstall: (item: MarketItem) => void');
    expect(detail).not.toContain('onClick={() => onInstall(item)}');
  });

  it('keeps Harness routes while making navigation adaptive and Workshop types integrated', () => {
    const layout = read('src/client/lilka/features/projects/harness/HarnessLayout.tsx');
    const shell = read('src/client/lilka/features/projects/harness/HarnessContentShell.tsx');
    const workshop = read('src/client/lilka/features/workshop/WorkshopExplorer.tsx');

    expect(layout).toContain('activeSections.length > 1');
    expect(layout).toContain('path="resources/:sectionId"');
    expect(layout).toContain('path="settings/:sectionId"');
    expect(layout).toContain('path="workshop/:resourceType/:resourceId/:section"');
    expect(layout).toContain('onResourceTypeChange={handleResourceTypeChange}');
    expect(shell).toContain('mobileSectionSelect');
    expect(shell).toContain('sectionOptions.find');
    expect(workshop).toContain('Tipos de recurso do Workshop');
    expect(workshop).toContain('WORKSHOP_RESOURCE_TYPES.map');
  });
});
