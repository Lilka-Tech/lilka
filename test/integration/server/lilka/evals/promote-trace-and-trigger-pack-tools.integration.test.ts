import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { DotAgentsEvalSuiteStoreService } from '@/server/lilka/evals/domain/services/dotagents-eval-suite-store.service';
import { PortableEvalSuiteCodec } from '@/server/lilka/evals/domain/services/portable-eval-suite.codec';
import { PromoteTraceToEvalCaseService } from '@/server/lilka/evals/domain/services/promote-trace-to-eval-case.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TRIGGER_PACK_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-trigger-pack-tools.data';
import { DotAgentsTriggerPackLoaderService } from '@/server/lilka/triggers/application/services/dotagents-trigger-pack-loader.service';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

const dirs: string[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('Phase 5: promote_trace_to_eval_case & TRIGGER_PACK_TOOL_SPECS', () => {
  it('promotes a real ExecutionTraceService trace into a valid parseable .agents/evals/suites/<slug>/cases/<case>.md file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-phase5-'));
    const projectDir = join(root, 'proj');
    const projectAgentsRoot = join(projectDir, '.agents');
    await mkdir(projectAgentsRoot, { recursive: true });
    dirs.push(root);

    const db = new DataSource({
      type: 'sqlite',
      database: join(root, 'p5.db'),
      synchronize: true,
      entities: [ProjectEntity],
    });
    await db.initialize();
    const project = await db.getRepository(ProjectEntity).save({ name: 'P5', localFolderPath: projectDir } as never);
    try {
      const suiteStore = new DotAgentsEvalSuiteStoreService(db);
      const traceServiceStub = {
        listEvents: async () => ({
          execution: { id: 'trace-abc12345', conversationId: 'conv-1', taskId: null },
          events: [
            { type: 'message.user', payload: JSON.stringify({ text: 'Check DI imports in EvalsModule' }) },
            { type: 'tool.called', payload: JSON.stringify({ toolName: 'file_read' }) },
            { type: 'message.assistant', payload: JSON.stringify({ text: 'Verified value imports in EvalsModule.' }) },
          ],
        }),
      };
      const modulesStub = {
        get: (token: unknown) => (token === ExecutionTraceService ? traceServiceStub : undefined),
      } as never;

      const promoter = new PromoteTraceToEvalCaseService(suiteStore, modulesStub, db);
      const promoted = await promoter.promote({
        projectId: project.id,
        suiteSlug: 'di-regressions',
        traceId: 'trace-abc12345',
        caseId: 'evals-module-di',
        title: 'Keep value imports for DI',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:lilkagent',
        projectAgentsRoot,
      });

      expect(promoted.evalCase.id).toBe('evals-module-di');
      expect(promoted.evalCase.prompt).toBe('Check DI imports in EvalsModule');
      expect(promoted.evalCase.graders).toEqual([{ type: 'tool_called', toolName: 'file_read' }]);

      const casePath = join(projectAgentsRoot, 'evals', 'suites', 'di-regressions', 'cases', 'evals-module-di.md');
      const rawMarkdown = await readFile(casePath, 'utf8');
      const reparsed = PortableEvalSuiteCodec.parseCase(rawMarkdown, 'evals-module-di');
      expect(reparsed.id).toBe('evals-module-di');
      expect(reparsed.prompt).toBe('Check DI imports in EvalsModule');
    } finally {
      await db.destroy();
    }
  });

  it('registers all 6 trigger pack tool specs and executes official pack installation end-to-end', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-phase5-tp-'));
    const projectAgentsRoot = join(root, 'proj', '.agents');
    const userAgentsRoot = join(root, 'user', '.agents');
    await mkdir(projectAgentsRoot, { recursive: true });
    await mkdir(userAgentsRoot, { recursive: true });
    dirs.push(root);

    expect(TRIGGER_PACK_TOOL_SPECS.map((s) => s.slug).sort()).toEqual([
      'create_trigger_pack',
      'delete_trigger_pack',
      'install_official_trigger_pack',
      'list_trigger_packs',
      'save_pack_trigger',
      'toggle_pack_trigger',
    ]);

    const loader = new DotAgentsTriggerPackLoaderService();
    const installed = await loader.installOfficialTriggerPack({
      packSlug: 'lilka-evals',
      scope: 'project',
      projectAgentsRoot,
      userAgentsRoot,
    });
    expect(installed.slug).toBe('lilka-evals');
    expect(installed.triggers).toHaveLength(4);
  });
});
