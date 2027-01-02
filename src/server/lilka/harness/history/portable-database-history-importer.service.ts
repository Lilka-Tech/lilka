import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StepExecutionRecord } from '@/server/lilka/tasks/domain/types/task.types';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '../portable-resources/portable-configuration-import.service';
import { parsePortableConversationMarkdown, parsePortableTaskMarkdown } from './portable-zed-history.codec';

interface ImportedStepRow {
  id: string;
  agencyId: string;
  name: string;
  agentId: string | null;
  allowedNextStepIds: string | null;
  parentId: string | null;
  stepKind: string | null;
  subAgencyId: string | null;
}

function normalizeStepLabel(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

/**
 * File-first history importer: reads pure Zed Markdown conversations and tasks
 * from `.agents/agents/{slug}/conversations/*.md`, `.agents/agencies/{slug}/conversations/*.md`,
 * `.agents/conversations/*.md`, and `.agents/agencies/{slug}/tasks/*.md` and
 * hydrates the local SQLite index. `.agents/` is the source of truth.
 */
@Injectable()
export class PortableDatabaseHistoryImporter {
  constructor(
    private readonly dataSource: DataSource,
    private readonly filesystem: PortableFilesystem,
    private readonly configurationImport: PortableConfigurationImportService,
  ) {}

  async importProject(portableRoot: string, projectId: string): Promise<{ conversations: number; tasks: number; records: number }> {
    const mappings = (await this.dataSource
      .query('SELECT entityType, localId, harnessRef FROM project_sync_mapping_entity WHERE projectId = ?', [projectId])
      .catch(() => [])) as Array<{ entityType: string; localId: string; harnessRef: string }>;
    const localReference = (type: string, ref: string | null): string | null => {
      if (!ref) return null;
      return (
        mappings.find((mapping) => mapping.entityType === type && (mapping.harnessRef === ref || mapping.harnessRef === `${type}:${ref}`))?.localId ??
        ref.replace(new RegExp(`^${type}:`), '')
      );
    };

    const agentIdBySlug = new Map<string, string>();
    const agencyIdBySlug = new Map<string, string>();
    const resources = await this.configurationImport.inspect(portableRoot).catch(() => []);
    for (const item of resources) {
      if (item.kind === 'agent') agentIdBySlug.set(item.slug, item.id);
      else if (item.kind === 'agency') agencyIdBySlug.set(item.slug, item.id);
    }

    let conversations = 0;
    let tasks = 0;
    let records = 0;

    const hasSettledColumn = await this.hasColumn('conversation_entity', 'settled');
    const conversationEntries = await this.discoverConversations(portableRoot, agentIdBySlug, agencyIdBySlug);
    for (const entry of conversationEntries) {
      const source = await this.filesystem.readText(portableRoot, entry.path);
      const parsed = parsePortableConversationMarkdown(source, { fallbackIdSeed: entry.path });
      const conversationId = parsed.metadata.id;
      const targetId = localReference(entry.kind, entry.targetRef);

      await runSerializedTransaction(this.dataSource, async (manager) => {
        await this.assertOwnedEntity(manager, 'conversation_entity', conversationId, 'projectId', projectId);
        if (hasSettledColumn) {
          await manager.query(
            `INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, parentHistoryAccess, isSubagent, userControlled, archived, settled, projectId, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               kind = excluded.kind,
               surface = excluded.surface,
               targetId = excluded.targetId,
               parentConversationId = excluded.parentConversationId,
               parentHistoryAccess = excluded.parentHistoryAccess,
               isSubagent = excluded.isSubagent,
               userControlled = excluded.userControlled,
               archived = excluded.archived,
               settled = excluded.settled,
               updatedAt = excluded.updatedAt
             WHERE conversation_entity.projectId = excluded.projectId`,
            [
              conversationId,
              parsed.metadata.title,
              entry.kind,
              parsed.metadata.surface,
              targetId,
              parsed.metadata.parentConversationId ?? null,
              parsed.metadata.parentHistoryAccess === false ? 0 : 1,
              parsed.metadata.isSubagent ? 1 : 0,
              parsed.metadata.userControlled ? 1 : 0,
              parsed.metadata.archived ? 1 : 0,
              parsed.metadata.settled ? 1 : 0,
              projectId,
              this.databaseDate(parsed.metadata.createdAt),
              this.databaseDate(parsed.metadata.updatedAt),
            ],
          );
        } else {
          await manager.query(
            `INSERT INTO conversation_entity (id, title, kind, surface, targetId, parentConversationId, parentHistoryAccess, isSubagent, userControlled, archived, projectId, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               kind = excluded.kind,
               surface = excluded.surface,
               targetId = excluded.targetId,
               parentConversationId = excluded.parentConversationId,
               parentHistoryAccess = excluded.parentHistoryAccess,
               isSubagent = excluded.isSubagent,
               userControlled = excluded.userControlled,
               archived = excluded.archived,
               updatedAt = excluded.updatedAt
             WHERE conversation_entity.projectId = excluded.projectId`,
            [
              conversationId,
              parsed.metadata.title,
              entry.kind,
              parsed.metadata.surface,
              targetId,
              parsed.metadata.parentConversationId ?? null,
              parsed.metadata.parentHistoryAccess === false ? 0 : 1,
              parsed.metadata.isSubagent ? 1 : 0,
              parsed.metadata.userControlled ? 1 : 0,
              parsed.metadata.archived ? 1 : 0,
              projectId,
              this.databaseDate(parsed.metadata.createdAt),
              this.databaseDate(parsed.metadata.updatedAt),
            ],
          );
        }

        const existingMessages = (await manager.query('SELECT id FROM message_entity WHERE conversationId = ? ORDER BY createdAt, id', [
          conversationId,
        ])) as Array<{ id: string }>;
        const baseMs = Date.parse(parsed.metadata.createdAt) || Date.now();
        const retainedIds = new Set<string>();

        for (let index = 0; index < parsed.messages.length; index++) {
          const msg = parsed.messages[index];
          const messageId = existingMessages[index]?.id ?? this.stableUuid(`${conversationId}:zed-msg:${index + 1}`);
          retainedIds.add(messageId);
          const contentJson = JSON.stringify(msg.role === 'user' ? [{ type: 'text', text: msg.content }] : [{ type: 'text', text: msg.content }]);
          const streamPartsJson = msg.streamParts && msg.streamParts.length > 0 ? JSON.stringify(msg.streamParts) : null;
          const createdAt = this.databaseDate(new Date(baseMs + index * 1000).toISOString());

          await manager.query(
            `INSERT INTO message_entity (id, actorUserId, authorName, role, content, streamParts, input, output, conversationId, revisionOfMessageId, lifecycleStatus, createdAt)
             VALUES (?, NULL, ?, ?, ?, ?, NULL, NULL, ?, NULL, 'completed', ?)
             ON CONFLICT(id) DO UPDATE SET
               authorName = excluded.authorName,
               role = excluded.role,
               content = excluded.content,
               streamParts = excluded.streamParts`,
            [messageId, msg.author ?? null, msg.role, contentJson, streamPartsJson, conversationId, createdAt],
          );
          records += 1;
        }

        for (const existing of existingMessages) {
          if (!retainedIds.has(existing.id)) {
            await manager.query('DELETE FROM message_entity WHERE id = ? AND conversationId = ?', [existing.id, conversationId]);
          }
        }
      });
      conversations += 1;
    }

    const taskEntries = await this.discoverTasks(portableRoot, agencyIdBySlug);
    for (const entry of taskEntries) {
      const source = await this.filesystem.readText(portableRoot, entry.path);
      const parsed = parsePortableTaskMarkdown(source, { fallbackIdSeed: entry.path });
      const taskId = parsed.metadata.id;
      const localAgencyId = localReference('agency', entry.agencyRef);

      let skippedLiveTask = false;
      await runSerializedTransaction(this.dataSource, async (manager) => {
        await this.assertOwnedEntity(manager, 'task_entity', taskId, 'projectId', projectId);
        const [existingTask] = (await manager.query('SELECT status FROM task_entity WHERE id = ? LIMIT 1', [taskId])) as Array<{
          status?: string | null;
        }>;
        if (existingTask && (existingTask.status === 'pending' || existingTask.status === 'running' || existingTask.status === 'waiting_human')) {
          skippedLiveTask = true;
          return;
        }
        await manager.query(
          `INSERT INTO task_entity (id, type, status, input, output, agencyId, projectId, spawnedByTaskId, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             status = excluded.status,
             input = excluded.input,
             output = excluded.output,
             agencyId = excluded.agencyId,
             updatedAt = excluded.updatedAt
           WHERE task_entity.projectId = excluded.projectId
             AND task_entity.status NOT IN ('pending', 'running', 'waiting_human')`,
          [
            taskId,
            'agency',
            parsed.metadata.status,
            parsed.request,
            parsed.output ?? '',
            localAgencyId,
            projectId,
            parsed.metadata.parentTaskId ?? null,
            this.databaseDate(parsed.metadata.startedAt),
            this.databaseDate(parsed.metadata.finishedAt),
          ],
        );

        const existingTaskMessages = (await manager.query('SELECT id FROM message_entity WHERE taskId = ? ORDER BY createdAt, id', [taskId])) as Array<{
          id: string;
        }>;
        const agencySteps = localAgencyId
          ? ((await manager.query(
              'SELECT id, agencyId, name, agentId, allowedNextStepIds, parentId, stepKind, subAgencyId FROM step_entity WHERE agencyId = ?',
              [localAgencyId],
            )) as ImportedStepRow[])
          : [];
        const subAgencyIds = [...new Set(agencySteps.map((step) => step.subAgencyId).filter((id): id is string => Boolean(id)))];
        const subAgencyNameById = new Map<string, string>();
        const subLineStepsByAgencyId = new Map<string, ImportedStepRow[]>();
        for (const subId of subAgencyIds) {
          const [subRow] = (await manager.query('SELECT id, name FROM agency_entity WHERE id = ? LIMIT 1', [subId])) as Array<{ id: string; name: string }>;
          if (subRow?.name) subAgencyNameById.set(subId, subRow.name);
          const subSteps = (await manager.query(
            'SELECT id, agencyId, name, agentId, allowedNextStepIds, parentId, stepKind, subAgencyId FROM step_entity WHERE agencyId = ?',
            [subId],
          )) as ImportedStepRow[];
          subLineStepsByAgencyId.set(subId, subSteps);
        }
        const allCandidateSteps: ImportedStepRow[] = [...agencySteps, ...[...subLineStepsByAgencyId.values()].flat()];
        const agentIds = [...new Set(allCandidateSteps.map((step) => step.agentId).filter((id): id is string => Boolean(id)))];
        const agentNameById = new Map<string, string>();
        for (const agentId of agentIds) {
          const [agentRow] = (await manager.query('SELECT id, name FROM agent_entity WHERE id = ? LIMIT 1', [agentId])) as Array<{ id: string; name: string }>;
          if (agentRow?.name) agentNameById.set(agentId, agentRow.name);
        }

        const entryRow = localAgencyId
          ? ((await manager.query('SELECT entryStepId FROM agency_entity WHERE id = ? LIMIT 1', [localAgencyId])) as Array<{ entryStepId: string | null }>)[0]
          : undefined;
        let currentStepId: string | null =
          entryRow?.entryStepId ?? agencySteps.find((s) => !s.parentId && s.stepKind !== 'final' && s.stepKind !== 'fail')?.id ?? null;

        const matchStepInList = (list: ImportedStepRow[], label: string): ImportedStepRow | undefined => {
          const norm = normalizeStepLabel(label);
          const resolvedId = localReference('step', label);
          return list.find((s) => s.id === label || s.id === resolvedId || normalizeStepLabel(s.name) === norm);
        };

        const resolveStationForMessage = (stationLabel: string | null | undefined): { step: ImportedStepRow | null; wrapperStep: ImportedStepRow | null } => {
          if (stationLabel?.trim()) {
            const segments = stationLabel
              .split('/')
              .map((part) => part.trim())
              .filter(Boolean);
            if (segments.length >= 2) {
              const parentStep = matchStepInList(agencySteps, segments[0]!);
              const childLabel = segments.slice(1).join(' / ');
              if (parentStep) {
                const parallelChild = matchStepInList(
                  agencySteps.filter((s) => s.parentId === parentStep.id),
                  childLabel,
                );
                if (parallelChild) return { step: parallelChild, wrapperStep: null };
                if (parentStep.subAgencyId) {
                  const subSteps = subLineStepsByAgencyId.get(parentStep.subAgencyId) ?? [];
                  const subMatch = matchStepInList(subSteps, childLabel);
                  if (subMatch) return { step: subMatch, wrapperStep: parentStep };
                }
              }
            }
            const direct = matchStepInList(agencySteps, stationLabel);
            if (direct) return { step: direct, wrapperStep: null };
            for (const wrapper of agencySteps) {
              if (!wrapper.subAgencyId) continue;
              const subMatch = matchStepInList(subLineStepsByAgencyId.get(wrapper.subAgencyId) ?? [], stationLabel);
              if (subMatch) return { step: subMatch, wrapperStep: wrapper };
            }
          }
          if (!currentStepId) return { step: null, wrapperStep: null };
          const currentDirect = agencySteps.find((s) => s.id === currentStepId);
          if (currentDirect) return { step: currentDirect, wrapperStep: null };
          for (const wrapper of agencySteps) {
            if (!wrapper.subAgencyId) continue;
            const subMatch = (subLineStepsByAgencyId.get(wrapper.subAgencyId) ?? []).find((s) => s.id === currentStepId);
            if (subMatch) return { step: subMatch, wrapperStep: wrapper };
          }
          return { step: null, wrapperStep: null };
        };

        const baseTaskMs = Date.parse(parsed.metadata.startedAt) || Date.now();
        const finishedTaskMs = Date.parse(parsed.metadata.finishedAt) || baseTaskMs + Math.max(1, parsed.messages.length) * 15_000;
        const msgSpanMs = Math.max(4_000, Math.floor(Math.max(12_000, finishedTaskMs - baseTaskMs) / Math.max(1, parsed.messages.length)));
        const retainedTaskMsgIds = new Set<string>();
        const stepExecutions: StepExecutionRecord[] = [];
        const attemptByStepId = new Map<string, number>();
        const completedStepIds = new Set<string>();
        const activeParentByStepId = new Map<string, StepExecutionRecord>();
        const activeWrapperByStepId = new Map<string, StepExecutionRecord>();
        let lastTopStepKey: string | null = null;
        let lastRecord: StepExecutionRecord | null = null;

        for (let index = 0; index < parsed.messages.length; index++) {
          const msg = parsed.messages[index];
          if (!msg) continue;
          const messageId = existingTaskMessages[index]?.id ?? this.stableUuid(`${taskId}:zed-task-msg:${index + 1}`);
          retainedTaskMsgIds.add(messageId);
          const contentJson = JSON.stringify([{ type: 'text', text: msg.content }]);
          const streamPartsJson = msg.streamParts && msg.streamParts.length > 0 ? JSON.stringify(msg.streamParts) : null;
          const msgStartMs = baseTaskMs + index * msgSpanMs;
          const msgEndMs = Math.min(finishedTaskMs, msgStartMs + Math.max(3_000, Math.floor(msgSpanMs * 0.85)));
          const createdAt = this.databaseDate(new Date(msgStartMs).toISOString());

          const resolved = msg.role === 'assistant' ? resolveStationForMessage(msg.station) : { step: null, wrapperStep: null };
          const assignedStepId = resolved.step?.id ?? (msg.role === 'assistant' ? currentStepId : null);

          await manager.query(
            `INSERT INTO message_entity (id, actorUserId, authorName, role, content, streamParts, input, output, conversationId, taskId, stepId, revisionOfMessageId, lifecycleStatus, createdAt)
             VALUES (?, NULL, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, NULL, 'completed', ?)
             ON CONFLICT(id) DO UPDATE SET
               authorName = excluded.authorName,
               role = excluded.role,
               content = excluded.content,
               streamParts = excluded.streamParts,
               stepId = excluded.stepId`,
            [messageId, msg.author ?? null, msg.role, contentJson, streamPartsJson, taskId, assignedStepId, createdAt],
          );
          records += 1;

          if (msg.role === 'assistant' && resolved.step) {
            const step = resolved.step;
            const wrapperStep = resolved.wrapperStep;
            const stepStatus: StepExecutionRecord['status'] =
              parsed.metadata.status === 'failed' && index === parsed.messages.length - 1 ? 'failed' : 'completed';
            const startedIso = new Date(msgStartMs).toISOString();
            const completedIso = new Date(msgEndMs).toISOString();
            const agentName = msg.author?.trim() || (step.agentId ? agentNameById.get(step.agentId) : undefined) || undefined;

            // Ensure parallel container parent record exists when a parallel branch executes.
            if (step.parentId) {
              const parentDef = agencySteps.find((s) => s.id === step.parentId);
              if (parentDef) {
                const parentScopeKey = `parallel:${parentDef.id}`;
                let parentRec = lastTopStepKey === parentScopeKey ? activeParentByStepId.get(parentDef.id) : undefined;
                if (!parentRec) {
                  const parentAttempt = (attemptByStepId.get(parentDef.id) ?? 0) + 1;
                  attemptByStepId.set(parentDef.id, parentAttempt);
                  parentRec = {
                    stepId: parentDef.id,
                    visitId: this.stableUuid(`${taskId}:visit:${parentDef.id}:${parentAttempt}`),
                    agencyId: localAgencyId ?? undefined,
                    stepName: parentDef.name,
                    input: '',
                    output: '',
                    status: 'completed',
                    attempt: parentAttempt,
                    startedAt: startedIso,
                    completedAt: completedIso,
                  };
                  stepExecutions.push(parentRec);
                  activeParentByStepId.set(parentDef.id, parentRec);
                  completedStepIds.add(parentDef.id);
                  lastTopStepKey = parentScopeKey;
                } else {
                  parentRec.completedAt = completedIso;
                }

                const existingChild = stepExecutions.find(
                  (rec) => rec.stepId === step.id && rec.parentStepId === parentDef.id && (rec.attempt ?? 1) === (parentRec?.attempt ?? 1),
                );
                if (existingChild) {
                  existingChild.completedAt = completedIso;
                  if (msg.content.trim()) existingChild.output = msg.content.trim();
                  existingChild.status = stepStatus;
                  lastRecord = existingChild;
                } else {
                  const childAttempt = parentRec.attempt ?? 1;
                  const childRec: StepExecutionRecord = {
                    stepId: step.id,
                    visitId: this.stableUuid(`${taskId}:visit:${step.id}:${childAttempt}`),
                    agencyId: localAgencyId ?? undefined,
                    parentStepId: parentDef.id,
                    stepName: step.name,
                    agentName,
                    input: '',
                    output: msg.content.trim(),
                    status: stepStatus,
                    attempt: childAttempt,
                    startedAt: startedIso,
                    completedAt: completedIso,
                  };
                  stepExecutions.push(childRec);
                  completedStepIds.add(step.id);
                  lastRecord = childRec;
                }
              }
            } else if (wrapperStep && wrapperStep.subAgencyId) {
              // Ensure Sub-Line wrapper record exists and attach invocationPath to inner station record.
              const wrapperScopeKey = `subline:${wrapperStep.id}`;
              let wrapperRec = lastTopStepKey === wrapperScopeKey ? activeWrapperByStepId.get(wrapperStep.id) : undefined;
              if (!wrapperRec) {
                const wrapperAttempt = (attemptByStepId.get(wrapperStep.id) ?? 0) + 1;
                attemptByStepId.set(wrapperStep.id, wrapperAttempt);
                wrapperRec = {
                  stepId: wrapperStep.id,
                  visitId: this.stableUuid(`${taskId}:wrapper:${wrapperStep.id}:${wrapperAttempt}`),
                  agencyId: localAgencyId ?? undefined,
                  stepName: wrapperStep.name,
                  input: '',
                  output: '',
                  status: 'completed',
                  attempt: wrapperAttempt,
                  startedAt: startedIso,
                  completedAt: completedIso,
                };
                stepExecutions.push(wrapperRec);
                activeWrapperByStepId.set(wrapperStep.id, wrapperRec);
                completedStepIds.add(wrapperStep.id);
                lastTopStepKey = wrapperScopeKey;
              } else {
                wrapperRec.completedAt = completedIso;
              }

              const subLineName = subAgencyNameById.get(wrapperStep.subAgencyId) ?? wrapperStep.name;
              const invocationScope = {
                agencyId: wrapperStep.subAgencyId,
                agencyName: subLineName,
                wrapperStepId: wrapperStep.id,
                wrapperStepName: wrapperStep.name,
                wrapperVisitId: wrapperRec.visitId ?? this.stableUuid(`${taskId}:wrapper:${wrapperStep.id}:${wrapperRec.attempt ?? 1}`),
                wrapperAttempt: wrapperRec.attempt ?? 1,
              };
              const canExtendLast = lastRecord?.stepId === step.id && lastRecord.invocationPath?.at(-1)?.wrapperVisitId === invocationScope.wrapperVisitId;
              if (canExtendLast && lastRecord) {
                lastRecord.completedAt = completedIso;
                if (msg.content.trim()) lastRecord.output = msg.content.trim();
                lastRecord.status = stepStatus;
              } else {
                const innerAttempt = (attemptByStepId.get(step.id) ?? 0) + 1;
                attemptByStepId.set(step.id, innerAttempt);
                const innerRec: StepExecutionRecord = {
                  stepId: step.id,
                  visitId: this.stableUuid(`${taskId}:visit:${step.id}:${innerAttempt}:${stepExecutions.length}`),
                  agencyId: wrapperStep.subAgencyId,
                  invocationPath: [invocationScope],
                  stepName: step.name,
                  agentName,
                  input: '',
                  output: msg.content.trim(),
                  status: stepStatus,
                  attempt: innerAttempt,
                  startedAt: startedIso,
                  completedAt: completedIso,
                };
                stepExecutions.push(innerRec);
                completedStepIds.add(step.id);
                lastRecord = innerRec;
              }
              if (msg.content.trim()) wrapperRec.output = msg.content.trim();
            } else {
              // Standard top-level station
              const stepScopeKey = `step:${step.id}`;
              if (lastTopStepKey === stepScopeKey && lastRecord?.stepId === step.id && !lastRecord.parentStepId && !lastRecord.invocationPath?.length) {
                lastRecord.completedAt = completedIso;
                if (msg.content.trim()) lastRecord.output = msg.content.trim();
                lastRecord.status = stepStatus;
              } else {
                const attempt = (attemptByStepId.get(step.id) ?? 0) + 1;
                attemptByStepId.set(step.id, attempt);
                const rec: StepExecutionRecord = {
                  stepId: step.id,
                  visitId: this.stableUuid(`${taskId}:visit:${step.id}:${attempt}:${stepExecutions.length}`),
                  agencyId: localAgencyId ?? undefined,
                  stepName: step.name,
                  agentName,
                  input: '',
                  output: msg.content.trim(),
                  status: stepStatus,
                  attempt,
                  startedAt: startedIso,
                  completedAt: completedIso,
                };
                stepExecutions.push(rec);
                completedStepIds.add(step.id);
                lastTopStepKey = stepScopeKey;
                lastRecord = rec;
              }
            }
          }

          // Advance currentStepId when a send_task tool call routes to the next station.
          if (Array.isArray(msg.streamParts)) {
            for (const part of msg.streamParts) {
              if (part && typeof part === 'object' && part.type === 'tool-call' && part.toolName === 'send_task') {
                const inputObj = part.input as Record<string, unknown> | undefined;
                const rawTarget = typeof inputObj?.targetStepId === 'string' ? inputObj.targetStepId.trim() : '';
                if (rawTarget) {
                  const resolvedTarget = localReference('step', rawTarget);
                  const matchedStep = allCandidateSteps.find((s) => s.id === resolvedTarget || s.id === rawTarget);
                  if (matchedStep && matchedStep.stepKind !== 'final' && matchedStep.stepKind !== 'fail') {
                    currentStepId = matchedStep.id;
                  }
                }
              }
            }
          }
        }

        if (stepExecutions.length > 0) {
          await manager.query('UPDATE task_entity SET stepExecutions = ?, completedStepIds = ? WHERE id = ?', [
            JSON.stringify(stepExecutions),
            JSON.stringify([...completedStepIds]),
            taskId,
          ]);
        }
        for (const existing of existingTaskMessages) {
          if (!retainedTaskMsgIds.has(existing.id)) {
            await manager.query('DELETE FROM message_entity WHERE id = ? AND taskId = ?', [existing.id, taskId]);
          }
        }

        const existingComments = (await manager.query('SELECT id FROM task_comment_entity WHERE taskId = ? ORDER BY createdAt, id', [taskId])) as Array<{
          id: string;
        }>;
        const retainedCommentIds = new Set<string>();
        for (let index = 0; index < parsed.comments.length; index++) {
          const comment = parsed.comments[index];
          const commentId = existingComments[index]?.id ?? this.stableUuid(`${taskId}:zed-comment:${index + 1}`);
          retainedCommentIds.add(commentId);
          await manager.query(
            `INSERT INTO task_comment_entity (id, taskId, stepId, attempt, authorType, authorId, authorName, body, evidence, createdAt)
             VALUES (?, ?, ?, NULL, ?, ?, ?, ?, '[]', ?)
             ON CONFLICT(id) DO UPDATE SET
               stepId = excluded.stepId,
               authorType = excluded.authorType,
               authorName = excluded.authorName,
               body = excluded.body`,
            [
              commentId,
              taskId,
              localReference('step', comment.stepRef ?? null),
              comment.authorType,
              comment.authorType === 'agent' ? localReference('agent', comment.authorRef ?? null) : (comment.authorRef ?? null),
              comment.authorName ?? null,
              comment.body,
              this.databaseDate(comment.createdAt),
            ],
          );
          records += 1;
        }
        for (const existing of existingComments) {
          if (!retainedCommentIds.has(existing.id)) {
            await manager.query('DELETE FROM task_comment_entity WHERE id = ? AND taskId = ?', [existing.id, taskId]);
          }
        }
      });
      if (!skippedLiveTask) tasks += 1;
    }

    return { conversations, tasks, records };
  }

  private async discoverConversations(
    portableRoot: string,
    agentIdBySlug: Map<string, string>,
    agencyIdBySlug: Map<string, string>,
  ): Promise<Array<{ path: string; kind: 'agent' | 'agency'; targetRef: string | null }>> {
    const output: Array<{ path: string; kind: 'agent' | 'agency'; targetRef: string | null }> = [];
    const [agentFiles, lineFiles, fallbackFiles] = await Promise.all([
      this.filesystem.list(portableRoot, 'agents').catch(() => []),
      this.filesystem.list(portableRoot, 'lines').catch(() => []),
      this.filesystem.list(portableRoot, 'conversations').catch(() => []),
    ]);

    for (const path of agentFiles) {
      const match = /^agents\/([^/]+)\/conversations\/[^/]+\.md$/.exec(path);
      if (!match) continue;
      const slug = match[1];
      output.push({ path, kind: 'agent', targetRef: agentIdBySlug.get(slug) ?? slug });
    }
    for (const path of lineFiles) {
      const match = /^lines\/([^/]+)\/conversations\/[^/]+\.md$/.exec(path);
      if (!match) continue;
      const slug = match[1];
      output.push({ path, kind: 'agency', targetRef: agencyIdBySlug.get(slug) ?? slug });
    }
    for (const path of fallbackFiles) {
      if (!/^conversations\/[^/]+\.md$/.test(path)) continue;
      output.push({ path, kind: 'agent', targetRef: null });
    }
    return output.sort((left, right) => left.path.localeCompare(right.path));
  }

  private async discoverTasks(portableRoot: string, agencyIdBySlug: Map<string, string>): Promise<Array<{ path: string; agencyRef: string }>> {
    const lineFiles = await this.filesystem.list(portableRoot, 'lines').catch(() => []);
    const output: Array<{ path: string; agencyRef: string }> = [];
    for (const path of lineFiles) {
      const match = /^lines\/([^/]+)\/tasks\/[^/]+\.md$/.exec(path);
      if (!match) continue;
      const slug = match[1];
      output.push({ path, agencyRef: agencyIdBySlug.get(slug) ?? slug });
    }
    return output.sort((left, right) => left.path.localeCompare(right.path));
  }

  private async assertOwnedEntity(
    queryable: { query: (sql: string, parameters?: unknown[]) => Promise<unknown> },
    table: string,
    id: string,
    ownerColumn: string,
    ownerId: string,
  ): Promise<void> {
    const rows = (await queryable.query(`SELECT ${ownerColumn} AS ownerId FROM ${table} WHERE id = ? LIMIT 1`, [id])) as Array<{ ownerId?: unknown }>;
    if (rows.length && rows[0]?.ownerId !== ownerId) throw new Error(`Portable history id ${id} already belongs to another project aggregate`);
  }

  private async hasColumn(table: string, column: string): Promise<boolean> {
    const columns = (await this.dataSource.query(`PRAGMA table_info(${table})`).catch(() => [])) as Array<{ name?: string }>;
    return columns.some((item) => item.name === column);
  }

  private databaseDate(value: string): string {
    return new Date(value).toISOString().replace('T', ' ').replace('Z', '');
  }

  private stableUuid(source: string): string {
    const hash = createHash('sha256').update(source).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  }
}
