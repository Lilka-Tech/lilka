import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import type { HookCondition } from '@/server/shared/hooks';
import { selectChatAgent } from '../chat/chat-agent-select';
import {
  assertProjectSystemOneSettings,
  conversationAndNoulGateCondition,
  ensureProjectSystemOne,
  LAYA_HEALTH_URL,
  layaSidecarHealthy,
  SYSTEM_ONE_QUESTION_ID,
} from './system-one-fixture';
import { ensureMockSignedIn } from '../mock-auth-fixture';
import { createScript, mutate, openScope, query, serverUrl } from './hook-ui-fixture';

test.describe('System One hook prelude (local Laya)', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!(await layaSidecarHealthy())) {
      testInfo.skip(true, `Laya sidecar not healthy at ${LAYA_HEALTH_URL}`);
    }
  });

  test('project harness stores System One settings for the local sidecar', async ({ page }) => {
    test.setTimeout(120_000);
    const folder = mkdtempSync(join(tmpdir(), 'lilka-s1-settings-e2e-'));
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
    const project = await mutate<{ id: string }>('projectRouter.createProject', {
      name: `System One settings ${Date.now()}`,
      localFolderPath: folder,
    });
    try {
      await ensureProjectSystemOne(project.id);
      await ensureMockSignedIn(page);
      await page.goto(`/projects/${project.id}/harness/settings/system-one`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-harness-system-one]')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('button', { name: /Test connection|Testar conexão/i })).toBeVisible({ timeout: 10_000 });
      const persisted = await query<{ systemOneSettings: unknown }>('projectRouter.queryProjectById', { id: project.id });
      assertProjectSystemOneSettings(persisted.systemOneSettings);
    } finally {
      await mutate('projectRouter.deleteProject', { id: project.id });
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('hook editor persists decision prelude with conversation and S1 AND gates', async ({ page }) => {
    test.setTimeout(120_000);
    const folder = mkdtempSync(join(tmpdir(), 'lilka-s1-hook-ui-e2e-'));
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
    const project = await mutate<{ id: string }>('projectRouter.createProject', {
      name: `System One hook UI ${Date.now()}`,
      localFolderPath: folder,
    });
    try {
      await ensureProjectSystemOne(project.id);
      const model = (await query<Array<{ id: string; name: string }>>('modelRouter.queryModels')).find((row) => row.name === 'jev-latest');
      expect(model).toBeTruthy();
      const agent = await mutate<{ id: string }>('agentRouter.createAgent', {
        name: `S1 Hook Agent ${Date.now()}`,
        scopeProjectId: project.id,
        executionSequence: [{ type: 'model', id: model!.id }],
      });
      await mutate('projectRouter.linkAgent', { projectId: project.id, agentId: agent.id });
      const skill = await createScript(project.id);
      const region = await openScope(page, 'agent', { projectId: project.id, agentId: agent.id }, 'user_message_before');
      await region.getByRole('button', { name: /Add prelude|Adicionar prelúdio/i }).click();
      await region.locator('.lk-hook-editor__decision-prelude textarea').first().fill('{{event.name}}');
      await region.locator('.lk-hook-editor__decision-prelude input').first().fill(SYSTEM_ONE_QUESTION_ID);
      await region.locator('.lk-hook-editor__decision-prelude textarea').nth(1).fill('Should this hook run?');
      await region.getByRole('button', { name: /Add S1 gate \(AND\)/i }).click();
      const condition = region.getByLabel(/Hook condition|Condição do Hook|Condición del Hook/i);
      const parsed = JSON.parse(await condition.inputValue()) as HookCondition;
      expect(parsed).toEqual(
        expect.objectContaining({
          op: 'all',
          conditions: expect.arrayContaining([
            { op: 'gte', path: `decision.${SYSTEM_ONE_QUESTION_ID}.probability`, value: 0.7 },
          ]),
        }),
      );
      const withConversation: HookCondition = {
        op: 'all',
        conditions: [{ op: 'eq', path: 'trigger.kind', value: 'conversation' }, ...(parsed.op === 'all' ? parsed.conditions : [parsed])],
      };
      await condition.fill(JSON.stringify(withConversation, null, 2));
      await region.getByLabel('Action kind', { exact: true }).selectOption('script');
      await region.locator('select[aria-label$=" script"]').selectOption(`${skill.id}:verify`);
      await region.getByRole('button', { name: 'Save agent Hook' }).click();
      await expect(region.getByLabel('Saved Hook owner')).toContainText(`agent:${agent.id}`);
      const saved = (
        await query<Array<{ event: string; decisionPrelude: unknown; condition: HookCondition | null }>>('hookConfigurationRouter.listHooks', {
          owner: { type: 'agent', id: agent.id },
        })
      ).find((row) => row.event === 'user_message_before');
      expect(saved?.decisionPrelude).toMatchObject({
        inputTemplate: '{{event.name}}',
        questions: [{ kind: 'noul', id: SYSTEM_ONE_QUESTION_ID, prompt: 'Should this hook run?' }],
      });
      expect(saved?.condition).toEqual(withConversation);
    } finally {
      await mutate('projectRouter.deleteProject', { id: project.id });
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('user message triggers the gated script hook after System One prelude', async ({ page }) => {
    test.setTimeout(180_000);
    await runGatedScriptHookChat(page);
  });
});

async function runGatedScriptHookChat(page: Page) {
  const folder = mkdtempSync(join(tmpdir(), 'lilka-s1-hook-runtime-e2e-'));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
  const project = await mutate<{ id: string }>('projectRouter.createProject', {
    name: `System One hook runtime ${Date.now()}`,
    localFolderPath: folder,
  });
  try {
    await ensureProjectSystemOne(project.id);
    const model = (await query<Array<{ id: string; name: string }>>('modelRouter.queryModels')).find(
      (row) => row.name === 'action-surface-s2-fixture',
    );
    expect(model).toBeTruthy();
    const agent = await mutate<{ id: string; name: string }>('agentRouter.createAgent', {
      name: `S1 runtime ${Date.now()}`,
      scopeProjectId: project.id,
      executionSequence: [{ type: 'model', id: model!.id }],
    });
    await mutate('projectRouter.linkAgent', { projectId: project.id, agentId: agent.id });
    const skill = await createScript(project.id);
    const actionId = randomUUID();
    await mutate('hookConfigurationRouter.createHook', {
      draft: {
        owner: { type: 'agent', id: agent.id },
        event: 'user_message_before',
        resolution: 'override',
        enabled: true,
        order: 0,
        condition: conversationAndNoulGateCondition(SYSTEM_ONE_QUESTION_ID, 0.7),
        decisionPrelude: {
          inputTemplate: '{{event.name}}',
          questions: [{ kind: 'noul', id: SYSTEM_ONE_QUESTION_ID, prompt: 'Should the hook script run for this message?' }],
        },
        actions: [
          {
            config: {
              id: actionId,
              kind: 'script',
              enabled: true,
              order: 0,
              condition: null,
              script: { type: 'script', id: `${skill.id}:verify` },
              args: [],
              timeoutMs: 15_000,
              outputLimit: 4096,
            },
            failurePolicy: { kind: 'stop' },
          },
        ],
      },
    });
    const fixtureAgent = agent.name;
    await fetch(`${serverUrl()}/__e2e/fixtures`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        agentName: fixtureAgent,
        fixture: [{ type: 'text-delta', text: 'System One hook path verified.' }, { type: 'finish', finishReason: 'stop' }],
      }),
    });
    await ensureMockSignedIn(page);
    await page.goto(`/projects/${project.id}/work?agent=${agent.id}`, { waitUntil: 'domcontentloaded' });
    await selectChatAgent(page, agent.id);
    const message = page.locator('textarea[aria-label="Message"]');
    await expect(message).toBeEnabled({ timeout: 30_000 });
    await message.fill('Trigger the System One gated hook');
    await message.press('Enter');
    await expect(page.getByRole('region', { name: 'Conversation messages' }).getByText('System One hook path verified.').first()).toBeVisible({
      timeout: 60_000,
    });
    const inspect = () =>
      query<{ items: Array<{ id: string; status: string | null; payload: unknown }> }>('hookConfigurationRouter.inspectHookExecutions', {
        projectId: project.id,
      });
    await expect
      .poll(async () => (await inspect()).items.some((row) => row.status === 'completed' && JSON.stringify(row.payload).includes('script')), {
        timeout: 90_000,
      })
      .toBe(true);
  } finally {
    await mutate('projectRouter.deleteProject', { id: project.id });
    rmSync(folder, { recursive: true, force: true });
  }
}
