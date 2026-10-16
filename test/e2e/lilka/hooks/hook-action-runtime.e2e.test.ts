import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { selectChatAgent } from '../chat/chat-agent-select';
import { createScript, mutate, openScope, query, serverUrl } from './hook-ui-fixture';

async function scriptedChat(page: Page, real = false) {
  const folder = mkdtempSync(join(tmpdir(), 'lilka-hook-supported-e2e-'));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], {
    cwd: folder,
  });
  const project = await mutate<{ id: string }>('projectRouter.createProject', {
    name: `Hook controlled ${Date.now()}`,
    localFolderPath: folder,
  });
  try {
    const model = (await query<Array<{ id: string; name: string }>>('modelRouter.queryModels')).find(
      (row) => row.name === (real ? 'qwen/qwen3-4b' : 'jev-latest'),
    );
    expect(model).toBeTruthy();
    const agent = await mutate<{ id: string }>('agentRouter.createAgent', {
      name: `Hook controlled Agent ${Date.now()}`,
      description: 'Owned controlled hook validation',
      systemPrompt: 'Return a blocked answer when capabilities are unavailable.',
      executionSequence: [{ type: 'model', id: model!.id }],
      scopeProjectId: project.id,
      decisionGraph: {
        version: 1,
        revision: 0,
        entryNodeId: 'decision',
        maxSteps: 4,
        maxProviderCalls: 1,
        nodes: [
          {
            id: 'decision',
            kind: 'decision',
            prompt: 'Select the controlled outcome.',
            enabled: true,
            order: 0,
            questions: [
              {
                id: 'outcome',
                kind: 'choice',
                prompt: 'How should this request end?',
                options: [
                  {
                    id: 'blocked',
                    description: 'No authorized capability can complete it.',
                  },
                ],
                sources: [],
              },
            ],
            assembly: {
              routes: [
                {
                  id: 'to_blocked',
                  when: [
                    {
                      kind: 'choiceIs',
                      questionId: 'outcome',
                      optionId: 'blocked',
                    },
                  ],
                  to: 'to_blocked',
                },
              ],
            },
          },
          {
            id: 'blocked',
            kind: 'terminal',
            result: 'blocked',
            reason: 'Não foi possível atender ao pedido com as Tools disponíveis.',
          },
        ],
        edges: [
          {
            id: 'route_blocked',
            from: 'decision',
            port: 'route:to_blocked',
            to: 'blocked',
            priority: 0,
            enabled: true,
          },
        ],
        defaultResponses: [],
      },
    });
    await mutate('projectRouter.linkAgent', {
      projectId: project.id,
      agentId: agent.id,
    });
    const skill = await createScript(project.id);
    const editor = await openScope(page, 'agent', { projectId: project.id, agentId: agent.id }, 'user_message_before');
    await editor.getByLabel('Action kind', { exact: true }).selectOption('script');
    await editor.locator('select[aria-label$=" script"]').selectOption(`${skill.id}:verify`);
    await editor.getByRole('button', { name: 'Save agent Hook' }).click();
    await expect(editor.getByLabel('Saved Hook owner')).toContainText(`agent:${agent.id}`);
    await page.reload();
    await editor.locator('[data-hook-event-select]').selectOption('user_message_before');
    await expect(editor.locator('select[aria-label$=" script"]')).toHaveValue(`${skill.id}:verify`);
    if (!real) {
      const response = await fetch(`${serverUrl()}/__e2e/choice`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ choices: ['blocked'] }),
      });
      expect(response.ok).toBe(true);
    }
    await page.goto(`/projects/${project.id}/chat?agent=${agent.id}`);
    await selectChatAgent(page, agent.id);
    const message = page.locator('textarea[aria-label="Message"]');
    await expect(message).toBeEnabled();
    await message.fill('Perform the controlled hook readback');
    await message.press('Enter');
    if (!real)
      await expect(
        page.getByRole('region', { name: 'Conversation messages' }).getByText('Não foi possível atender ao pedido com as Tools disponíveis.').first(),
      ).toBeVisible({ timeout: 20_000 });
    const inspect = () =>
      query<{
        items: Array<{
          id: string;
          type: string;
          status: string | null;
          payload: any;
        }>;
      }>('hookConfigurationRouter.inspectHookExecutions', {
        projectId: project.id,
      });
    await expect
      .poll(async () => (await inspect()).items.some((row) => row.status === 'completed' && JSON.stringify(row.payload).includes('script')), { timeout: 30000 })
      .toBe(true);
    const before = (await inspect()).items;
    expect(JSON.stringify(before)).not.toContain('/bin/sh');
    await page.reload();
    expect((await inspect()).items.map((row) => row.id)).toEqual(before.map((row) => row.id));
  } finally {
    await mutate('projectRouter.deleteProject', { id: project.id });
    rmSync(folder, { recursive: true, force: true });
  }
}
test('registered Skill script Hook executes through a real chat and retains its redacted trace after reload', async ({ page }) => scriptedChat(page));
test('Agent without a runtime selects a System 1 model and persists its explicit execution sequence', async ({ page }) => {
  const folder = mkdtempSync(join(tmpdir(), 'lilka-hook-runtime-e2e-'));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], {
    cwd: folder,
  });
  const project = await mutate<{ id: string }>('projectRouter.createProject', {
    name: `Runtime choice ${Date.now()}`,
    localFolderPath: folder,
  });
  try {
    const model = (await query<Array<{ id: string; name: string }>>('modelRouter.queryModels')).find((row) => row.name === 'jev-latest')!;
    const agent = await mutate<{ id: string }>('agentRouter.createAgent', {
      name: `Unconfigured Agent ${Date.now()}`,
      scopeProjectId: project.id,
    });
    await page.goto(`/projects/${project.id}/harness/workshop/agents/${agent.id}/identity`);
    await page.locator('#agent-runtime-backend').selectOption('system1');
    await page.locator('.lk-model-picker-details > summary').click();
    await page.locator('button.lk-model-picker__option').filter({ hasText: model.name }).click();
    const sequence = async () =>
      (
        await query<
          Array<{
            id: string;
            executionSequence: Array<{ type: string; id: string }>;
          }>
        >('agentRouter.queryAgentsByProject', {
          projectId: project.id,
        })
      )
        .find((row) => row.id === agent.id)
        ?.executionSequence.map(({ type, id }) => ({ type, id }));
    await expect.poll(sequence).toEqual([{ type: 'model', id: model.id }]);
    await page.reload();
    await expect(page.locator('.lk-model-picker-details > summary')).toContainText(model.name);
    await expect(page.getByRole('combobox', { name: 'Engine System 1' })).toHaveCount(0);
  } finally {
    await mutate('projectRouter.deleteProject', { id: project.id });
    rmSync(folder, { recursive: true, force: true });
  }
});
test('opt-in local LM Studio chat executes the same registered Skill hook', async ({ page }) => {
  test.skip(process.env.LILKA_HOOK_REAL_PROVIDER !== '1', 'Opt in with local LM Studio qwen/qwen3-4b');
  test.setTimeout(120000);
  await scriptedChat(page, true);
});
