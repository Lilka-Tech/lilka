import { expect, test } from '@playwright/test';
import { createPageObjects, E2EControlClient } from './pages';

const BASE_USER_SETTINGS = {
  onboardingCompleted: true,
  interfaceLanguage: 'en' as const,
  chatTitleEnabled: false,
  taskTitleEnabled: false,
};

test.describe('Lines, Stations, multi-station execution, cancellation, and DSH Execution Inspector', () => {
  let control: E2EControlClient;

  test.beforeEach(async ({ request }) => {
    control = new E2EControlClient({ request });
    await control.reset();
  });

  test('@smoke executes a 2-station Line from Monitor, persists output, and renders real telemetry in DSH Execution Inspector', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      provider: {
        name: 'e2e-fixture',
        models: [{ name: 'e2e-model', supportsTools: true, supportsStreaming: true }],
      },
      project: {
        name: 'Line Delivery Project',
        description: 'E2E multi-station Line & DSH Inspector project',
        gitInit: true,
      },
      agents: [
        {
          name: 'Line Planner',
          description: 'Plans rollout steps and routes to Execute',
          systemPrompt: 'Plan work and hand off to Execute via send_task.',
        },
        {
          name: 'Line Executor',
          description: 'Executes rollout plan and finalizes task',
          systemPrompt: 'Execute plan and finalize via send_task to Finalizado.',
        },
      ],
      line: {
        name: 'Release Pipeline',
        description: 'Two-station Plan -> Execute delivery line',
        steps: [
          {
            name: 'Plan',
            description: 'Draft release checklist and route to Execute',
            agentName: 'Line Planner',
            allowedNextStepNames: ['Execute'],
          },
          {
            name: 'Execute',
            description: 'Apply release checklist and finish',
            agentName: 'Line Executor',
            allowedNextStepNames: ['Finalizado'],
          },
        ],
      },
    });

    const projectId = seeded.project!.id;
    const line = seeded.line!;
    const executeStepId = line.stepIds.Execute!;
    const finalStepId = line.finalStepId;
    const { lines } = createPageObjects(page);

    // 1. Navigate to Project Harness -> Lines & Stations (current UI labels, not stale "Create Agency")
    await lines.gotoHarnessLines(projectId);
    await expect(page.getByText(/Create Agency/i)).toHaveCount(0);
    await lines.selectLineInHarness('Release Pipeline');

    // Verify seeded Stations are visible in the production-line rail (order-independent across same-ms seeds)
    await expect
      .poll(
        async () =>
          page
            .getByRole('navigation', { name: /Production line|Linha de produção|Línea de producción/i })
            .getByRole('button')
            .allTextContents(),
        {
          timeout: 15_000,
        },
      )
      .toEqual(expect.arrayContaining([expect.stringContaining('Plan'), expect.stringContaining('Execute')]));

    // Navigate from Harness Line editor to Work Line Monitor via "Open execution"
    await expect(lines.openExecutionButton).toBeVisible();
    await lines.openExecutionButton.click();
    await expect(lines.monitorSection).toBeVisible();

    // Verify both stations render in the Monitor Station Track
    await expect(lines.stationCard('Plan')).toBeVisible();
    await expect(lines.stationCard('Execute')).toBeVisible();

    // 2. Enqueue 2 real multi-station turns routed through send_task
    await control.enqueueModel([
      {
        id: 'plan-station-turn',
        model: 'e2e-model',
        text: 'Rollout plan formulated for v4.2 release.',
        toolCalls: [
          {
            id: 'call-handoff-execute',
            name: 'send_task',
            arguments: {
              targetStepId: executeStepId,
              instruction: 'Execute the v4.2 release checklist and finalize.',
            },
          },
        ],
        finishReason: 'tool_calls',
        usage: { prompt_tokens: 140, completion_tokens: 55, total_tokens: 195 },
      },
      {
        id: 'execute-station-turn',
        model: 'e2e-model',
        text: 'Release checklist executed and verified green.',
        toolCalls: [
          {
            id: 'call-handoff-final',
            name: 'send_task',
            arguments: {
              targetStepId: finalStepId,
              instruction: 'Multi-station E2E delivery completed cleanly.',
              label: 'concluído',
              walkthrough: 'Multi-station E2E delivery completed cleanly. Plan and Execute stations verified green.',
            },
          },
        ],
        finishReason: 'tool_calls',
        usage: { prompt_tokens: 210, completion_tokens: 65, total_tokens: 275 },
      },
    ]);

    // 3. Start Line task from the Monitor UI and open its execution view
    const taskPrompt = 'Ship v4.2 release checklist';
    await lines.startTaskFromMonitor(taskPrompt);
    await lines.openTaskFromMonitor(new RegExp(taskPrompt, 'i'));

    // Verify multi-station execution completes and persists final output
    await lines.waitForTaskStatus(/Completed|Concluído/i, 30_000);
    const outputCard = page.getByTestId('line-task-output');
    await expect(outputCard).toBeVisible({ timeout: 15_000 });
    await expect(outputCard).toContainText('Multi-station E2E delivery completed cleanly.');

    // Verify both real model-http requests executed with send_task handoff
    await expect.poll(async () => (await control.getModelRequests()).requests.length, { timeout: 15_000 }).toBe(2);
    const captured = await control.getModelRequests();
    expect(captured.requests[0]?.tools?.some((tool) => tool.function?.name === 'send_task')).toBe(true);
    expect(JSON.stringify(captured.requests[1]?.messages)).toContain('Execute the v4.2 release checklist and finalize.');

    // Reload page to confirm persisted task status & output survive refresh
    await page.reload();
    await lines.openTaskFromMonitor(new RegExp(taskPrompt, 'i'));
    await expect(lines.executionSection).toBeVisible();
    await expect(page.getByTestId('line-task-output')).toContainText('Multi-station E2E delivery completed cleanly.');

    // 4. Open DSH Execution Inspector (Inspect tab) and verify real persisted timeline nodes & detail tabs
    await lines.openDshInspector();
    const timelineNodes = lines.dshTimeline.getByRole('treeitem');
    await expect.poll(async () => timelineNodes.count(), { timeout: 15_000 }).toBeGreaterThan(0);

    // Select an LLM node if present, otherwise the first timeline node, and verify detail tabs render real telemetry
    const llmNode = lines.dshTimeline.locator('[role="treeitem"][data-dsh-node="llm"]').first();
    if ((await llmNode.count()) > 0) {
      await llmNode.click();
      await expect(llmNode).toHaveAttribute('aria-selected', 'true');
      await expect(lines.dshNodeTabs).toBeVisible();

      const tabs = lines.dshNodeTabs.getByRole('tab');
      const tabCount = await tabs.count();
      expect(tabCount).toBeGreaterThanOrEqual(2);

      // Verify Deep Inspect / Response / Metrics / Raw tabs switch cleanly
      for (let idx = 0; idx < tabCount; idx++) {
        const tab = tabs.nth(idx);
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
      }
      // Check raw telemetry includes real model/task info
      await expect(page.locator('[data-dsh-inspector="true"]')).toContainText(/e2e-model|Plan|Execute|send_task/i);
    } else {
      await timelineNodes.first().click();
      await expect(lines.dshNodeTabs).toBeVisible();
      await lines.selectDshDetailTab(/Raw/i);
      await expect(page.locator('[data-dsh-inspector="true"]')).toContainText(/Plan|Execute|e2e-model|send_task/i);
    }

    expect(pageErrors).toEqual([]);
  });

  test('@full creates a new Line and adds a Station in Harness Flow editor with reload persistence', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      provider: {
        name: 'e2e-fixture',
        models: [{ name: 'e2e-model', supportsTools: true, supportsStreaming: true }],
      },
      project: {
        name: 'Line Authoring Project',
        gitInit: true,
      },
      agent: {
        name: 'QA Specialist',
        systemPrompt: 'Verify deliverables cleanly.',
      },
    });

    const projectId = seeded.project!.id;
    const { harness, lines } = createPageObjects(page);

    // Wait for initial .agents/ adoption to settle before authoring a new Line
    await harness.ensureDotAgentsSynced(projectId);
    await harness.openLines();
    await lines.createNewLineInHarness();

    const addStationBtn = page.getByRole('button', { name: /Add station|Adicionar station|Nova station/i });
    await expect(addStationBtn).toBeVisible();
    await addStationBtn.click();

    const editableStationInput = page
      .locator('article')
      .filter({ has: page.locator('button[aria-label^="Remover station"]') })
      .locator('input[aria-label^="Nome da station"]')
      .first();
    await expect(editableStationInput).toBeVisible({ timeout: 15_000 });

    // Rename the newly added editable station and wait for updateStation persistence before reload
    await editableStationInput.fill('Verification Gate');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/trpc/stationRouter.updateStation') && res.status() === 200),
      editableStationInput.blur(),
    ]);

    // Confirm persistence across page reload
    await expect(editableStationInput).toHaveValue('Verification Gate');
    await page.reload();
    await expect(page.locator('[data-harness-shell]')).toBeVisible();
    await expect
      .poll(async () => page.locator('input[aria-label^="Nome da station"]').evaluateAll((elements) => elements.map((el) => (el as HTMLInputElement).value)), {
        timeout: 15_000,
      })
      .toContain('Verification Gate');

    expect(pageErrors).toEqual([]);
  });

  test('@full cancels an in-flight Line task held at a model-http barrier from the UI and persists cancelled status', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const seeded = await control.seed({
      userSettings: BASE_USER_SETTINGS,
      provider: {
        name: 'e2e-fixture',
        models: [{ name: 'e2e-model', supportsTools: true, supportsStreaming: true }],
      },
      project: {
        name: 'Line Cancellation Project',
        gitInit: true,
      },
      agent: {
        name: 'Slow Station Worker',
        systemPrompt: 'Work slowly until cancelled.',
      },
      line: {
        name: 'Cancellable Pipeline',
        description: 'Single-station line for UI cancellation E2E verification',
        steps: [
          {
            name: 'LongWork',
            description: 'Long running station held open at barrier',
            agentName: 'Slow Station Worker',
            allowedNextStepNames: ['Finalizado'],
          },
        ],
      },
    });

    const projectId = seeded.project!.id;
    const lineId = seeded.line!.id;
    const barrierId = 'e2e-line-cancel-barrier';
    const { lines } = createPageObjects(page);

    await control.enqueueModel({
      id: 'cancel-station-turn',
      model: 'e2e-model',
      chunks: [{ text: 'Long station started processing...' }, { barrier: barrierId }, { text: 'SHOULD_NEVER_FINISH' }],
      expectedOutcome: 'cancelled',
    });

    try {
      await lines.gotoLineMonitor(projectId, lineId);
      await expect(lines.stationCard('LongWork')).toBeVisible();

      const prompt = 'Run slow station and cancel mid-flight';
      await lines.startTaskFromMonitor(prompt);

      // Wait until the real HTTP model turn arrives and is held open at our barrier
      await expect
        .poll(
          async () => {
            const state = await control.getModelRequests();
            return state.requests.some((req) => req.turnId === 'cancel-station-turn');
          },
          { timeout: 20_000 },
        )
        .toBe(true);

      await lines.openTaskFromMonitor(new RegExp(prompt, 'i'));
      await expect(lines.cancelTaskButton).toBeVisible({ timeout: 15_000 });
      await lines.cancelTaskButton.click();

      // Assert Cancelled status appears in UI and persists after reload
      await lines.waitForTaskStatus(/Cancelled|Cancelado/i, 20_000);
      await expect(lines.cancelTaskButton).toBeHidden({ timeout: 15_000 });
      await expect(lines.executionSection).not.toContainText('SHOULD_NEVER_FINISH');

      await page.reload();
      await expect(lines.executionSection).toBeVisible();
      await lines.waitForTaskStatus(/Cancelled|Cancelado/i, 15_000);
    } finally {
      await control.releaseBarrier(barrierId).catch(() => undefined);
    }

    expect(pageErrors).toEqual([]);
  });
});
