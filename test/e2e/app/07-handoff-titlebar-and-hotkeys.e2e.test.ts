import { expect, test } from '@playwright/test';
import { createPageObjects, E2EControlClient } from './pages';

const BASE_SEED = {
  userSettings: {
    interfaceLanguage: 'en' as const,
    onboardingCompleted: true,
    chatTitleEnabled: false,
  },
  provider: {
    name: 'e2e-handoff-provider',
    modelName: 'e2e-handoff-model',
  },
  project: {
    name: 'E2E Meetings Project',
  },
};

test.describe('Handoff Titlebar Dropdown, Sidebar Cleanup & Custom Hotkey Recorder @smoke', () => {
  let control: E2EControlClient;
  let pageErrors: Error[];

  test.beforeEach(async ({ page, request, baseURL }) => {
    pageErrors = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error);
    });

    control = new E2EControlClient({ baseUrl: baseURL, request });
    await control.reset({ seed: BASE_SEED });
  });

  test.afterEach(() => {
    expect(pageErrors, `Unexpected uncaught page errors: ${pageErrors.map((err) => err.message).join('; ')}`).toEqual([]);
  });

  test('exposes 4-mode titlebar dropdown including Meetings, records custom shortcuts, and persists meeting settings @smoke', async ({ page }) => {
    await page.addInitScript(() => {
      const triggered: string[] = [];
      (window as unknown as { __e2eAmbientTriggered?: string[]; electronAPI?: unknown }).__e2eAmbientTriggered = triggered;
      (window as unknown as { electronAPI?: unknown }).electronAPI = {
        isElectron: true,
        ambient: {
          getState: async () => ({ mode: 'idle' }),
          onFloatingState: () => () => undefined,
          onFloatingMeter: () => () => undefined,
          onFloatingCommand: () => () => undefined,
          onOverlayConfig: () => () => undefined,
          onNavigate: () => () => undefined,
          triggerAction: async (action: string) => {
            triggered.push(action);
            return { ok: true };
          },
          syncConfig: async () => ({ ok: true }),
          trashPath: async () => ({ ok: true }),
        },
      };
    });

    const { appShell, chat } = createPageObjects(page);
    await appShell.gotoHome();
    await chat.waitForReady();

    // 1. Main sidebar has no Handoff entry
    const sidebar = page.locator('aside').first();
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole('button', { name: /^Handoff$/i })).toHaveCount(0);

    // 2. Chat composer has no microphone button
    const composer = page.locator('textarea').first().locator('xpath=ancestor::div[contains(@class,"composer")]').first();
    await expect(composer.locator('svg.lucide-mic')).toHaveCount(0);
    await expect(page.locator('button[aria-label*="voz" i], button[aria-label*="voice" i], button[aria-label*="microfone" i]')).toHaveCount(0);

    // 3. Titlebar dropdown opens with Transcrição, Handoff, Anotate, and Meetings (without Settings)
    const trigger = page.getByTestId('titlebar-handoff-trigger');
    await expect(trigger).toBeVisible();
    await trigger.click();

    const menu = page.getByTestId('titlebar-handoff-menu');
    await expect(menu).toBeVisible();

    const transcribeItem = page.getByTestId('handoff-titlebar-item-transcribe');
    const handoffItem = page.getByTestId('handoff-titlebar-item-handoff');
    const annotateItem = page.getByTestId('handoff-titlebar-item-annotate');
    const meetingItem = page.getByTestId('handoff-titlebar-item-meeting');
    await expect(transcribeItem).toContainText(/Transcribe|Transcrição/);
    await expect(transcribeItem).toContainText('⌥ Space');
    await expect(handoffItem).toContainText('Handoff');
    await expect(handoffItem).toContainText('⌃ Space');
    await expect(annotateItem).toContainText(/Annotate|Anotate/);
    await expect(annotateItem).toContainText('⌥⇧ A');
    await expect(meetingItem).toContainText(/Meetings|Reuniões/);
    await expect(meetingItem).toContainText('⌥⇧ M');
    await expect(page.getByTestId('handoff-titlebar-settings')).toHaveCount(0);

    // Trigger all 4 modes via dropdown
    await transcribeItem.click();
    await trigger.click();
    await page.getByTestId('handoff-titlebar-item-handoff').click();
    await trigger.click();
    await page.getByTestId('handoff-titlebar-item-annotate').click();
    await trigger.click();
    await page.getByTestId('handoff-titlebar-item-meeting').click();

    const dispatchedAfterDropdown = await page.evaluate(() => (window as unknown as { __e2eAmbientTriggered?: string[] }).__e2eAmbientTriggered ?? []);
    expect(dispatchedAfterDropdown).toEqual(['dictation_start', 'handoff_start', 'annotate_start', 'meeting_start']);

    // 4. Open Settings › Handoff via the hub navigation
    await appShell.gotoSettings('handoff');
    await expect(page).toHaveURL(/view=settings/);
    await expect(page).toHaveURL(/section=handoff/);

    // 5. Configure a custom shortcut by pressing keys in Settings › Handoff
    await expect(page.getByTestId('hotkey-badge-handoff')).toHaveText('⌃ Space');

    await page.getByTestId('hotkey-configure-handoff').click();
    await expect(page.getByTestId('hotkey-badge-handoff')).toHaveText(/Press keys…|Pressione as teclas…/);
    await expect(page.getByTestId('hotkey-cancel-handoff')).toBeVisible();

    await page.keyboard.press('Meta+Shift+K');
    await expect(page.getByTestId('hotkey-badge-handoff')).toHaveText('⇧⌘ K');

    const dispatchedAfterCapture = await page.evaluate(() => (window as unknown as { __e2eAmbientTriggered?: string[] }).__e2eAmbientTriggered ?? []);
    expect(dispatchedAfterCapture).toContain('hotkey_capture_start');
    expect(dispatchedAfterCapture).toContain('hotkey_capture_end');

    // 6. Switch to Annotate tab, clear Anotate shortcut, and confirm live reflection
    await page.getByTestId('handoff-settings-tab-annotate').click();
    await page.getByTestId('hotkey-clear-annotate').click();
    await expect(page.getByTestId('hotkey-badge-annotate')).toHaveText(/Not set|Não definido/);

    // 7. Open Meetings tab, switch to ask mode, bind default project, and set Zoom policy to never
    await page.getByTestId('handoff-settings-tab-meetings').click();
    await expect(page.getByTestId('meeting-provider-row-meet.google.com')).toBeVisible();
    await expect(page.getByTestId('meeting-provider-row-us.zoom.xos')).toBeVisible();
    await expect(page.getByTestId('meeting-provider-row-com.tinyspeck.slackmacgap')).toBeVisible();
    await expect(page.getByTestId('meeting-provider-row-com.microsoft.teams2')).toBeVisible();

    await Promise.all([
      page.waitForResponse((res) => res.url().includes('ambientCaptureRouter.updateConfig') && res.ok()),
      page.locator('label', { has: page.getByTestId('meeting-mode-ask') }).click(),
    ]);
    await expect(page.getByTestId('meeting-mode-ask')).toBeChecked();
    const projectSelect = page.getByTestId('meeting-default-project-select');
    const targetOption = projectSelect.locator('option', { hasText: 'E2E Meetings Project' });
    await expect(targetOption).toHaveCount(1);
    const selectedProjectId = (await targetOption.getAttribute('value')) ?? '';
    expect(selectedProjectId).not.toBe('');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('ambientCaptureRouter.updateConfig') && res.ok()),
      projectSelect.selectOption(selectedProjectId),
    ]);
    await expect(projectSelect).toHaveValue(selectedProjectId);

    const zoomPolicy = page.getByTestId('meeting-policy-us.zoom.xos');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('ambientCaptureRouter.setMeetingPolicy') && res.ok()),
      zoomPolicy.selectOption('never'),
    ]);
    await expect(zoomPolicy).toHaveValue('never');

    // 8. Reload page and verify persistence in SQLite + live reflection in titlebar dropdown
    await page.reload();
    await expect(page.getByTestId('meeting-mode-ask')).toBeChecked();
    await expect(page.getByTestId('meeting-default-project-select')).toHaveValue(selectedProjectId);
    await expect(page.getByTestId('meeting-policy-us.zoom.xos')).toHaveValue('never');

    await page.getByTestId('handoff-settings-tab-annotate').click();
    await expect(page.getByTestId('hotkey-badge-annotate')).toHaveText(/Not set|Não definido/);
    await page.getByTestId('handoff-settings-tab-handoff').click();
    await expect(page.getByTestId('hotkey-badge-handoff')).toHaveText('⇧⌘ K');

    await page.getByTestId('titlebar-handoff-trigger').click();
    await expect(page.getByTestId('handoff-titlebar-item-handoff')).toContainText('⇧⌘ K');
    await expect(page.getByTestId('handoff-titlebar-item-annotate')).not.toContainText('⌥⇧ A');
    await expect(page.getByTestId('handoff-titlebar-item-meeting')).toContainText('⌥⇧ M');
  });
});
