import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { ensureMockSignedIn } from '../mock-auth-fixture';

export type Identity = { projectId: string; agentId: string };
export type Scope = 'user' | 'project' | 'agent';
export const serverUrl = () => readFileSync(resolve('test/e2e/lilka/hooks/.server-url'), 'utf8').trim();
export async function query<T>(procedure: string, input?: unknown): Promise<T> {
  const suffix = input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  const response = await fetch(`${serverUrl()}/trpc/${procedure}${suffix}`);
  expect(response.ok, await response.clone().text()).toBe(true);
  return ((await response.json()) as { result: { data: T } }).result.data;
}
export async function mutate<T>(procedure: string, input: unknown): Promise<T> {
  const response = await fetch(`${serverUrl()}/trpc/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await response.text();
  expect(response.ok, body).toBe(true);
  return (JSON.parse(body) as { result: { data: T } }).result.data;
}
export async function identity(): Promise<Identity> {
  const projectId = (await query<Array<{ id: string }>>('projectRouter.queryProjects'))[0].id;
  const agents = await query<Array<{ id: string; name: string }>>('agentRouter.queryAgentsByProject', { projectId });
  return { projectId, agentId: (agents.find((agent) => agent.name === 'lilkagent') ?? agents[0]).id };
}
export async function owners(ids: Identity) {
  const settings = await query<{ id: string; activeAccountId: string | null }>('userSettingsRouter.queryUserSettings');
  return { user: settings.activeAccountId ?? settings.id, project: ids.projectId, agent: ids.agentId };
}
export async function openScope(page: Page, scope: Scope, ids: Identity, event = 'session_start') {
  const path =
    scope === 'user'
      ? '/projects?view=settings&section=hooks'
      : scope === 'project'
        ? `/projects/${ids.projectId}/harness/settings/hooks`
        : `/projects/${ids.projectId}/harness/workshop/agents/${ids.agentId}/hooks`;
  await ensureMockSignedIn(page);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  const region = page.locator(`[data-hook-scope="${scope}"]`);
  await expect(region).toBeVisible({ timeout: 20_000 });
  await region.locator('[data-hook-event-select]').selectOption(event);
  await expect(region.locator(`[data-hook-event-panel="${event}"]`)).toBeVisible();
  return region;
}
export async function createScript(projectId: string) {
  return mutate<{ id: string }>('skillRouter.createSkill', {
    projectId,
    name: `Hook readback ${Date.now()}`,
    description: 'Isolated controlled hook script',
    files: [
      { path: 'SKILL.md', content: '---\nname: hook-readback\ndescription: Check the controlled hook fixture\n---\nUse verify for the controlled hook.\n' },
      {
        path: 'manifest.json',
        content: JSON.stringify({
          scripts: [
            {
              name: 'verify',
              description: 'Readback marker',
              entrypoint: 'scripts/verify.sh',
              arguments: [],
              outputs: ['stdout'],
              effects: ['read-local'],
              dependencies: [],
            },
          ],
        }),
      },
      { path: 'scripts/verify.sh', content: '#!/bin/sh\nprintf "hook-readback"\n' },
    ],
  });
}
