import type { z } from 'zod';
import { parseFrontmatterMarkdown, serializeFrontmatterMarkdown } from '@/server/shared/dotagents';
import { CommandSnapshotSchema, EvalProposalSnapshotSchema, TriggerSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

export type PortableCommandDocument = z.infer<typeof CommandSnapshotSchema> & { id: string };
export type PortableTriggerDocument = z.infer<typeof TriggerSnapshotSchema> & { id: string };
export type PortableEvalProposalDocument = z.infer<typeof EvalProposalSnapshotSchema> & { id: string };

const scopedRef = (kind: string, value: string): string => (value.includes(':') ? value : `${kind}:${value}`);
const stripPrefix = (value: string): string => (value.includes(':') ? value.slice(value.indexOf(':') + 1) : value);

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function splitMarkdownSections(body: string): { rationale: string | null; validationPlan: string | null; riskAssessment: string | null } {
  const lines = body.replaceAll('\r\n', '\n').split('\n');
  let active: 'rationale' | 'validationPlan' | 'riskAssessment' = 'rationale';
  const buckets: Record<'rationale' | 'validationPlan' | 'riskAssessment', string[]> = {
    rationale: [],
    validationPlan: [],
    riskAssessment: [],
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^##\s+rationale$/i.test(trimmed) || /^##\s+justificativa$/i.test(trimmed)) {
      active = 'rationale';
      continue;
    }
    if (/^##\s+validation(?:\s+plan)?$/i.test(trimmed) || /^##\s+plano\s+de\s+valida[cç][aã]o$/i.test(trimmed)) {
      active = 'validationPlan';
      continue;
    }
    if (/^##\s+risk(?:\s+assessment)?$/i.test(trimmed) || /^##\s+avalia[cç][aã]o\s+de\s+risco$/i.test(trimmed)) {
      active = 'riskAssessment';
      continue;
    }
    buckets[active].push(line);
  }

  return {
    rationale: buckets.rationale.join('\n').trim() || null,
    validationPlan: buckets.validationPlan.join('\n').trim() || null,
    riskAssessment: buckets.riskAssessment.join('\n').trim() || null,
  };
}

export const PortableCommandCodec = {
  parse(source: string, fallbackSlug: string): PortableCommandDocument {
    const { frontmatter, body } = parseFrontmatterMarkdown(source);
    const id = optionalText(frontmatter.id) ?? fallbackSlug;
    const name = optionalText(frontmatter.name) ?? fallbackSlug;
    const description = optionalText(frontmatter.description) ?? '';
    const inputTemplate = body.trim() || optionalText(frontmatter.input_template ?? frontmatter.inputTemplate);
    const parsed = CommandSnapshotSchema.parse({
      ref: scopedRef('command', id),
      name,
      description,
      ...(inputTemplate ? { inputTemplate } : { inputTemplate: null }),
    });
    return { ...parsed, id: stripPrefix(parsed.ref) };
  },

  serialize(doc: z.infer<typeof CommandSnapshotSchema>): string {
    const id = stripPrefix(doc.ref);
    return serializeFrontmatterMarkdown(
      {
        id,
        name: doc.name,
        ...(doc.description ? { description: doc.description } : {}),
      },
      doc.inputTemplate?.trim() ?? '',
    );
  },
};

function buildTriggerScheduleFrontmatter(doc: z.infer<typeof TriggerSnapshotSchema>): Record<string, unknown> {
  const watchFields =
    doc.type === 'file-watch'
      ? {
          watch_additions: doc.watchForAdditions,
          watch_modifications: doc.watchForModifications,
        }
      : {};
  return {
    ...(doc.folderPath ? { folder: doc.folderPath } : {}),
    ...(doc.filePattern ? { file_pattern: doc.filePattern } : {}),
    ...watchFields,
    ...(doc.cronExpression ? { cron: doc.cronExpression } : {}),
    ...(doc.timezone ? { timezone: doc.timezone } : {}),
    ...(doc.runOnce ? { run_once: true } : {}),
    ...(doc.idleDuration != null ? { idle_duration: doc.idleDuration } : {}),
  };
}

