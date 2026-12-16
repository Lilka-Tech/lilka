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
    const preview = read('src/client/lilka/features/console/views/MarketView/MarketplacePreviewDialog.tsx');
    const shellStyles = read('src/client/lilka/components/shells/editorialShells.module.css');
    const marketplaceStyles = read('src/client/lilka/features/console/views/MarketView/MarketplaceEditorial.module.css');

    expect(layout).toContain('variant="editorial"');
    expect(layout).toMatch(/badge=\{\s*item\.active/);
    expect(layout).toContain('selectedItem.active');
    expect(detail).toContain('onPreview: (item: MarketItem) => void');
    expect(detail).not.toContain('onInstall: (item: MarketItem) => void');
    expect(detail).not.toContain('onClick={() => onInstall(item)}');
    expect(layout).toContain("paidSourceState === 'degraded'");
    expect(layout).toContain('setPaidReloadKey((value) => value + 1)');
    expect(shellStyles).not.toContain('color-mix');
    expect(shellStyles).toContain('background: var(--lk-bg);');
    expect(shellStyles).toContain('.searchInput:focus-visible');
    expect(marketplaceStyles).not.toContain('color-mix');
    expect(marketplaceStyles).toContain('background: var(--lk-panel);');
    expect(marketplaceStyles).toContain('.sortSelect:focus-visible');
  });

  it('unifies Harness routes under resources while keeping adaptive navigation and legacy redirects', () => {
    const layout = read('src/client/lilka/features/projects/harness/HarnessLayout.tsx');
    const types = read('src/client/lilka/features/projects/harness/harness.types.ts');
    const styles = read('src/client/lilka/features/projects/harness/HarnessEditorial.module.css');
    const agents = read('src/client/lilka/features/projects/harness/sections/HarnessAgentsContent.tsx');
    const hooks = read('src/client/lilka/features/projects/harness/sections/HarnessHooksContent.tsx');
    const memories = read('src/client/lilka/features/projects/harness/sections/HarnessMemoriesContent.tsx');
    const shell = read('src/client/lilka/features/projects/harness/HarnessContentShell.tsx');

    expect(layout).toContain('activeSections.length > 1');
    expect(layout).toContain('path="resources/:sectionId"');
    expect(layout).toContain('path="resources/:sectionId/:resourceId/:editorSection"');
    expect(layout).toContain('<Route path="settings/*" element={<HarnessRedirect to="resources/general" />} />');
    expect(layout).toContain('path="workshop/:resourceType/:resourceId/:editorSection"');
    expect(layout).toContain('<Route path="overview" element={<HarnessRedirect to="resources/agents" />} />');
    expect(layout).toContain('<Route path="resources/sharing" element={<HarnessRedirect to="resources/general" />} />');
    expect(types).not.toContain("label: 'Visão geral'");
    expect(types).not.toContain("category: 'overview'");
    expect(types).not.toContain("category: 'workshop'");
    expect(types).not.toContain("label: 'TIG Roots'");
    expect(types).not.toContain("label: 'Equipe e sincronização'");
    expect(layout).not.toContain('<HarnessTeamContent />');
    expect(layout).not.toContain('WorkshopExplorer');
    expect(styles).toContain('background: var(--lk-bg);');
    expect(styles).not.toContain('var(--lk-bg) 96%, var(--lk-accent)');
    expect(styles).toContain('.sectionItem:focus-visible');
    expect(agents).toContain('HarnessMasterDetail');
    expect(agents).toContain('AgentEditorShell');
    expect(hooks).toContain('HarnessMasterDetail');
    expect(hooks).toContain('HookPackEditorShell');
    expect(memories).toContain('<NativeMemoryWorkspace mode="project" projectId={projectId} />');
    expect(memories).not.toContain('<MemoryTriggerInfoCard />');
    expect(shell).toContain('showSectionPicker ? styles.sectionPickerVisible');
  });
});
