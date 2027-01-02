import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationMessageSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskResponseSchema } from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { toTaskResponse } from '@/server/lilka/tasks/inbound/mappers/task-response.mapper';
import { createLilkaSqliteDataSource } from '../../../../../shared/lilka-sqlite-test-db';

const tempRoots: string[] = [];

afterEach(async () => {
  for (const dir of tempRoots.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('PortableDatabaseHistoryImporter — parallel tracks, nested sub-lines, and subagent conversations (isolated)', () => {
  it('hydrates stepExecutions with parallel parentStepId + sub-line invocationPath, preserves stepId in DTO, and imports subagent metadata', async () => {
    const portableRoot = await mkdtemp(join(tmpdir(), 'lilka-portable-phase11-'));
    tempRoots.push(portableRoot);

    const projectId = '10000000-0000-4000-8000-000000000001';
    const mainLineId = '33333333-3333-4333-8333-333333333302';
    const subLineId = '33333333-3333-4333-8333-333333333301';
    const agentArchId = '22222222-2222-4222-8222-222222222201';
    const agentFeId = '22222222-2222-4222-8222-222222222202';
    const agentBeId = '22222222-2222-4222-8222-222222222203';
    const agentSecId = '22222222-2222-4222-8222-222222222204';
    const agentQaId = '22222222-2222-4222-8222-222222222205';

    await mkdir(join(portableRoot, 'agents', 'architect', 'conversations'), { recursive: true });
    await mkdir(join(portableRoot, 'agents', 'security-auditor', 'conversations'), { recursive: true });
    await mkdir(join(portableRoot, 'lines', 'feature-delivery-line', 'tasks'), { recursive: true });
    await mkdir(join(portableRoot, 'lines', 'security-qa-sub-line'), { recursive: true });

    await writeFile(join(portableRoot, 'agents', 'architect', 'agent.md'), `---\nid: ${agentArchId}\nname: Architect\n---\nPlans systems.\n`);
    await writeFile(join(portableRoot, 'agents', 'security-auditor', 'agent.md'), `---\nid: ${agentSecId}\nname: Security Auditor\n---\nAudits secrets.\n`);

    await writeFile(
      join(portableRoot, 'agents', 'architect', 'conversations', 'main-thread.md'),
      `---
id: 11111111-1111-4111-8111-111111111101
title: "Main Thread"
created_at: 2026-12-12T20:00:00.000Z
updated_at: 2026-12-12T20:05:00.000Z
---

# Main Thread

## User

Audit secrets and check i18n.
`,
    );

    await writeFile(
      join(portableRoot, 'agents', 'security-auditor', 'conversations', 'subagent-secrets.md'),
      `---
id: 11111111-1111-4111-8111-111111111202
title: "Subagent: Auditoria de segredos"
parent_conversation: 11111111-1111-4111-8111-111111111101
subagent: true
parent_history_access: false
created_at: 2026-12-12T20:02:00.000Z
updated_at: 2026-12-12T20:04:00.000Z
---

# Subagent: Auditoria de segredos

## User

Check vault isolation.

## Assistant

Vault is isolated.
`,
    );

    await writeFile(
      join(portableRoot, 'lines', 'security-qa-sub-line', 'line.md'),
      `---
id: ${subLineId}
name: Security & QA Sub-Line
entry: step:44444444-4444-4444-8444-444444444401
stations:
  - id: step:44444444-4444-4444-8444-444444444401
    name: Security Audit
    agent: agent:${agentSecId}
    next:
      - step:44444444-4444-4444-8444-444444444402
  - id: step:44444444-4444-4444-8444-444444444402
    name: QA Sign-off
    agent: agent:${agentQaId}
    next:
      - step:44444444-4444-4444-8444-444444444403
  - id: step:44444444-4444-4444-8444-444444444403
    name: Completed
    kind: final
---
Sub-line.
`,
    );

    await writeFile(
      join(portableRoot, 'lines', 'feature-delivery-line', 'line.md'),
      `---
id: ${mainLineId}
name: Feature Delivery Line
entry: step:44444444-4444-4444-8444-444444444411
stations:
  - id: step:44444444-4444-4444-8444-444444444411
    name: Architecture Plan
    agent: agent:${agentArchId}
    next:
      - step:44444444-4444-4444-8444-444444444412
  - id: step:44444444-4444-4444-8444-444444444412
    name: Parallel Implementation
    next:
      - step:44444444-4444-4444-8444-444444444415
  - id: step:44444444-4444-4444-8444-444444444413
    name: Frontend Track
    agent: agent:${agentFeId}
    parent: step:44444444-4444-4444-8444-444444444412
  - id: step:44444444-4444-4444-8444-444444444414
    name: Backend Track
    agent: agent:${agentBeId}
    parent: step:44444444-4444-4444-8444-444444444412
  - id: step:44444444-4444-4444-8444-444444444415
    name: Security & QA Sub-Line Gate
    kind: quality_gate
    sub_line: agency:${subLineId}
    next:
      - step:44444444-4444-4444-8444-444444444416
  - id: step:44444444-4444-4444-8444-444444444416
    name: Release Summary
    agent: agent:${agentArchId}
    next:
      - step:44444444-4444-4444-8444-444444444417
  - id: step:44444444-4444-4444-8444-444444444417
    name: Completed
    kind: final
---
Main line.
`,
    );

    await writeFile(
      join(portableRoot, 'lines', 'feature-delivery-line', 'tasks', 'delivery-run.md'),
      `---
id: 55555555-5555-4555-8555-555555555501
status: completed
started_at: 2026-12-12T16:00:00.000Z
finished_at: 2026-12-12T16:03:00.000Z
---

# Deliver feature

Deliver feature with parallel tracks and sub-line gate.

## Assistant (\`Architect\`) — Architecture Plan

Plan defined.

**Tool Call: send_task**
Status: Completed

Input:
\`\`\`json
{
  "targetStepId": "44444444-4444-4444-8444-444444444412",
  "instruction": "Start parallel tracks"
}
\`\`\`

Output:
\`\`\`json
{
  "success": true
}
\`\`\`

## Assistant (\`Frontend Engineer\`) — Parallel Implementation / Frontend Track

Frontend track complete.

## Assistant (\`Backend Engineer\`) — Parallel Implementation / Backend Track

Backend track complete.

**Tool Call: send_task**
Status: Completed

Input:
\`\`\`json
{
  "targetStepId": "44444444-4444-4444-8444-444444444415",
  "instruction": "Enter Security & QA Sub-Line"
}
\`\`\`

Output:
\`\`\`json
{
  "success": true
}
\`\`\`

## Assistant (\`Security Auditor\`) — Security & QA Sub-Line Gate / Security Audit

Security verified.

**Tool Call: send_task**
Status: Completed

Input:
\`\`\`json
{
  "targetStepId": "44444444-4444-4444-8444-444444444402",
  "instruction": "Proceed to QA"
}
\`\`\`

Output:
\`\`\`json
{
  "success": true
}
\`\`\`

## Assistant (\`QA Reviewer\`) — Security & QA Sub-Line Gate / QA Sign-off

QA approved.

**Tool Call: send_task**
Status: Completed

Input:
\`\`\`json
{
  "targetStepId": "44444444-4444-4444-8444-444444444416",
  "instruction": "Summarize release"
}
\`\`\`

Output:
\`\`\`json
{
  "success": true
}
\`\`\`

## Assistant (\`Architect\`) — Release Summary

All done.

## Output

All stations passed.
`,
    );

    const db = await createLilkaSqliteDataSource().initialize();
    try {
      await db.getRepository(ProjectEntity).save(
        db.getRepository(ProjectEntity).create({
          id: projectId as never,
          name: 'Isolated Project',
          localFolderPath: portableRoot,
        }),
      );
      for (const [id, name] of [
        [agentArchId, 'Architect'],
        [agentFeId, 'Frontend Engineer'],
        [agentBeId, 'Backend Engineer'],
        [agentSecId, 'Security Auditor'],
        [agentQaId, 'QA Reviewer'],
      ]) {
        await db.getRepository(AgentEntity).save(
          db.getRepository(AgentEntity).create({
            id: id as never,
            name,
            description: `${name} fixture`,
          }),
        );
      }
      await db.getRepository(AgencyEntity).save([
        db.getRepository(AgencyEntity).create({
          id: subLineId as never,
          name: 'Security & QA Sub-Line',
          description: 'Sub',
          entryStepId: '44444444-4444-4444-8444-444444444401' as never,
        }),
        db.getRepository(AgencyEntity).create({
          id: mainLineId as never,
          name: 'Feature Delivery Line',
          description: 'Main',
          entryStepId: '44444444-4444-4444-8444-444444444411' as never,
        }),
      ]);

      const stepRows: Array<[string, string, string, string | null, string | null, string | null, string | null]> = [
        ['44444444-4444-4444-8444-444444444411', mainLineId, 'Architecture Plan', agentArchId, null, 'standard', null],
        ['44444444-4444-4444-8444-444444444412', mainLineId, 'Parallel Implementation', null, null, 'standard', null],
        ['44444444-4444-4444-8444-444444444413', mainLineId, 'Frontend Track', agentFeId, '44444444-4444-4444-8444-444444444412', 'standard', null],
        ['44444444-4444-4444-8444-444444444414', mainLineId, 'Backend Track', agentBeId, '44444444-4444-4444-8444-444444444412', 'standard', null],
        ['44444444-4444-4444-8444-444444444415', mainLineId, 'Security & QA Sub-Line Gate', null, null, 'quality_gate', subLineId],
        ['44444444-4444-4444-8444-444444444416', mainLineId, 'Release Summary', agentArchId, null, 'standard', null],
        ['44444444-4444-4444-8444-444444444417', mainLineId, 'Completed', null, null, 'final', null],
        ['44444444-4444-4444-8444-444444444401', subLineId, 'Security Audit', agentSecId, null, 'standard', null],
        ['44444444-4444-4444-8444-444444444402', subLineId, 'QA Sign-off', agentQaId, null, 'quality_gate', null],
        ['44444444-4444-4444-8444-444444444403', subLineId, 'Completed', null, null, 'final', null],
      ];
      for (const [id, agencyId, name, agentId, parentId, stepKind, subAgencyId] of stepRows) {
        await db.getRepository(StepEntity).save(
          db.getRepository(StepEntity).create({
            id: id as never,
            agencyId: agencyId as never,
            name,
            agentId: (agentId ?? undefined) as never,
            parentId: (parentId ?? undefined) as never,
            stepKind: (stepKind ?? 'standard') as never,
            subAgencyId: (subAgencyId ?? undefined) as never,
          }),
        );
      }

      const filesystem = new PortableFilesystem();
      const importer = new PortableDatabaseHistoryImporter(db, filesystem, new PortableConfigurationImportService(filesystem));
      const summary = await importer.importProject(portableRoot, projectId);
      expect(summary.conversations).toBe(2);
      expect(summary.tasks).toBe(1);

      // Verify subagent conversation flags
      const [subagentRow] = (await db.query(
        'SELECT parentConversationId, parentHistoryAccess, isSubagent, userControlled FROM conversation_entity WHERE id = ?',
        ['11111111-1111-4111-8111-111111111202'],
      )) as Array<Record<string, unknown>>;
      expect(subagentRow?.parentConversationId).toBe('11111111-1111-4111-8111-111111111101');
      expect(Boolean(subagentRow?.isSubagent)).toBe(true);
      expect(Boolean(subagentRow?.parentHistoryAccess)).toBe(false);
      expect(Boolean(subagentRow?.userControlled)).toBe(false);

      // Verify task stepExecutions hydrated with parallel children + sub-line invocationPath
      // AND pass strict tRPC TaskResponseSchema output validation (UUID visitIds).
      const hydratedTask = await db.getRepository(TaskEntity).findOneByOrFail({ id: '55555555-5555-4555-8555-555555555501' });
      const parsedTaskResponse = TaskResponseSchema.parse(toTaskResponse(hydratedTask));
      const stepExecutions = parsedTaskResponse.stepExecutions ?? [];
      expect(stepExecutions.filter((rec) => rec.parentStepId === '44444444-4444-4444-8444-444444444412').map((rec) => rec.stepId)).toEqual([
        '44444444-4444-4444-8444-444444444413',
        '44444444-4444-4444-8444-444444444414',
      ]);
      const nestedSubLine = stepExecutions.filter((rec) => rec.invocationPath?.length);
      expect(nestedSubLine.map((rec) => rec.stepId)).toEqual(['44444444-4444-4444-8444-444444444401', '44444444-4444-4444-8444-444444444402']);
      expect(nestedSubLine[0]?.invocationPath?.[0]?.agencyName).toBe('Security & QA Sub-Line');

      // Verify message_entity stepId is populated and preserved by ConversationMessageSchema
      const msgs = (await db.query('SELECT id, role, content, stepId, createdAt FROM message_entity WHERE taskId = ? ORDER BY createdAt ASC', [
        '55555555-5555-4555-8555-555555555501',
      ])) as Array<{ id: string; role: string; content: string; stepId: string | null; createdAt: string }>;
      expect(msgs.map((m) => m.stepId)).toEqual([
        '44444444-4444-4444-8444-444444444411',
        '44444444-4444-4444-8444-444444444413',
        '44444444-4444-4444-8444-444444444414',
        '44444444-4444-4444-8444-444444444401',
        '44444444-4444-4444-8444-444444444402',
        '44444444-4444-4444-8444-444444444416',
      ]);

      const parsedDto = ConversationMessageSchema.parse({
        id: msgs[0]!.id,
        role: msgs[0]!.role,
        content: JSON.parse(msgs[0]!.content),
        stepId: msgs[0]!.stepId,
        createdAt: new Date(msgs[0]!.createdAt),
      });
      expect(parsedDto.stepId).toBe('44444444-4444-4444-8444-444444444411');

      // Re-importing while the task is actively running (e.g. "Run again" or recovery)
      // must NOT overwrite its live status, lease, or messages.
      await db.query("UPDATE task_entity SET status = 'running', executionRunnerId = 'runner-live-1' WHERE id = ?", ['55555555-5555-4555-8555-555555555501']);
      const rerunSummary = await importer.importProject(portableRoot, projectId);
      expect(rerunSummary.tasks).toBe(0);
      const stillLive = await db.getRepository(TaskEntity).findOneByOrFail({ id: '55555555-5555-4555-8555-555555555501' });
      expect(stillLive.status).toBe('running');
      expect(stillLive.executionRunnerId).toBe('runner-live-1');
    } finally {
      await db.destroy();
    }
  });
});
