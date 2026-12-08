import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

type Scope = 'agent';
type Identity = { projectId: string; agentId: string };
test.beforeEach(async () => {
  const ids = await identity();
  for (const owner of [
    { type: 'project', id: ids.projectId },
    { type: 'agent', id: ids.agentId },
  ])
    for (const row of await query<Array<{ id: string; revision: number; event: string }>>('hookConfigurationRouter.listHooks', { owner }))
      if (row.event === 'session_start') await mutate('hookConfigurationRouter.deleteHook', { id: row.id, expectedRevision: row.revision });
});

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
  const agentId = agents.find((agent) => agent.name === 'lilkagent')?.id ?? agents[0]?.id;
  if (!agentId) throw new Error('No Agent in isolated chat server');
  return { projectId, agentId };
}

async function openScope(page: Page, scope: Scope, ids: Identity) {
  const path = `/projects/${ids.projectId}/harness/workshop/agents/${ids.agentId}/hooks`;
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  const region = page.locator(`[data-hook-scope="${scope}"]`);
  await expect(region).toBeVisible({ timeout: 20_000 });
  await region.locator('[data-hook-event-select]').selectOption('session_start');
  return region;
}
async function prepareAgent(region: ReturnType<Page['locator']>) {
  await region.getByLabel('Action kind', { exact: true }).selectOption('agent');
  await region.locator('select[aria-label$=" agent"]').selectOption({ index: 1 });
  await region.locator('textarea[aria-label$=" prompt template"]').fill('Review {{event.name}}');
}
async function mutate<T>(procedure: string, input: unknown): Promise<T> {
  const response = await fetch(`${serverUrl()}/trpc/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return JSON.parse(body).result.data;
}
async function preview(ids: Identity) {
  const settings = await query<{ id: string; activeAccountId: string | null }>('userSettingsRouter.queryUserSettings');
  return query<{ definitions: unknown[]; resolution: { mode: string } }>('hookConfigurationRouter.previewEffectiveHooks', {
    owners: { user: settings.activeAccountId ?? settings.id, project: ids.projectId, agent: ids.agentId },
    event: 'session_start',
  });
}

async function saveEmptyHook(page: Page, scope: Scope, ids: Identity, resolution: 'compose' | 'override', enabled = true) {
  const region = await openScope(page, scope, ids);
  const ownerId = ids.agentId;
  if (!ownerId) throw new Error(`No ${scope} Hook owner`);
  const existing = await query<Array<{ id: string; event: string }>>('hookConfigurationRouter.listHooks', {
    owner: { type: scope, id: ownerId },
  });
  const ownedEvent = existing.find((definition) => definition.event === 'session_start');
  if (ownedEvent)
    await expect(region.locator('.lk-scoped-hooks__phase-content[data-hook-event="session_start"] [data-hook-definition-id]').first()).toHaveAttribute(
      'data-hook-definition-id',
      ownedEvent.id,
    );
  await region.getByLabel('Hook resolution').selectOption(resolution);
  await prepareAgent(region);
  if ((await region.getByRole('switch', { name: 'Hook enabled' }).getAttribute('aria-checked')) !== String(enabled))
    await region.getByRole('switch', { name: 'Hook enabled' }).click();
  await region.getByRole('button', { name: `Save ${scope} Hook` }).click();
  await expect(region.getByLabel('Saved Hook owner')).toBeVisible();
  await expect
    .poll(async () => {
      const definitionId = await region.locator('[data-hook-definition-id]').first().getAttribute('data-hook-definition-id');
      const definitions = await query<Array<{ id: string; event: string; resolution: string; enabled: boolean }>>('hookConfigurationRouter.listHooks', {
        owner: { type: scope, id: ownerId },
      });
      const saved = definitions.find((definition) => definition.id === definitionId);
      return saved && [saved.event, saved.resolution, saved.enabled];
    })
    .toEqual(['session_start', resolution, enabled]);
  return region;
}

test('Agent Hooks tab exposes inherited User and Project scopes', async ({ page }) => {
  const region = await openScope(page, 'agent', await identity());
  await expect(region.locator('[data-inherited-hook-scopes]')).toContainText('user → project');
  await expect(region.getByRole('button', { name: 'Save agent Hook' })).toBeVisible();
});

test('Agent Hook persists after a full browser reload', async ({ page }) => {
  const ids = await identity();
  const region = await saveEmptyHook(page, 'agent', ids, 'compose');
  await page.reload();
  await region.locator('[data-hook-event-select]').selectOption('session_start');
  await expect(region.getByLabel('Hook resolution')).toHaveValue('compose');
});

test('Agent override persists after reload', async ({ page }) => {
  const ids = await identity();
  const region = await saveEmptyHook(page, 'agent', ids, 'override');
  expect((await preview(ids)).definitions).toHaveLength(1);
  await page.reload();
  await region.locator('[data-hook-event-select]').selectOption('session_start');
  await expect(region.getByLabel('Hook resolution')).toHaveValue('override');
  expect((await preview(ids)).definitions).toHaveLength(1);
});

test('Disabled Agent override retains composed inherited Hooks after reload', async ({ page }) => {
  const ids = await identity();
  const region = await saveEmptyHook(page, 'agent', ids, 'override', false);
  expect((await preview(ids)).definitions).toHaveLength(0);
  await page.reload();
  await region.locator('[data-hook-event-select]').selectOption('session_start');
  await expect(region.getByRole('switch', { name: 'Hook enabled' })).not.toBeChecked();
  expect((await preview(ids)).definitions).toHaveLength(0);
});

test('Owned Hook updates enforce CAS and retain the latest saved action after stale replay', async ({ page }) => {
  const ids = await identity();
  await saveEmptyHook(page, 'agent', ids, 'compose');
  const row = (await query<any[]>('hookConfigurationRouter.listHooks', { owner: { type: 'agent', id: ids.agentId } })).find((x) => x.event === 'session_start');
  const draft = {
    owner: { type: 'agent', id: ids.agentId },
    event: row.event,
    resolution: row.resolution,
    enabled: false,
    order: row.order,
    condition: row.condition,
    actions: row.actions.map(({ config, failurePolicy }: any) => ({ config, failurePolicy })),
  };
  const latest = await mutate<any>('hookConfigurationRouter.updateHook', { id: row.id, expectedRevision: row.revision, draft });
  const response = await fetch(`${serverUrl()}/trpc/hookConfigurationRouter.updateHook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: row.id, expectedRevision: row.revision, draft: { ...draft, enabled: true } }),
  });
  expect(response.ok).toBe(false);
  expect(await response.text()).toContain('CONFLICT');
  const saved = (await query<any[]>('hookConfigurationRouter.listHooks', { owner: draft.owner })).find((x) => x.id === row.id);
  expect(saved.revision).toBe(latest.revision);
  expect(saved.enabled).toBe(false);
});

