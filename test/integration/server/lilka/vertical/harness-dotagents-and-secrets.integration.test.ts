import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { createLilkaAppHarness, type LilkaAppHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace, type TempWorkspace } from '../../../../harnesses/temp-workspace';

async function collectFilesRecursively(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFilesRecursively(fullPath)));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Vertical backend integration — .agents/ harness sync, local secret vault, and MCP/connector lifecycle', () => {
  let harness: LilkaAppHarness<true, false>;
  let projectWorkspace: TempWorkspace;
  let projectId: string;

  beforeAll(async () => {
    harness = await createLilkaAppHarness({
      skipSeeds: true,
      prefix: 'lilka-vertical-harness-secrets',
    });
    projectWorkspace = createTempWorkspace('lilka-vertical-git-project', { git: true });

    const createdProject = await harness.trpcClient.projectRouter.createProject.mutate({
      name: 'Vertical Harness Project',
      description: 'Project for bidirectional .agents sync and secret isolation',
      localFolderPath: projectWorkspace.root,
    });
    projectId = createdProject.id;
  }, 60_000);

  afterAll(async () => {
    await harness?.close();
    projectWorkspace?.cleanup();
  });

  it('performs bidirectional .agents/ harness sync (DB -> disk and disk -> DB) over tRPC', async () => {
    // Direction 1 (DB -> .agents/): create a project-scoped agent in DB, then initialize & share the harness
    const dbAgent = await harness.trpcClient.agentRouter.createAgent.mutate({
      name: 'Harness Sync Planner',
      description: 'Created in SQLite and exported to .agents',
      systemPrompt: 'Plan vertical slices carefully.',
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: projectId,
    });
    expect(dbAgent.id).toBeTruthy();

    const initialized = await harness.trpcClient.harnessRouter.initialize.mutate({ projectId });
    expect(initialized.projectId).toBe(projectId);
    expect(initialized.status.configured).toBe(true);

    const shared = await harness.trpcClient.harnessRouter.setSharing.mutate({ projectId, enabled: true });
    expect(shared.enabled).toBe(true);

    const dotAgentsDir = join(projectWorkspace.root, '.agents');
    expect(existsSync(dotAgentsDir)).toBe(true);

    const exportedFiles = await collectFilesRecursively(dotAgentsDir);
    const agentFiles = exportedFiles.filter((filePath) => filePath.endsWith('agent.md'));
    const exportedAgentContents = await Promise.all(agentFiles.map((filePath) => readFile(filePath, 'utf8')));
    expect(exportedAgentContents.some((content) => content.includes('Harness Sync Planner') && content.includes('Plan vertical slices carefully.'))).toBe(true);

    // Direction 2 (.agents/ -> DB): author a new portable agent on disk and reconcile back into SQLite
    const diskAgentDir = join(dotAgentsDir, 'agents', 'disk-security-reviewer');
    await mkdir(diskAgentDir, { recursive: true });
    await writeFile(
      join(diskAgentDir, 'agent.md'),
      `---
id: 66666666-6666-4666-8666-666666666601
name: Disk Security Reviewer
description: Imported from .agents/agents on disk
---
Audit every boundary and redact secrets.
`,
      'utf8',
    );

    await harness.trpcClient.harnessRouter.reconcile.mutate({ projectId });

    const projectAgents = await harness.trpcClient.agentRouter.queryAgentsByProject.query({ projectId });
    const importedAgent = projectAgents.find((agent) => agent.name === 'Disk Security Reviewer');
    expect(importedAgent).toBeDefined();
    expect(importedAgent?.systemPrompt).toContain('Audit every boundary and redact secrets.');

    const status = await harness.trpcClient.harnessRouter.status.query({ id: projectId });
    expect(status.configured).toBe(true);
    expect(status.portable?.sync?.enabled).toBe(true);
  }, 45_000);

  it('persists, redacts on list, reveals on demand, revokes local secrets, and guarantees zero leakage into .agents/', async () => {
    const apiTokenPlaintext = 'sk_live_VERTICAL_SUPER_SECRET_TOKEN_987654321';
    const deployKeyPlaintext = 'deploy_key_DO_NOT_EXPORT_TO_DOTAGENTS_12345';

    const createdSecret = await harness.trpcClient.localSecretRouter.createUserProjectSecret.mutate({
      projectId,
      name: 'VERTICAL_API_TOKEN',
      value: apiTokenPlaintext,
    });
    expect(createdSecret.id).toBeTruthy();
    expect(createdSecret.name).toBe('VERTICAL_API_TOKEN');
    expect(JSON.stringify(createdSecret)).not.toContain(apiTokenPlaintext);

    const savedScoped = await harness.trpcClient.localSecretRouter.saveScopedSecrets.mutate({
      scope: 'project',
      projectId,
      entries: [{ name: 'DEPLOY_SECRET_KEY', value: deployKeyPlaintext }],
    });
    expect(savedScoped.scope).toBe('project');
    expect(savedScoped.savedNames).toContain('DEPLOY_SECRET_KEY');

    // Listing secrets must return only metadata — never plaintext values
    const listed = await harness.trpcClient.localSecretRouter.listUserProjectSecrets.query({ projectId });
    expect(listed.some((item) => item.name === 'VERTICAL_API_TOKEN')).toBe(true);
    expect(listed.some((item) => item.name === 'DEPLOY_SECRET_KEY')).toBe(true);
    expect(JSON.stringify(listed)).not.toContain(apiTokenPlaintext);
    expect(JSON.stringify(listed)).not.toContain(deployKeyPlaintext);

    // Status query reports configured names without exposing values
    const status = await harness.trpcClient.localSecretRouter.queryScopedSecretsStatus.query({
      scope: 'project',
      projectId,
      names: ['VERTICAL_API_TOKEN', 'DEPLOY_SECRET_KEY', 'MISSING_KEY'],
    });
    expect(status.configuredNames).toContain('VERTICAL_API_TOKEN');
    expect(status.configuredNames).toContain('DEPLOY_SECRET_KEY');
    expect(status.configuredNames).not.toContain('MISSING_KEY');
    expect(JSON.stringify(status)).not.toContain(apiTokenPlaintext);

    // Explicit reveal returns the persisted secret value
    const revealed = await harness.trpcClient.localSecretRouter.revealUserProjectSecret.mutate({
      projectId,
      secretId: createdSecret.id,
    });
    expect(revealed.value).toBe(apiTokenPlaintext);

    // Reconcile harness after secrets exist and verify:
    // 1. Local .agents/.env has owner-only 0600 permissions and is gitignored (never committed/shared)
    // 2. .agents/.env.example lists only key names with zero plaintext values
    // 3. Every portable/tracked file under .agents/ (everything except the gitignored .agents/.env) contains ZERO secret values
    await harness.trpcClient.harnessRouter.reconcile.mutate({ projectId });
    const dotAgentsDir = join(projectWorkspace.root, '.agents');
    const envFilePath = join(dotAgentsDir, '.env');
    const envExamplePath = join(dotAgentsDir, '.env.example');
    const gitignorePath = join(dotAgentsDir, '.gitignore');

    expect(existsSync(envFilePath)).toBe(true);
    expect((await stat(envFilePath)).mode & 0o777).toBe(0o600);
    expect(await readFile(gitignorePath, 'utf8')).toContain('.env');
    const ignored = execFileSync('git', ['check-ignore', '.agents/.env'], { cwd: projectWorkspace.root, encoding: 'utf8' }).trim();
    expect(ignored).toBe('.agents/.env');

    const exampleContent = await readFile(envExamplePath, 'utf8');
    expect(exampleContent).toContain('VERTICAL_API_TOKEN=');
    expect(exampleContent).toContain('DEPLOY_SECRET_KEY=');
    expect(exampleContent).not.toContain(apiTokenPlaintext);
    expect(exampleContent).not.toContain(deployKeyPlaintext);

    const dotAgentsFiles = await collectFilesRecursively(dotAgentsDir);
    const portableFiles = dotAgentsFiles.filter((filePath) => filePath !== envFilePath);
    expect(portableFiles.length).toBeGreaterThan(0);
    for (const filePath of portableFiles) {
      const content = await readFile(filePath, 'utf8');
      expect(content).not.toContain(apiTokenPlaintext);
      expect(content).not.toContain(deployKeyPlaintext);
    }

    // Revoke removes the secret and subsequent reveal fails
    await harness.trpcClient.localSecretRouter.revokeUserProjectSecret.mutate({
      projectId,
      secretId: createdSecret.id,
    });
    const afterRevoke = await harness.trpcClient.localSecretRouter.listUserProjectSecrets.query({ projectId });
    expect(afterRevoke.some((item) => item.id === createdSecret.id)).toBe(false);
    await expect(
      harness.trpcClient.localSecretRouter.revealUserProjectSecret.mutate({
        projectId,
        secretId: createdSecret.id,
      }),
    ).rejects.toThrow();
  }, 45_000);

  it('exercises MCP server and external connector registration CRUD lifecycles over tRPC', async () => {
    // 1. MCP registration lifecycle
    const policy = await harness.trpcClient.mcpRouter.securityPolicyInfo.query();
    expect(Array.isArray(policy.allowedStdioCommands)).toBe(true);
    expect(policy.allowedStdioCommands.length).toBeGreaterThan(0);

    const allowedCommand = policy.allowedStdioCommands[0];
    const createdMcp = await harness.trpcClient.mcpRouter.createMcp.mutate({
      name: 'vertical-docs-mcp',
      transport: McpTransport.STDIO,
      command: allowedCommand,
      args: ['-y', '@example/vertical-docs-mcp'],
    });
    expect(createdMcp.id).toBeTruthy();
    expect(createdMcp.name).toBe('vertical-docs-mcp');
    expect(createdMcp.connectionStatus).toBe('disconnected');

    const queriedMcp = await harness.trpcClient.mcpRouter.queryMcpById.query({ id: createdMcp.id });
    expect(queriedMcp.command).toBe(allowedCommand);

    const catalog = await harness.trpcClient.mcpRouter.queryMcpCatalog.query();
    expect(catalog.some((entry) => entry.id === createdMcp.id && entry.name === 'vertical-docs-mcp')).toBe(true);

    const updatedMcp = await harness.trpcClient.mcpRouter.updateMcp.mutate({
      id: createdMcp.id,
      name: 'vertical-docs-mcp-v2',
      transport: McpTransport.STDIO,
      command: allowedCommand,
      args: ['-y', '@example/vertical-docs-mcp-v2'],
    });
    expect(updatedMcp.name).toBe('vertical-docs-mcp-v2');
    expect(updatedMcp.args).toEqual(['-y', '@example/vertical-docs-mcp-v2']);

    await harness.trpcClient.mcpRouter.deleteMcp.mutate({ id: createdMcp.id });
    const mcpsAfterDelete = await harness.trpcClient.mcpRouter.queryMcps.query();
    expect(mcpsAfterDelete.some((entry) => entry.id === createdMcp.id)).toBe(false);

    // 2. Connector provider discovery + connection lifecycle
    const providers = await harness.trpcClient.connectorRouter.listProviders.query();
    expect(providers.length).toBeGreaterThan(0);
    const chosenProvider = providers.find((provider) => provider.slug === 'notion') ?? providers[0];
    expect(chosenProvider).toBeDefined();

    const connection = await harness.trpcClient.connectorRouter.createConnection.mutate({
      providerSlug: chosenProvider.slug,
      displayName: 'Vertical Workspace Connector',
      authMethod: 'api_key',
    });
    expect(connection.id).toBeTruthy();
    expect(connection.providerSlug).toBe(chosenProvider.slug);
    expect(connection.status).toBe('connected');
    expect(connection.accountLabel).toBeUndefined();
    expect(connection.oauthConnectionId).toBeUndefined();

    const listedConnections = await harness.trpcClient.connectorRouter.listConnections.query();
    expect(listedConnections.some((item) => item.id === connection.id)).toBe(true);

    const fetchedConnection = await harness.trpcClient.connectorRouter.getConnection.query({ id: connection.id });
    expect(fetchedConnection?.displayName).toBe('Vertical Workspace Connector');

    const updatedConnection = await harness.trpcClient.connectorRouter.updateConfig.mutate({
      id: connection.id,
      displayName: 'Vertical Workspace Connector Updated',
      providerConfig: { workspace: 'vertical-test-updated' },
    });
    expect(updatedConnection.displayName).toBe('Vertical Workspace Connector Updated');
    expect(updatedConnection.providerConfig).toEqual({ workspace: 'vertical-test-updated' });

    const deletedConnection = await harness.trpcClient.connectorRouter.deleteConnection.mutate({ id: connection.id });
    expect(deletedConnection.success).toBe(true);
    expect(await harness.trpcClient.connectorRouter.getConnection.query({ id: connection.id })).toBeNull();
  }, 45_000);
});
