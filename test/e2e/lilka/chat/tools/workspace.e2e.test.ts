import { expect, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'E2E Agent';

test.describe('Workspace Tools - Agents', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_agents', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_agents', {}, [{ id: '1', name: 'Agent A' }]));
    await page.fill('textarea', 'List agents');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_agents')).toBeVisible({ timeout: 15000 });
  });

  test('list_tools', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tools', { agentId: '1' }, [{ name: 'file_read' }]));
    await page.fill('textarea', 'List tools');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_tools')).toBeVisible({ timeout: 15000 });
  });

  test('create_agent', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_agent', { name: 'New Agent', description: 'Desc' }, { id: '2', name: 'New Agent' }));
    await page.fill('textarea', 'Create agent');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_agent')).toBeVisible({ timeout: 15000 });
  });

  test('update_agent', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_agent', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update agent');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_agent')).toBeVisible({ timeout: 15000 });
  });

  test('delete_agent', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_agent', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete agent');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_agent')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Agencies', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_agencies', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_agencies', {}, [{ id: '1', name: 'Agency A' }]));
    await page.fill('textarea', 'List agencies');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_agencies')).toBeVisible({ timeout: 15000 });
  });

  test('create_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_agency', { name: 'New Agency' }, { id: '2', name: 'New Agency' }));
    await page.fill('textarea', 'Create agency');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_agency')).toBeVisible({ timeout: 15000 });
  });

  test('update_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_agency', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update agency');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_agency')).toBeVisible({ timeout: 15000 });
  });

  test('delete_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_agency', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete agency');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_agency')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Models', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_models', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_models', {}, [{ id: '1', name: 'gpt-4' }]));
    await page.fill('textarea', 'List models');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_models')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Projects', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_projects', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_projects', {}, [{ id: '1', name: 'Project A' }]));
    await page.fill('textarea', 'List projects');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_projects')).toBeVisible({ timeout: 15000 });
  });

  test('create_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_project', { name: 'New Project' }, { id: '2', name: 'New Project' }));
    await page.fill('textarea', 'Create project');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_project')).toBeVisible({ timeout: 15000 });
  });

  test('update_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_project', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update project');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_project')).toBeVisible({ timeout: 15000 });
  });

  test('delete_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_project', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete project');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_project')).toBeVisible({ timeout: 15000 });
  });

  test('link_agency_to_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('link_agency_to_project', { projectId: '1', agencyId: '2' }, 'Linked'));
    await page.fill('textarea', 'Link agency to project');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=link_agency_to_project')).toBeVisible({ timeout: 15000 });
  });

  test('unlink_agency_from_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('unlink_agency_from_project', { projectId: '1', agencyId: '2' }, 'Unlinked'));
    await page.fill('textarea', 'Unlink agency');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=unlink_agency_from_project')).toBeVisible({ timeout: 15000 });
  });

  test('link_agent_to_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('link_agent_to_project', { projectId: '1', agentId: '2' }, 'Linked'));
    await page.fill('textarea', 'Link agent to project');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=link_agent_to_project')).toBeVisible({ timeout: 15000 });
  });

  test('unlink_agent_from_project', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('unlink_agent_from_project', { projectId: '1', agentId: '2' }, 'Unlinked'));
    await page.fill('textarea', 'Unlink agent');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=unlink_agent_from_project')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Steps', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_steps', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_steps', { agencyId: '1' }, [{ id: '1', name: 'Step A' }]));
    await page.fill('textarea', 'List steps');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_steps')).toBeVisible({ timeout: 15000 });
  });

  test('create_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_step', { name: 'New Step', agencyId: '1', agentId: '1' }, { id: '2', name: 'New Step' }));
    await page.fill('textarea', 'Create step');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_step')).toBeVisible({ timeout: 15000 });
  });

  test('add_parallel_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('add_parallel_step', { stepId: '1', agentId: '2' }, { id: '3' }));
    await page.fill('textarea', 'Add parallel step');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=add_parallel_step')).toBeVisible({ timeout: 15000 });
  });

  test('set_step_sub_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('set_step_sub_agency', { stepId: '1', subAgencyId: '2' }, 'Set'));
    await page.fill('textarea', 'Set sub agency');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=set_step_sub_agency')).toBeVisible({ timeout: 15000 });
  });

  test('update_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_step', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update step');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_step')).toBeVisible({ timeout: 15000 });
  });

  test('delete_step', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_step', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete step');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_step')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Commands', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('create_command', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('create_command', { name: 'Summarize', description: 'Summarize text', agentId: '1' }, { id: '1', name: 'Summarize' }),
    );
    await page.fill('textarea', 'Create command');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_command')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Skills', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_skills', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_skills', {}, [{ id: '1', name: 'Skill A' }]));
    await page.fill('textarea', 'List skills');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_skills')).toBeVisible({ timeout: 15000 });
  });

  test('list_skill_groups', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_skill_groups', {}, [{ id: '1', name: 'Group A' }]));
    await page.fill('textarea', 'List skill groups');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_skill_groups')).toBeVisible({ timeout: 15000 });
  });

  test('create_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_skill', { name: 'New Skill' }, { id: '2', name: 'New Skill' }));
    await page.fill('textarea', 'Create skill');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_skill')).toBeVisible({ timeout: 15000 });
  });

  test('update_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_skill', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update skill');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_skill')).toBeVisible({ timeout: 15000 });
  });

  test('delete_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_skill', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete skill');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_skill')).toBeVisible({ timeout: 15000 });
  });

  test('search_skills', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('search_skills', { query: 'test' }, [{ id: '1', name: 'Test Skill' }]));
    await page.fill('textarea', 'Search skills');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=search_skills')).toBeVisible({ timeout: 15000 });
  });

  test('read_skill', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('read_skill', { id: '1' }, { id: '1', name: 'Skill A', content: 'skill content' }));
    await page.fill('textarea', 'Read skill');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=read_skill')).toBeVisible({ timeout: 15000 });
  });

  test('execute_skill_script', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('execute_skill_script', { skillId: '1', input: 'data' }, 'Execution output'));
    await page.fill('textarea', 'Execute skill');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=execute_skill_script')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - MCPs', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_mcps', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_mcps', {}, [{ id: '1', name: 'MCP A' }]));
    await page.fill('textarea', 'List MCPs');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_mcps')).toBeVisible({ timeout: 15000 });
  });

  test('create_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_mcp', { name: 'New MCP', command: 'npx mcp' }, { id: '2', name: 'New MCP' }));
    await page.fill('textarea', 'Create MCP');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_mcp')).toBeVisible({ timeout: 15000 });
  });

  test('update_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_mcp', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update MCP');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_mcp')).toBeVisible({ timeout: 15000 });
  });

  test('connect_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('connect_mcp', { id: '1' }, 'Connected'));
    await page.fill('textarea', 'Connect MCP');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=connect_mcp')).toBeVisible({ timeout: 15000 });
  });

  test('disconnect_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('disconnect_mcp', { id: '1' }, 'Disconnected'));
    await page.fill('textarea', 'Disconnect MCP');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=disconnect_mcp')).toBeVisible({ timeout: 15000 });
  });

  test('delete_mcp', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_mcp', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete MCP');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_mcp')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Memories', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('query_memories', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('query_memories', {}, [{ id: '1', title: 'Memory A' }]));
    await page.fill('textarea', 'Query memories');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=query_memories')).toBeVisible({ timeout: 15000 });
  });

  test('create_memory', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_memory', { title: 'New Memory', content: 'data' }, { id: '2', title: 'New Memory' }));
    await page.fill('textarea', 'Create memory');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_memory')).toBeVisible({ timeout: 15000 });
  });

  test('update_memory', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_memory', { id: '1', content: 'updated' }, { id: '1', title: 'Memory A' }));
    await page.fill('textarea', 'Update memory');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_memory')).toBeVisible({ timeout: 15000 });
  });

  test('delete_memory', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_memory', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete memory');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_memory')).toBeVisible({ timeout: 15000 });
  });

  test('query_memory_profiles', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('query_memory_profiles', {}, [{ id: '1', name: 'Profile A' }]));
    await page.fill('textarea', 'Query memory profiles');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=query_memory_profiles')).toBeVisible({ timeout: 15000 });
  });

  test('update_memory_profile', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_memory_profile', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update memory profile');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_memory_profile')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Triggers', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_triggers', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_triggers', {}, [{ id: '1', name: 'Trigger A' }]));
    await page.fill('textarea', 'List triggers');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_triggers')).toBeVisible({ timeout: 15000 });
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
    await page.fill('textarea', 'Create trigger');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_trigger')).toBeVisible({ timeout: 15000 });
  });

  test('update_trigger', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('update_trigger', { id: '1', name: 'Updated' }, { id: '1', name: 'Updated' }));
    await page.fill('textarea', 'Update trigger');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=update_trigger')).toBeVisible({ timeout: 15000 });
  });

  test('delete_trigger', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('delete_trigger', { id: '1' }, 'Deleted'));
    await page.fill('textarea', 'Delete trigger');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=delete_trigger')).toBeVisible({ timeout: 15000 });
  });
});

