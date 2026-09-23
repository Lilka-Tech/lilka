import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

type Scope = 'user' | 'project' | 'agent';
type Identity = { projectId: string; agentId: string };

function serverUrl() {
  return readFileSync(resolve('test/e2e/lilka/hooks/.server-url'), 'utf8').trim();
}

async function query<T>(procedure: string, input?: unknown): Promise<T> {
  const suffix = input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  const response = await fetch(`${serverUrl()}/trpc/${procedure}${suffix}`);
  expect(response.ok).toBe(true);
  return ((await response.json()) as { result: { data: T } }).result.data;
}

async function identity(): Promise<Identity> {
  const projects = await query<Array<{ id: string }>>('projectRouter.queryProjects');
  const projectId = projects[0]?.id;
  if (!projectId) throw new Error('No project in isolated chat server');
  const agents = await query<Array<{ id: string; name: string }>>('agentRouter.queryAgentsByProject', { projectId });
  const agentId = agents.find((agent) => agent.name === 'Assistente Geral')?.id ?? agents[0]?.id;
  if (!agentId) throw new Error('No Agent in isolated chat server');
  return { projectId, agentId };
}

async function openScope(page: Page, scope: Scope, ids: Identity) {
  const path =
    scope === 'user'
      ? '/projects?view=settings&section=hooks'
      : scope === 'project'
        ? `/projects/${ids.projectId}/harness/settings/hooks`
        : `/projects/${ids.projectId}/harness/workshop/agents/${ids.agentId}/hooks`;
  await page.goto(path);
  const region = page.locator(`[data-hook-scope="${scope}"]`);
  await expect(region).toBeVisible({ timeout: 20_000 });
  await region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
  const savedRule = region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__saved-rule').first();
  if (await savedRule.count()) await savedRule.locator(':scope > summary').click();
  else await region.getByRole('button', { name: 'Configurar ação neste momento' }).click();
  await region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__simulation > summary').first().click();
  return region;
}

async function saveEmptyHook(page: Page, scope: Scope, ids: Identity, resolution: 'compose' | 'override', enabled = true) {
  const region = await openScope(page, scope, ids);
  const settings = scope === 'user' ? await query<{ id: string; activeAccountId: string | null }>('userSettingsRouter.queryUserSettings') : null;
  const ownerId = scope === 'user' ? (settings?.activeAccountId ?? settings?.id) : scope === 'project' ? ids.projectId : ids.agentId;
  if (!ownerId) throw new Error(`No ${scope} Hook owner`);
  const existing = await query<Array<{ id: string; boundary: string; phase: string }>>('hookConfigurationRouter.listHooks', {
    owner: { type: scope, id: ownerId },
  });
  const ownedEvent = existing.find((definition) => definition.boundary === 'run' && definition.phase === 'before');
  if (ownedEvent)
    await expect(region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] [data-hook-definition-id]').first()).toHaveAttribute(
      'data-hook-definition-id',
      ownedEvent.id,
    );
  await region.getByLabel('Hook resolution').selectOption(resolution);
  await region.getByLabel('Hook enabled').setChecked(enabled);
  await region.getByRole('button', { name: `Save ${scope} Hook` }).click();
  await expect(region.getByLabel('Saved Hook owner')).toBeVisible();
  await expect
    .poll(async () => {
      const definitionId = await region.locator('[data-hook-definition-id]').first().getAttribute('data-hook-definition-id');
      const definitions = await query<Array<{ id: string; boundary: string; phase: string; resolution: string; enabled: boolean }>>(
        'hookConfigurationRouter.listHooks',
        {
          owner: { type: scope, id: ownerId },
        },
      );
      const saved = definitions.find((definition) => definition.id === definitionId);
      return saved && [saved.boundary, saved.phase, saved.resolution, saved.enabled];
    })
    .toEqual(['run', 'before', resolution, enabled]);
  return region;
}