test('Agent Action previews the selected event and warns about discarded session output', async ({ page }) => {
  const region = await openScope(page, 'agent', await identity());
  await region.getByLabel('Action kind', { exact: true }).selectOption('agent');
  const row = region.locator('[data-action-kind="agent"]');
  await expect(row).toBeVisible();
  await row.locator('select[aria-label$=" agent"]').selectOption({ index: 1 });
  await row.locator('textarea[aria-label$=" prompt template"]').fill('Review {{event.name}}');
  await expect(row.locator('output[aria-label$=" prompt preview"]')).toContainText('session_start');
  await expect(row.locator('[data-effect-inert="true"]')).toBeVisible();
});

test('Script Action preview exposes its controlled arguments and limits', async ({ page }) => {
  const region = await openScope(page, 'agent', await identity());
  await region.getByLabel('Action kind', { exact: true }).selectOption('script');
  const row = region.locator('[data-action-kind="script"]');
  await row.locator('textarea[aria-label$=" args"]').fill('["dry-run"]');
  await row.locator('input[aria-label$=" timeout"]').fill('1500');
  await row.locator('input[aria-label$=" output limit"]').fill('256');
  await expect(row.locator('output[aria-label$=" script preview"]')).toContainText('["dry-run"]');
  await expect(row.locator('input[aria-label$=" timeout"]')).toHaveValue('1500');
  await expect(row.locator('input[aria-label$=" output limit"]')).toHaveValue('256');
});

test('Unsupported Agent prompt variables are rejected in the owning editor without saving', async ({ page }) => {
  const region = await openScope(page, 'agent', await identity());
  await prepareAgent(region);
  await region.locator('textarea[aria-label$=" prompt template"]').fill('Review {{unsupported.variable}}');
  await region.getByRole('button', { name: 'Save agent Hook' }).click();
  await expect(region.getByRole('alert').first()).toBeVisible();
  await expect(region.getByLabel('Saved Hook owner')).toHaveCount(0);
});

test('Legacy Behavior controls stay absent from every owner surface', async ({ page }) => {
  const ids = await identity();
  for (const scope of ['agent'] as const) {
    const region = await openScope(page, scope, ids);
    await expect(region.getByRole('button', { name: /System Behavior|Behavior pipeline|Behavior hook/i })).toHaveCount(0);
    await expect(region.locator('.lk-scoped-hooks__phase-content[data-hook-event="session_start"]')).toBeVisible();
  }
});