test.describe('Workspace Tools - Tasks', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('list_tasks', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tasks', {}, [{ id: '1', name: 'Task A', status: 'pending' }]));
    await page.fill('textarea', 'List tasks');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_tasks')).toBeVisible({ timeout: 15000 });
  });

  test('get_task', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('get_task', { id: '1' }, { id: '1', name: 'Task A', status: 'completed' }));
    await page.fill('textarea', 'Get task');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=get_task')).toBeVisible({ timeout: 15000 });
  });

  test('create_task', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('create_task', { name: 'New Task', agencyId: '1' }, { id: '2', name: 'New Task' }));
    await page.fill('textarea', 'Create task');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=create_task')).toBeVisible({ timeout: 15000 });
  });

  test('execute_task', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('execute_task', { id: '1' }, { status: 'running' }));
    await page.fill('textarea', 'Execute task');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=execute_task')).toBeVisible({ timeout: 15000 });
  });

  test('list_tasks_by_agency', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tasks_by_agency', { agencyId: '1' }, [{ id: '1', name: 'Task A' }]));
    await page.fill('textarea', 'List tasks by agency');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_tasks_by_agency')).toBeVisible({ timeout: 15000 });
  });

  test('list_tasks_by_status', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('list_tasks_by_status', { status: 'completed' }, [{ id: '1', name: 'Task A' }]));
    await page.fill('textarea', 'List tasks by status');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=list_tasks_by_status')).toBeVisible({ timeout: 15000 });
  });
});
