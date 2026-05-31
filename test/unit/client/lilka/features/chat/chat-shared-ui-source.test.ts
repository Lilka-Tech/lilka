import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function source(path: string) {
  return readFileSync(join(process.cwd(), path), 'utf-8');
}

describe('chat shared UI extraction', () => {
  it('keeps chat action menus on the shared ActionMenu primitive', () => {
    const agencyConfigMenu = source('src/client/lilka/features/chat/components/AgencyConfigMenu/AgencyConfigMenu.tsx');
    const chatActionsMenu = source('src/client/lilka/features/chat/components/ChatActionsMenu/ChatActionsMenu.tsx');

    expect(agencyConfigMenu).toContain('ActionMenu');
    expect(chatActionsMenu).toContain('ActionMenu');
    expect(agencyConfigMenu).not.toContain('window.addEventListener');
    expect(chatActionsMenu).not.toContain('window.addEventListener');
  });

  it('keeps agency drawers and JSON drawer on the shared DrawerShell primitive', () => {
    const configDrawer = source('src/client/lilka/features/chat/components/AgencyConfigDrawer/AgencyConfigDrawer.tsx');
    const versionsDrawer = source('src/client/lilka/features/chat/components/AgencyVersionsDrawer/AgencyVersionsDrawer.tsx');
    const jsonDrawer = source('src/client/lilka/features/console/views/AgenciesView/JsonDrawer.tsx');

    expect(configDrawer).toContain('DrawerShell');
    expect(versionsDrawer).toContain('DrawerShell');
    expect(jsonDrawer).toContain('DrawerShell');
    expect(configDrawer).not.toContain('backdropStyle');
    expect(versionsDrawer).not.toContain('backdropStyle');
    expect(jsonDrawer).not.toContain('backdropStyle');
  });
});