function buildTriggerPackAndEvalFrontmatter(doc: z.infer<typeof TriggerSnapshotSchema>): Record<string, unknown> {
  return {
    ...(doc.packSlug ? { pack_slug: doc.packSlug } : {}),
    ...(doc.packScope ? { pack_scope: doc.packScope } : {}),
    ...(doc.packTriggerSlug ? { pack_trigger_slug: doc.packTriggerSlug } : {}),
    ...(doc.targetKind ? { target_kind: doc.targetKind } : {}),
    ...(doc.evalAction ? { eval_action: doc.evalAction } : {}),
    ...(doc.evalSuiteSlug ? { eval_suite_slug: doc.evalSuiteSlug } : {}),
    ...(doc.evalOptionsJson ? { eval_options_json: doc.evalOptionsJson } : {}),
  };
}

export const PortableTriggerCodec = {
  parse(source: string, fallbackSlug: string): PortableTriggerDocument {
    const { frontmatter, body } = parseFrontmatterMarkdown(source);
    const id = optionalText(frontmatter.id) ?? fallbackSlug;
    const agencyRaw = optionalText(frontmatter.line ?? frontmatter.agency ?? frontmatter.agencyRef);
    const agentRaw = optionalText(frontmatter.agent ?? frontmatter.agentRef);
    const sourceAgencyRaw = optionalText(frontmatter.source_line ?? frontmatter.source_agency ?? frontmatter.sourceAgencyRef);
    const conversationRaw = optionalText(frontmatter.conversation ?? frontmatter.conversationRef);
    const resumePrompt = body.trim() || optionalText(frontmatter.resume_prompt ?? frontmatter.resumePrompt);
    const parsed = TriggerSnapshotSchema.parse({
      ref: scopedRef('trigger', id),
      type: optionalText(frontmatter.type) ?? 'cron',
      name: optionalText(frontmatter.name) ?? fallbackSlug,
      agencyRef: agencyRaw ? scopedRef('agency', agencyRaw) : null,
      agentRef: agentRaw ? scopedRef('agent', agentRaw) : null,
      sourceAgencyRef: sourceAgencyRaw ? scopedRef('agency', sourceAgencyRaw) : null,
      conversationRef: conversationRaw ? scopedRef('conversation', conversationRaw) : null,
      isActive: typeof frontmatter.active === 'boolean' ? frontmatter.active : typeof frontmatter.isActive === 'boolean' ? frontmatter.isActive : true,
      folderPath: optionalText(frontmatter.folder ?? frontmatter.folder_path ?? frontmatter.folderPath),
      watchForAdditions:
        typeof frontmatter.watch_additions === 'boolean'
          ? frontmatter.watch_additions
          : typeof frontmatter.watchForAdditions === 'boolean'
            ? frontmatter.watchForAdditions
            : true,
      watchForModifications:
        typeof frontmatter.watch_modifications === 'boolean'
          ? frontmatter.watch_modifications
          : typeof frontmatter.watchForModifications === 'boolean'
            ? frontmatter.watchForModifications
            : false,
      filePattern: optionalText(frontmatter.file_pattern ?? frontmatter.filePattern),
      cronExpression: optionalText(frontmatter.cron ?? frontmatter.cron_expression ?? frontmatter.cronExpression),
      timezone: optionalText(frontmatter.timezone),
      resumePrompt: resumePrompt ?? null,
      runOnce: typeof frontmatter.run_once === 'boolean' ? frontmatter.run_once : typeof frontmatter.runOnce === 'boolean' ? frontmatter.runOnce : false,
      idleDuration:
        typeof frontmatter.idle_duration === 'string' || typeof frontmatter.idle_duration === 'number'
          ? String(frontmatter.idle_duration)
          : typeof frontmatter.idleDuration === 'string' || typeof frontmatter.idleDuration === 'number'
            ? String(frontmatter.idleDuration)
            : null,
      packSlug: optionalText(frontmatter.pack_slug ?? frontmatter.packSlug),
      packScope:
        frontmatter.pack_scope === 'project' || frontmatter.pack_scope === 'user'
          ? frontmatter.pack_scope
          : frontmatter.packScope === 'project' || frontmatter.packScope === 'user'
            ? frontmatter.packScope
            : null,
      packTriggerSlug: optionalText(frontmatter.pack_trigger_slug ?? frontmatter.packTriggerSlug),
      targetKind: optionalText(frontmatter.target_kind ?? frontmatter.targetKind) as PortableTriggerDocument['targetKind'],
      evalAction: optionalText(frontmatter.eval_action ?? frontmatter.evalAction) as PortableTriggerDocument['evalAction'],
      evalSuiteSlug: optionalText(frontmatter.eval_suite_slug ?? frontmatter.evalSuiteSlug),
      evalOptionsJson:
        typeof frontmatter.eval_options_json === 'string'
          ? frontmatter.eval_options_json
          : frontmatter.eval_options && typeof frontmatter.eval_options === 'object'
            ? JSON.stringify(frontmatter.eval_options)
            : optionalText(frontmatter.evalOptionsJson),
    });
    return { ...parsed, id: stripPrefix(parsed.ref) };
  },

  serialize(doc: z.infer<typeof TriggerSnapshotSchema>): string {
    const id = stripPrefix(doc.ref);
    const frontmatter: Record<string, unknown> = {
      id,
      ...(doc.name ? { name: doc.name } : {}),
      type: doc.type,
      active: doc.isActive,
      ...(doc.agencyRef ? { line: doc.agencyRef } : {}),
      ...(doc.agentRef ? { agent: doc.agentRef } : {}),
      ...(doc.sourceAgencyRef ? { source_line: doc.sourceAgencyRef } : {}),
      ...(doc.conversationRef ? { conversation: doc.conversationRef } : {}),
      ...buildTriggerScheduleFrontmatter(doc),
      ...buildTriggerPackAndEvalFrontmatter(doc),
    };
    return serializeFrontmatterMarkdown(frontmatter, doc.resumePrompt?.trim() ?? '');
  },
};

