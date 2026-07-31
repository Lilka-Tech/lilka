import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');

describe('project-scoped Commands surface', () => {
  it('removes Commands from Console navigation and renders it in Harness', () => {
    const consoleSidebar = read('src/client/lilka/layouts/ConsoleSidebar/ConsoleSidebar.helpers.ts');
    const consolePage = read('src/client/lilka/features/console/ConsolePage.tsx');
    const harness = read('src/client/lilka/features/projects/views/sections/ProjectHarnessSection.tsx');
    expect(consoleSidebar).not.toContain("{ id: 'commands'");
    expect(consolePage).not.toContain('CommandsView');
    expect(harness).toContain('<ProjectCommandsSection />');
  });

  it('lists and mutates commands through the project scope', () => {
    const section = read('src/client/lilka/features/projects/views/sections/ProjectCommandsSection.tsx');
    expect(section).toContain('scope?.projectId');
    expect(section).not.toContain('agentId');
    expect(section).toContain('queryCommands');
    expect(section).toContain('createCommand');
    expect(section).toContain('updateCommand');
    expect(section).toContain('deleteCommand');
  });
});