test('Project Hook editor is reachable without legacy Behavior controls', async ({ page }) => {
  const region = await openScope(page, 'project', await identity());
  await expect(region.locator('[data-hook-boundary="run"] [data-hook-phase="before"]')).toBeVisible();
  await expect(page.getByText('System Behaviors', { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-project-hooks]')).toBeVisible();
});

test('Personal Hook settings expose User-owned Hook configuration', async ({ page }) => {
  const region = await openScope(page, 'user', await identity());
  await expect(region.getByLabel('Hook resolution')).toBeVisible();
  await expect(region.getByRole('button', { name: 'Save user Hook' })).toBeVisible();
});

test('Project Hook simulates an unsaved rule without persisting it', async ({ page }) => {
  const ids = await identity();
  const region = await openScope(page, 'project', ids);
  await region.getByLabel('Hook resolution').selectOption('compose');
  await region.getByRole('button', { name: 'Simular plano efetivo' }).click();
  await expect(region.getByLabel('Effective Hook plan')).toContainText('Projeto');
  const definitions = await query<Array<{ boundary: string; phase: string }>>('hookConfigurationRouter.listHooks', {
    owner: { type: 'project', id: ids.projectId },
  });
  expect(definitions.filter((definition) => definition.boundary === 'run' && definition.phase === 'before')).toHaveLength(0);
});

test('Agent Hooks tab exposes inherited User and Project scopes', async ({ page }) => {
  const region = await openScope(page, 'agent', await identity());
  await expect(region.locator('[data-inherited-hook-scopes]')).toContainText('user → project');
  await expect(region.getByRole('button', { name: 'Save agent Hook' })).toBeVisible();
});

test('Project Hook survives a full browser reload with its selected boundary', async ({ page }) => {
  const ids = await identity();
  const region = await openScope(page, 'project', ids);
  await region.getByLabel('Hook resolution').selectOption('compose');
  await region.getByRole('button', { name: 'Save project Hook' }).click();
  await expect(region.getByLabel('Saved Hook owner')).toContainText(`project:${ids.projectId}`);
  await page.reload();
  await region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
  await expect(region.locator('[data-hook-boundary="run"] [data-hook-phase="before"]')).toBeVisible();
  await expect(region.getByLabel('Hook resolution')).toHaveValue('compose');
});

test('User Hook persists under the authoritative local principal after reload', async ({ page }) => {
  const ids = await identity();
  const region = await saveEmptyHook(page, 'user', ids, 'compose');
  const settings = await query<{ id: string; activeAccountId: string | null }>('userSettingsRouter.queryUserSettings');
  await expect(region.getByLabel('Saved Hook owner')).toContainText(`user:${settings.activeAccountId ?? settings.id}`);
  await page.reload();
  await region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
  await expect(region.getByLabel('Hook resolution')).toHaveValue('compose');
});

test('Agent override persists and mixed preview keeps User and Project composition', async ({ page }) => {
  const ids = await identity();
  await saveEmptyHook(page, 'user', ids, 'compose');
  await saveEmptyHook(page, 'project', ids, 'compose');
  const region = await saveEmptyHook(page, 'agent', ids, 'override');
  await region.getByRole('button', { name: 'Simular plano efetivo' }).click();
  await expect(region.getByLabel('Effective Hook plan')).toContainText('Usuário');
  await expect(region.getByLabel('Effective Hook plan').locator('li')).toHaveCount(3);
  await page.reload();
  await region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
  await expect(region.getByLabel('Hook resolution')).toHaveValue('override');
  await region.getByRole('button', { name: 'Simular plano efetivo' }).click();
  await expect(region.getByLabel('Effective Hook plan')).toContainText('Agent');
});

test('Disabled Agent override retains composed inherited Hooks after reload', async ({ page }) => {
  const ids = await identity();
  await saveEmptyHook(page, 'user', ids, 'compose');
  await saveEmptyHook(page, 'project', ids, 'compose');
  const region = await saveEmptyHook(page, 'agent', ids, 'override', false);
  await region.getByRole('button', { name: 'Simular plano efetivo' }).click();
  await expect(region.getByLabel('Effective Hook plan')).toContainText('desativada');
  await expect(region.getByLabel('Effective Hook plan').locator('li')).toHaveCount(2);
  await page.reload();
  await region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
  await expect(region.getByLabel('Hook enabled')).not.toBeChecked();
  await region.getByRole('button', { name: 'Simular plano efetivo' }).click();
  await expect(region.getByLabel('Effective Hook plan').locator('li')).toHaveCount(2);
});

test('Configured command Action executes in a real chat run and appears in inspection', async ({ page }) => {
  const ids = await identity();
  const region = await openScope(page, 'project', ids);
  await region.getByLabel('Hook resolution').selectOption('compose');
  await region.getByLabel('New Action kind').selectOption('command');
  await region.getByRole('button', { name: 'Add Action' }).click();
  const row = region.locator('[data-action-kind="command"]');
  await row.locator('textarea[aria-label$=" input"]').fill('["/bin/echo","hook-e2e"]');
  await region.getByRole('button', { name: 'Save project Hook' }).click();
  await expect(region.getByLabel('Saved Hook owner')).toBeVisible();
  await page.reload();
  await region.locator('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle').click();
  await region.locator('.lk-scoped-hooks__saved-rule > summary').first().click();
  await expect(region.locator('[data-action-kind="command"]')).toBeVisible();
  await page.goto(`/projects/${ids.projectId}/chat?agent=${ids.agentId}`);
  await page.getByRole('combobox', { name: /^Agent:/ }).selectOption(ids.agentId);
  const message = page.getByRole('textbox', { name: 'Message', exact: true });
  await expect(message).toBeEnabled({ timeout: 15_000 });
  await message.fill('Hook lifecycle inspection');
  await message.press('Enter');
  await expect(page.getByRole('region', { name: 'Conversation messages' }).getByText('Mock response').first()).toBeVisible({ timeout: 20_000 });
  await openScope(page, 'project', ids);
  await page.locator('.lk-scoped-hooks__history > summary').click();
  await expect(page.locator('[data-hook-execution]').first()).toBeVisible({ timeout: 15_000 });
  const inspection = page.getByRole('region', { name: 'Hook execution inspection' }).first();
  await expect(inspection).toContainText('command');
  await expect(inspection).toContainText('completed');
  await expect(inspection).not.toContainText('/bin/echo');
  await page.reload();
  await page.locator('.lk-scoped-hooks__history > summary').click();
  await expect(page.getByRole('region', { name: 'Hook execution inspection' }).first()).toContainText('command');
});

test('Agent Action shows the resolved prompt preview and Engine', async ({ page }) => {
  const region = await openScope(page, 'agent', await identity());
  await region.getByLabel('New Action kind').selectOption('agent');
  await region.getByRole('button', { name: 'Add Action' }).click();
  const row = region.locator('[data-action-kind="agent"]');
  await expect(row).toBeVisible();
  await row.locator('select[aria-label$=" agent"]').selectOption({ index: 1 });
  await row.locator('textarea[aria-label$=" prompt template"]').fill('Review {{event.boundary}}');
  await expect(row.locator('output[aria-label$=" prompt preview"]')).toContainText('run');
  await expect(row).toContainText('Engine');
});

test('Script Action preview exposes its controlled arguments and limits', async ({ page }) => {
  const region = await openScope(page, 'project', await identity());
  await region.getByLabel('New Action kind').selectOption('script');
  await region.getByRole('button', { name: 'Add Action' }).click();
  const row = region.locator('[data-action-kind="script"]');
  await row.locator('textarea[aria-label$=" args"]').fill('["dry-run"]');
  await row.locator('input[aria-label$=" timeout"]').fill('1500');
  await row.locator('input[aria-label$=" output limit"]').fill('256');
  await expect(row.locator('output[aria-label$=" script preview"]')).toContainText('["dry-run"]');
  await expect(row.locator('input[aria-label$=" timeout"]')).toHaveValue('1500');
  await expect(row.locator('input[aria-label$=" output limit"]')).toHaveValue('256');
});

test('Invalid condition is reported in the owning editor field', async ({ page }) => {
  const region = await openScope(page, 'project', await identity());
  await region.getByLabel('Hook condition').fill('{bad json');
  await region.getByRole('button', { name: 'Save project Hook' }).click();
  await expect(region.getByRole('alert')).toBeVisible();
  await expect(region.getByLabel('Saved Hook owner')).toHaveCount(0);
});

test('Legacy Behavior controls stay absent from every owner surface', async ({ page }) => {
  const ids = await identity();
  for (const scope of ['user', 'project', 'agent'] as const) {
    const region = await openScope(page, scope, ids);
    await expect(region.getByRole('button', { name: /System Behavior|Behavior pipeline|Behavior hook/i })).toHaveCount(0);
    await expect(region.locator('[data-hook-boundary="run"] [data-hook-phase="before"]')).toBeVisible();
  }
});
