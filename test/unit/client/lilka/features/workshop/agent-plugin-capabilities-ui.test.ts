import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Workshop agent plugin capabilities', () => {
  it('exposes explicit native-plugin metadata and granular binding controls', () => {
    const source = readFileSync(resolve('src/client/lilka/features/console/views/AgentsView/tabs/SkillsTab.tsx'), 'utf8');
    expect(source).toContain('title="Plugins"');
    expect(source).toContain('listAgentPluginBindings');
    expect(source).toContain('bindPluginComponent');
    expect(source).toContain('unbindPluginComponent');
    expect(source).toContain("uiText('components.pending.secrets.in.console.1c1377')");
    expect(source).toContain('component.namespace');
  });
});
