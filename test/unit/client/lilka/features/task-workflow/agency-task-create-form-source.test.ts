import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const formSource = () => readFileSync('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx', 'utf8');
const monitorSource = () => readFileSync('src/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.tsx', 'utf8');

describe('agency task creation surface', () => {
  it('gates the local override with the effective cloud capability', () => {
    const source = formSource();
    expect(source).toContain('const showLocalOverride = subscription.canRunInCloud && cloudEnabled');
    expect(source).not.toContain('{cloudEnabled && (');
  });

  it('keeps advanced settings collapsed and exposes the two primary run actions', () => {
    const source = formSource();
    expect(source).toContain('aria-expanded={taskAdvancedOpen}');
    expect(source).toContain('name="Chev"');
    expect(source).toContain("uiText('task-workflow.advanced.options.short')");
    expect(source).toContain("uiText('task-workflow.run.short')");
    expect(source).toContain('submit(true, { stayOnForm: true })');
    expect(source).toContain("uiText('task-workflow.run.and.add.short')");
    expect(monitorSource()).toContain('if (!options?.stayOnForm) setTaskFormOpen(false)');
  });

  it('places the compact worktree switch beside the attachment picker in the sidebar', () => {
    const source = formSource();
    const sidebarStart = source.indexOf('{sidebarDock ? (');
    const attachment = source.indexOf('<AttachmentPicker filesOnly', sidebarStart);
    const worktreeSwitch = source.indexOf('role="switch"', attachment);
    expect(sidebarStart).toBeGreaterThan(-1);
    expect(attachment).toBeGreaterThan(sidebarStart);
    expect(worktreeSwitch).toBeGreaterThan(attachment);
    expect(source.indexOf("aria-label={`${uiText('chat.worktreeBaseTitle')}", worktreeSwitch)).toBeGreaterThan(worktreeSwitch);
    expect(source.indexOf('{!sidebarDock && worktrees?.repositories.length ? (')).toBeGreaterThan(worktreeSwitch);
  });
});
