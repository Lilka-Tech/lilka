import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { MessageStreamChunk } from '../../../../src/server/shared/types/message-generation.type';
import type { SeedPayload, SeedResult } from './setup';

export type MockFixture = MessageStreamChunk[];

function getServerUrl(): string {
  try {
    return readFileSync(path.resolve(__dirname, '.server-url'), 'utf-8').trim();
  } catch {
    return 'http://127.0.0.1:3000';
  }
}

export interface AgencyMockApi {
  seed(payload: SeedPayload): Promise<SeedResult>;
  registerStepFixture(stepId: string, fixture: MockFixture): Promise<void>;
  registerSequentialFixture(fixture: MockFixture): Promise<void>;
  registerFixture(agentName: string, fixture: MockFixture): Promise<void>;
  clearFixtures(): Promise<void>;
  createAndStartTask(agencyId: string, input: string): Promise<{ id: string }>;
  waitForTask(taskId: string, timeoutMs?: number): Promise<TaskResult>;
  queryTasksByAgency(agencyId: string): Promise<TaskResult[]>;
  waitForAgencyWorkflow(agencyId: string, timeoutMs?: number): Promise<TaskResult[]>;
  queryTask(taskId: string): Promise<TaskResult>;
  cancelTask(taskId: string): Promise<void>;
}

export type TaskResult = {
  id: string;
  status: string;
  input: string;
  output?: string | null;
  stepExecutions?: StepExecution[] | null;
};

export type StepExecution = {
  stepId: string;
  stepName: string;
  agentId?: string | null;
  agentName?: string | null;
  input: string;
  output?: string | null;
  status: string;
  attempt?: number;
  validation?: { status: string; feedback?: string } | null;
};

export const test = base.extend<{ agencyApi: AgencyMockApi }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright fixture that depends on no other fixtures.
  agencyApi: async ({}, use) => {
    const serverUrl = getServerUrl();

    const api: AgencyMockApi = {
      async seed(payload) {
        const res = await fetch(`${serverUrl}/__e2e/agency/seed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const err = await res.text();
          throw new Error(`Seed failed: ${err}`);
        }
        return res.json();
      },

      async registerStepFixture(stepId, fixture) {
        await fetch(`${serverUrl}/__e2e/fixtures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stepId, fixture }),
        });
      },

      async registerSequentialFixture(fixture) {
        await fetch(`${serverUrl}/__e2e/fixtures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sequential: true, fixture }),
        });
      },

      async registerFixture(agentName, fixture) {
        await fetch(`${serverUrl}/__e2e/fixtures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentName, fixture }),
        });
      },

      async clearFixtures() {
        await fetch(`${serverUrl}/__e2e/fixtures/clear`, { method: 'POST' });
      },

      async createAndStartTask(agencyId, input) {
        // Create task via tRPC mutation
        const createRes = await fetch(`${serverUrl}/trpc/taskRouter.createTask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // Start exactly once below. Combining autoStart with startTask races two
          // executors against the same task and makes fixture consumption flaky.
          body: JSON.stringify({ type: 'agency', agencyId, input, autoStart: false }),
        });
        const createData = (await createRes.json()) as any;
        const task = createData?.result?.data ?? createData;
        if (!task?.id) throw new Error(`Failed to create task: ${JSON.stringify(createData)}`);

        // Start the task
        await fetch(`${serverUrl}/trpc/taskRouter.startTask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: task.id }),
        });

        return { id: task.id };
      },

      async waitForTask(taskId, timeoutMs = 30_000) {
        const start = Date.now();
        let lastTask: TaskResult | null = null;
        while (Date.now() - start < timeoutMs) {
          const task = await api.queryTask(taskId);
          lastTask = task;
          if (['completed', 'failed', 'cancelled'].includes(task.status)) return task;
          await new Promise((r) => setTimeout(r, 200));
        }
        throw new Error(`Task ${taskId} did not complete within ${timeoutMs}ms. Last state: ${JSON.stringify(lastTask)}`);
      },

      async queryTasksByAgency(agencyId) {
        const res = await fetch(`${serverUrl}/trpc/taskRouter.queryTasksByAgency?input=${encodeURIComponent(JSON.stringify({ agencyId }))}`);
        const data = (await res.json()) as any;
        return data?.result?.data ?? data ?? [];
      },

      async waitForAgencyWorkflow(agencyId, timeoutMs = 45_000) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          const tasks = await api.queryTasksByAgency(agencyId);
          if (tasks.length > 0 && tasks.every((task) => ['completed', 'failed', 'cancelled'].includes(task.status))) {
            return tasks;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        throw new Error(`Agency ${agencyId} workflow did not settle within ${timeoutMs}ms`);
      },

      async queryTask(taskId) {
        const res = await fetch(`${serverUrl}/trpc/taskRouter.queryTaskById?input=${encodeURIComponent(JSON.stringify({ id: taskId }))}`);
        const data = (await res.json()) as any;
        return data?.result?.data ?? data;
      },

      async cancelTask(taskId) {
        await fetch(`${serverUrl}/trpc/taskRouter.cancelTask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: taskId }),
        });
      },
    };

    await api.clearFixtures();
    await use(api);
  },
});

export { expect };