export const PortableEvalProposalCodec = {
  parse(source: string, fallbackSlug: string): PortableEvalProposalDocument {
    const { frontmatter, body } = parseFrontmatterMarkdown(source);
    const id = optionalText(frontmatter.id) ?? fallbackSlug;
    const nowIso = new Date().toISOString();
    const sections = splitMarkdownSections(body);
    const proposedRaw = frontmatter.proposed_change ?? frontmatter.proposedChange;
    const proposedChange = proposedRaw && typeof proposedRaw === 'object' && !Array.isArray(proposedRaw) ? (proposedRaw as Record<string, unknown>) : null;
    const targetRaw = optionalText(frontmatter.target ?? frontmatter.targetRef);
    const parsed = EvalProposalSnapshotSchema.parse({
      ref: scopedRef('eval-proposal', id),
      targetType: optionalText(frontmatter.target_type ?? frontmatter.targetType) ?? 'agent_prompt',
      targetRef: targetRaw ?? null,
      title: optionalText(frontmatter.title) ?? fallbackSlug,
      rationale: sections.rationale ?? optionalText(frontmatter.rationale),
      proposedChange,
      validationPlan: sections.validationPlan ?? optionalText(frontmatter.validation_plan ?? frontmatter.validationPlan),
      riskAssessment: sections.riskAssessment ?? optionalText(frontmatter.risk_assessment ?? frontmatter.riskAssessment),
      status: optionalText(frontmatter.status) ?? 'pending',
      createdAt: optionalText(frontmatter.created_at ?? frontmatter.createdAt) ?? nowIso,
      updatedAt: optionalText(frontmatter.updated_at ?? frontmatter.updatedAt) ?? nowIso,
    });
    return { ...parsed, id: stripPrefix(parsed.ref) };
  },

  serialize(doc: z.infer<typeof EvalProposalSnapshotSchema>): string {
    const id = stripPrefix(doc.ref);
    const frontmatter: Record<string, unknown> = {
      id,
      title: doc.title,
      target_type: doc.targetType,
      ...(doc.targetRef ? { target: doc.targetRef } : {}),
      status: doc.status,
      ...(doc.proposedChange ? { proposed_change: doc.proposedChange } : {}),
      created_at: doc.createdAt,
      updated_at: doc.updatedAt,
    };
    const parts: string[] = [];
    if (doc.rationale?.trim()) parts.push(`## Rationale\n\n${doc.rationale.trim()}`);
    if (doc.validationPlan?.trim()) parts.push(`## Validation Plan\n\n${doc.validationPlan.trim()}`);
    if (doc.riskAssessment?.trim()) parts.push(`## Risk Assessment\n\n${doc.riskAssessment.trim()}`);
    return serializeFrontmatterMarkdown(frontmatter, parts.join('\n\n'));
  },
};
