import type { Page } from '@playwright/test';
import { expect, openAgentDraft, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Workspace Tools - Agents', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_agents', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_agents', {}, [{ id: '1', name: 'Agent A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List agents');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_agents').first()).toBeVisible({ timeout: 15000 });
  });

  test('list_tools', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tools', { agentId: '1' }, [{ name: 'file_read' }]));
    await page.fill('textarea[aria-label="Message"]', 'List tools');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_tools').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_agent', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_agent', { name: 'New Agent', description: 'Desc' }, { id: '2', name: 'New Agent' }));
    await page.fill('textarea[aria-label="Message"]', 'Create agent');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_agent').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_agent', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_agent', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update agent');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_agent').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_agent', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_agent', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete agent');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_agent').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Agencies', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_agencies', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_agencies', {}, [{ id: '1', name: 'Agency A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List agencies');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_agencies').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_agency', { name: 'New Agency' }, { id: '2', name: 'New Agency' }));
    await page.fill('textarea[aria-label="Message"]', 'Create agency');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_agency').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_agency', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update agency');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_agency').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_agency', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete agency');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_agency').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Models', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_models', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_models', {}, [{ id: '1', name: 'gpt-4' }]));
    await page.fill('textarea[aria-label="Message"]', 'List models');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_models').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Projects', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_projects', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_projects', {}, [{ id: '1', name: 'Project A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List projects');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_projects').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_project', { name: 'New Project' }, { id: '2', name: 'New Project' }));
    await page.fill('textarea[aria-label="Message"]', 'Create project');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_project').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_project', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update project');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_project').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_project', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete project');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_project').first()).toBeVisible({ timeout: 15000 });
  });

  test('link_agency_to_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('link_agency_to_project', { projectId: '1', agencyId: '2' }, 'Linked'));
    await page.fill('textarea[aria-label="Message"]', 'Link agency to project');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('link_agency_to_project').first()).toBeVisible({ timeout: 15000 });
  });

  test('unlink_agency_from_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('unlink_agency_from_project', { projectId: '1', agencyId: '2' }, 'Unlinked'));
    await page.fill('textarea[aria-label="Message"]', 'Unlink agency');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('unlink_agency_from_project').first()).toBeVisible({ timeout: 15000 });
  });

  test('link_agent_to_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('link_agent_to_project', { projectId: '1', agentId: '2' }, 'Linked'));
    await page.fill('textarea[aria-label="Message"]', 'Link agent to project');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('link_agent_to_project').first()).toBeVisible({ timeout: 15000 });
  });

  test('unlink_agent_from_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('unlink_agent_from_project', { projectId: '1', agentId: '2' }, 'Unlinked'));
    await page.fill('textarea[aria-label="Message"]', 'Unlink agent');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('unlink_agent_from_project').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Steps', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_steps', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_steps', { agencyId: '1' }, [{ id: '1', name: 'Step A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List steps');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_steps').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_step', { name: 'New Step', agencyId: '1', agentId: '1' }, { id: '2', name: 'New Step' }));
    await page.fill('textarea[aria-label="Message"]', 'Create step');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_step').first()).toBeVisible({ timeout: 15000 });
  });

  test('add_parallel_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('add_parallel_step', { stepId: '1', agentId: '2' }, { id: '3' }));
    await page.fill('textarea[aria-label="Message"]', 'Add parallel step');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('add_parallel_step').first()).toBeVisible({ timeout: 15000 });
  });

  test('set_step_sub_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('set_step_sub_agency', { stepId: '1', subAgencyId: '2' }, 'Set'));
    await page.fill('textarea[aria-label="Message"]', 'Set sub agency');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('set_step_sub_agency').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_step', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update step');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_step').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_step', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete step');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_step').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Commands', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('create_command', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('create_command', { name: 'Summarize', description: 'Summarize text', projectId: '1' }, { id: '1', name: 'Summarize' }),
    );
    await page.fill('textarea[aria-label="Message"]', 'Create command');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_command').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Skills', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_skills', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_skills', {}, [{ id: '1', name: 'Skill A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List skills');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_skills').first()).toBeVisible({ timeout: 15000 });
  });

  test('list_skill_groups', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_skill_groups', {}, [{ id: '1', name: 'Group A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List skill groups');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_skill_groups').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_skill', { name: 'New Skill' }, { id: '2', name: 'New Skill' }));
    await page.fill('textarea[aria-label="Message"]', 'Create skill');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_skill').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_skill', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update skill');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_skill').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_skill', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete skill');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_skill').first()).toBeVisible({ timeout: 15000 });
  });

  test('search_skills', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('search_skills', { query: 'test' }, [{ id: '1', name: 'Test Skill' }]));
    await page.fill('textarea[aria-label="Message"]', 'Search skills');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('search_skills').first()).toBeVisible({ timeout: 15000 });
  });

  test('read_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('read_skill', { id: '1' }, { id: '1', name: 'Skill A', content: 'skill content' }));
    await page.fill('textarea[aria-label="Message"]', 'Read skill');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('read_skill').first()).toBeVisible({ timeout: 15000 });
  });

  test('execute_skill_script', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('execute_skill_script', { skillId: '1', input: 'data' }, 'Execution output'));
    await page.fill('textarea[aria-label="Message"]', 'Execute skill');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('execute_skill_script').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - MCPs', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_mcps', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_mcps', {}, [{ id: '1', name: 'MCP A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List MCPs');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_mcps').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_mcp', { name: 'New MCP', command: 'npx mcp' }, { id: '2', name: 'New MCP' }));
    await page.fill('textarea[aria-label="Message"]', 'Create MCP');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_mcp').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_mcp', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update MCP');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_mcp').first()).toBeVisible({ timeout: 15000 });
  });

  test('connect_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('connect_mcp', { id: '1' }, 'Connected'));
    await page.fill('textarea[aria-label="Message"]', 'Connect MCP');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('connect_mcp').first()).toBeVisible({ timeout: 15000 });
  });

  test('disconnect_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('disconnect_mcp', { id: '1' }, 'Disconnected'));
    await page.fill('textarea[aria-label="Message"]', 'Disconnect MCP');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('disconnect_mcp').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_mcp', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete MCP');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_mcp').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Memories', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('query_memories', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('query_memories', {}, [{ id: '1', title: 'Memory A' }]));
    await page.fill('textarea[aria-label="Message"]', 'Query memories');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('query_memories').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_memory', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_memory', { title: 'New Memory', content: 'data' }, { id: '2', title: 'New Memory' }));
    await page.fill('textarea[aria-label="Message"]', 'Create memory');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_memory').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_memory', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_memory', { id: '1', content: 'updated' }, { id: '1', title: 'Memory A' }));
    await page.fill('textarea[aria-label="Message"]', 'Update memory');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_memory').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_memory', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_memory', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete memory');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_memory').first()).toBeVisible({ timeout: 15000 });
  });

  test('query_memory_profiles', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('query_memory_profiles', {}, [{ id: '1', name: 'Profile A' }]));
    await page.fill('textarea[aria-label="Message"]', 'Query memory profiles');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('query_memory_profiles').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_memory_profile', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_memory_profile', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update memory profile');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_memory_profile').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Triggers', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_triggers', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_triggers', {}, [{ id: '1', name: 'Trigger A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List triggers');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_triggers').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_trigger', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture(
        'create_trigger',
        { name: 'New Trigger', type: 'cron', cronExpression: '0 * * * *', agentId: '550e8400-e29b-41d4-a716-446655440000' },
        { id: '2', name: 'New Trigger' },
      ),
    );
    await page.fill('textarea[aria-label="Message"]', 'Create trigger');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_trigger').first()).toBeVisible({ timeout: 15000 });
  });

  test('update_trigger', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_trigger', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea[aria-label="Message"]', 'Update trigger');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('update_trigger').first()).toBeVisible({ timeout: 15000 });
  });

  test('delete_trigger', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_trigger', { id: '1' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete trigger');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('delete_trigger').first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Tasks', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('list_tasks', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tasks', {}, [{ id: '1', name: 'Task A', status: 'pending' }]));
    await page.fill('textarea[aria-label="Message"]', 'List tasks');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_tasks').first()).toBeVisible({ timeout: 15000 });
  });

  test('get_task', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('get_task', { id: '1' }, { id: '1', name: 'Task A', status: 'completed' }));
    await page.fill('textarea[aria-label="Message"]', 'Get task');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('get_task').first()).toBeVisible({ timeout: 15000 });
  });

  test('create_task', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_task', { name: 'New Task', agencyId: '1' }, { id: '2', name: 'New Task' }));
    await page.fill('textarea[aria-label="Message"]', 'Create task');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('create_task').first()).toBeVisible({ timeout: 15000 });
  });

  test('execute_task', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('execute_task', { id: '1' }, { status: 'running' }));
    await page.fill('textarea[aria-label="Message"]', 'Execute task');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('execute_task').first()).toBeVisible({ timeout: 15000 });
  });

  test('list_tasks_by_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tasks_by_agency', { agencyId: '1' }, [{ id: '1', name: 'Task A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List tasks by agency');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_tasks_by_agency').first()).toBeVisible({ timeout: 15000 });
  });

  test('list_tasks_by_status', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tasks_by_status', { status: 'completed' }, [{ id: '1', name: 'Task A' }]));
    await page.fill('textarea[aria-label="Message"]', 'List tasks by status');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('list_tasks_by_status').first()).toBeVisible({ timeout: 15000 });
  });
});
