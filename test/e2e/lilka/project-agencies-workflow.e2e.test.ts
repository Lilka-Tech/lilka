import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createTRPCClient, httpLink } from '@trpc/client';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let baseUrl: string;
let trpc: any;

beforeAll(async () => {
  ({ app, baseUrl } = await createE2EApp(
    [
      e2eModules.agents,
      e2eModules.agencies,
      e2eModules.steps,
      e2eModules.tasks,
      e2eModules.projects,
      e2eModules.conversations,
    ],
    { runToolBootstrap: false },
  ));

  trpc = createTRPCClient<any>({
    links: [httpLink({ url: `${baseUrl}/trpc` })],
  });
});

afterAll(async () => {
  await app.close();
});

describe('Project agencies workflow E2E', () => {
  it('links agency to project and binds agency task conversations by linkedTaskId', async () => {
    const agent = await trpc.agentRouter.createAgent.mutate({
      name: 'Project Agencies Agent',
      description: 'Agent for project agency workflow',
      systemPrompt: 'Execute tasks.',
    });
    const agency = await trpc.agencyRouter.createAgency.mutate({
      name: 'Project Agencies Workflow',
      description: 'Agency linked to a project for kanban monitoring',
      outputPath: './outputs/project-agencies',
    });
    await trpc.stepRouter.createStep.mutate({ agencyId: agency.id, agentId: agent.id, name: 'Work', order: 0 });

    const project = await trpc.projectRouter.createProject.mutate({
      name: 'Agencies Tab Project',
      emoji: 'KA',
      description: 'Project used to validate agencies tab data flow',
    });
    await trpc.projectRouter.linkAgency.mutate({ projectId: project.id, agencyId: agency.id });

    const task = await trpc.taskRouter.createTask.mutate({
      type: 'agency',
      agencyId: agency.id,
      input: 'Monitor this task on the project kanban',
      autoStart: false,
    });

    const conversation = await trpc.conversationRouter.createConversation.mutate({
      kind: 'agency',
      surface: 'chat',
      targetId: agency.id,
      targetName: agency.name,
      title: 'Monitor this task on the project kanban',
      linkedTaskId: task.id,
      projectId: project.id,
    });

    const projectConversations = await trpc.conversationRouter.queryConversations.query({ projectId: project.id });
    const linked = projectConversations.find((item: { linkedTaskId?: string | null }) => item.linkedTaskId === task.id);

    expect(linked?.id).toBe(conversation.id);
    expect(linked?.kind).toBe('agency');
    expect(linked?.targetId).toBe(agency.id);

    const projectRecord = await trpc.projectRouter.queryProjectById.query({ id: project.id });
    expect(projectRecord.linkedAgencyIds).toContain(agency.id);
  });
});
