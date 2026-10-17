import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentContract } from '@/server/lilka/messages/domain/contracts/agent.contract';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CoreSkillsSeed } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ProjectTools } from '@/server/lilka/tools/outbound/tools/lilka/project.tools';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createTestApp, modules } from '../setup';

const live = process.env.LILKA_RUN_REAL_NATIVE_TOOLS === 'true';
(live ? it : it.skip)(
  'lets a real ACP discover and execute Lilka list_projects against the production container and isolated database',
  async () => {
    const dataDirectory = await mkdtemp(join(tmpdir(), 'lilka-native-tools-'));
    const previousDataDirectory = process.env.LILKA_DATA_DIR;
    process.env.LILKA_DATA_DIR = dataDirectory;
    let app: any;
    let connection: any;
    let adapter: AcpStreamAdapter | undefined;
    const evidence: any = { startedAt: new Date().toISOString(), calls: [] };
    try {
      ({ app } = await createTestApp([modules.messages, modules.projects, WorkspaceToolsModule]));
      const db = app.get(DataSource) as DataSource;
      // This fixture bypasses AppModule bootstrap; provision native skills before project tools can seed lilkagent.
      await app.get(CoreSkillsSeed).runBootstrap();
      app.get(ProjectTools).registerAll();
      const registry = app.get(ToolRegistryContract) as ToolRegistryContract;
      const definition = registry.get('list_projects');
      expect(definition?.execute).toBeDefined();
      evidence.schema = definition?.parametersSchema;
      const marker = `ACP_NATIVE_PROJECT_${crypto.randomUUID().slice(0, 8)}`;
      const project = await db.getRepository(ProjectEntity).save({ name: marker, description: 'Disposable native tool integration fixture' });
      const executionProject = await db.getRepository(ProjectEntity).save({ name: 'Native ACP QA execution scope' });
      const tool = await db.getRepository(ToolEntity).save({
        name: 'list_projects',
        description: definition!.description,
        parametersSchema: definition!.parametersSchema,
        source: 'lilka',
        kind: 'builtin',
      });
      const command = process.env.LILKA_QA_ACP_COMMAND;
      if (!command) throw new Error('LILKA_QA_ACP_COMMAND is required');
      const environment = process.env.LILKA_QA_ACP_ENV_FILE ? await readFile(process.env.LILKA_QA_ACP_ENV_FILE, 'utf8') : null;
      if (process.env.LILKA_QA_SAVED_CONFIG_FILE) {
        const saved = JSON.parse(await readFile(process.env.LILKA_QA_SAVED_CONFIG_FILE, 'utf8'));
        evidence.savedConfiguration = { model: saved.model, smallModel: saved.small_model };
      }
      const stored = await db.getRepository(AgentEntity).save({
        name: 'Isolated native tool ACP',
        type: AgentType.ACP,
        acpCommand: command,
        acpArgs: process.env.LILKA_QA_ACP_ARGS ?? '["acp"]',
        acpEnv: environment,
        acpOptions: process.env.LILKA_QA_ACP_MODEL ? { model: process.env.LILKA_QA_ACP_MODEL } : null,
        systemPrompt: 'Use authorized Lilka tools when asked. Never invent the result of a tool. Do not read files or run terminal commands.',
      });
      await db.getRepository(ToolCallPermissionEntity).save({ agentId: stored.id, kind: ToolCallPermissionKind.TOOL, toolId: tool.id });
      const agent = await app.get(AgentContract).queryAgentById(stored.id);
      const dispatcher = app.get(WorkspaceToolDispatcher) as WorkspaceToolDispatcher;
      const execute = dispatcher.execute.bind(dispatcher);
      dispatcher.execute = async (...args: Parameters<WorkspaceToolDispatcher['execute']>) => {
        const result = await execute(...args);
        evidence.calls.push({ tool: args[0], result });
        return result;
      };
      adapter = app.get(AcpStreamAdapter);
      const setup = new AbortController();
      const setupTimer = setTimeout(() => setup.abort(), 60_000);
      try {
        connection = await adapter!.openConnection({ agent, workspaceCwd: dataDirectory, projectId: executionProject.id, abortSignal: setup.signal });
      } finally {
        clearTimeout(setupTimer);
      }
      evidence.discovery = {
        ok: adapter!.toDiscoveryResult(connection).ok,
        model: adapter!.toDiscoveryResult(connection).configOptions.find((option) => option.id === 'model')?.currentValue,
        mcpServers: connection.mcpServerNames,
      };
      expect(connection.mcpServerNames).toContain('lilka-workspace');
      if (evidence.savedConfiguration) expect(evidence.discovery.model).toBe(evidence.savedConfiguration.model);
      const control = new AbortController();
      const timer = setTimeout(() => control.abort(), 150_000);
      let text = '';
      try {
        const stream = adapter!.generateStream({
          agent,
          history: [],
          userPrompt:
            'Use the lilka-workspace MCP tools to discover and execute list_projects with empty arguments. Search/read its schema first if needed. Report the exact name and id of the project whose name starts with ACP_NATIVE_PROJECT_. The name is unknown to you until you execute the tool. Do not use files, shell or external services.',
          connection,
          keepAlive: true,
          projectId: executionProject.id,
          workspaceCwd: dataDirectory,
          abortSignal: control.signal,
          generationRunId: crypto.randomUUID() as any,
        });
        while (true) {
          const next = await stream.next();
          if (next.done) break;
          if (next.value.type === 'text-delta') text += next.value.text;
        }
      } finally {
        clearTimeout(timer);
      }
      evidence.answer = text;
      evidence.fixture = { id: project.id, name: marker };
      evidence.readback = await db.getRepository(ProjectEntity).findOneByOrFail({ id: project.id });
      expect(evidence.calls.some((call: any) => call.tool === 'list_projects' && JSON.stringify(call.result).includes(marker))).toBe(true);
      expect(text).toContain(marker);
      expect(text).toContain(project.id);
      evidence.ok = true;
    } catch (error) {
      evidence.error = String(error);
      throw error;
    } finally {
      if (connection) await adapter?.closeConnection(connection).catch(() => {});
      await app?.close();
      if (previousDataDirectory === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousDataDirectory;
      await rm(dataDirectory, { recursive: true, force: true });
      await mkdir('temp', { recursive: true });
      await writeFile(process.env.LILKA_QA_RESULT_FILE ?? 'temp/real-acp-native-tools-result.json', JSON.stringify(evidence, null, 2));
    }
  },
  240_000,
);
