import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ConversationProcessingService } from '@/server/lilka/agencies/application/services/conversation-processing.service';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ConversationProcessingSeedService } from '@/server/lilka/agencies/outbound/seed/conversation-processing.seed';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { MemoryProposalTargetService } from '@/server/lilka/improvements/domain/services/memory-proposal-target.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';

// Decision answers are controlled protocol fixtures, not evidence of Jev understanding.
// Writer inference, advisor permission checks, proposals and isolated memory/prompt application are real.
describe.skipIf(process.env.LILKA_PROCESSING_REAL_WRITER !== '1')('COMP-11/12/13 real LM Studio drafting and reviewed effects', () => {
  test('drafts separate bounded memory and instruction proposals, then applies their reviewed content to effective targets', async () => {
    const harness = await createPersistedRuntimeHarness({
      withProject: true,
      model: { name: 'qwen/qwen3-4b', baseUrl: 'http://127.0.0.1:1234/v1' },
      nativeTools: true,
      extraModules: [WorkspaceToolsModule],
    });
    try {
      const { agency } = await harness.app.get(ConversationProcessingSeedService).install(harness.projectId!);
      const policy = agency.conversationProcessing!;
      const target = await harness.app.get(CreateAgentUseCase).execute({
        name: `Controlled instruction target ${randomUUID()}`,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: harness.projectId!,
        systemPrompt: 'Ask for missing required information. Preserve project scope.',
      });
      const instructionRoute = policy.routes.find((route) => route.destination === 'instruction')!;
      instructionRoute.targetId = target.id;
      policy.limits.timeoutMs = 240000;
      await harness.db.getRepository(AgencyEntity).update(agency.id, { conversationProcessing: policy });
      await harness.app.get(UpdateAgentUseCase).execute(policy.decisionAgentId! as any, {
        cognitivePolicy: CognitivePolicySchema.parse({
          version: 1,
          controller: 'closed',
          routes: {
            loop: {
              engines: [{ kind: 'decision', id: harness.decision.id }],
              timeoutMs: 30000,
            },
          },
          memory: { retrieval: false, scopes: [], writeMode: 'disabled' },
          knowledge: { retrieval: false },
        }),
      });
      await harness.app.get(UpdateAgentUseCase).execute(policy.draftingAgentId! as any, {
        systemPrompt:
          'Write concise English only. Return only the requested body or instruction delta. Preserve evidence scope. Do not invent causes. Never use tools. Produce a new instruction delta for the evidenced complaint, not the existing prompt.',
        cognitivePolicy: CognitivePolicySchema.parse({
          version: 1,
          controller: 'generative',
          routes: {
            loop: {
              engines: [{ kind: 'model', id: harness.model.id }],
              timeoutMs: 120000,
            },
          },
          memory: { retrieval: false, scopes: [], writeMode: 'disabled' },
          knowledge: { retrieval: false },
        }),
      });
      harness.stub.options.choose = (id) =>
        [
          'evaluation_event',
          'evaluation_decision',
          'evaluation_complaint',
          'evaluation_durable',
          'evaluation_instruction',
          'subject_current_project',
          'route_memory_subject_current_project',
          'route_instruction_subject_current_project',
          'novelty',
        ].includes(id)
          ? 'yes'
          : 'no';
      const conversation = await harness.db.getRepository(ConversationEntity).save({
        title: 'Controlled real writer validation',
        kind: 'agent' as any,
        projectId: harness.projectId!,
        targetId: target.id,
      });
      await harness.db.getRepository(MessageEntity).save({
        conversationId: conversation.id,
        role: 'user' as any,
        content:
          'For this project we adopted an evidence checklist before staging releases. A separate project was only mentioned and has no new information. In this task you repeated a clarification I already answered. Please avoid repeating answered questions within the same task, while continuing to ask when required information is missing.',
      });
      const run = await harness.app.get(ConversationProcessingService).run({ agencyId: agency.id, conversationId: conversation.id });
      expect(run.status, JSON.stringify(run)).toBe('completed');
      expect(run.events[0]!.routes.filter((route) => route.status === 'proposed')).toHaveLength(2);
      const proposals = await harness.db.getRepository(ImprovementProposalEntity).find({ where: { projectId: harness.projectId! } });
      expect(proposals).toHaveLength(2);
      expect(proposals.every((proposal) => proposal.status === 'pending')).toBe(true);
      const memory = proposals.find((proposal) => proposal.targetType === 'memory')!;
      const instruction = proposals.find((proposal) => proposal.targetType === 'agent_prompt')!;
      const body = String(memory.proposedChange!.body);
      const delta = String(instruction.proposedChange!.systemPromptDelta);
      console.log(JSON.stringify({ stage: 'draft-validation', body, delta }));
      expect(body.toLowerCase()).toContain('staging');
      expect(body.toLowerCase()).toContain('evidence');
      expect(body.toLowerCase()).not.toMatch(/repeated|clarification|separate project/);
      expect(delta.toLowerCase()).toContain('task');
      expect(delta.toLowerCase()).toMatch(/missing|required/);
      expect(delta.toLowerCase()).not.toMatch(/never (ask|clarify)|do not ask any|the request is|evidence checklist|available tools/);
      expect((await harness.db.getRepository(AgentEntity).findOneByOrFail({ id: target.id })).systemPrompt).toBe(target.systemPrompt);
      const memoryService = harness.app.get(MemoryProposalTargetService);
      expect((await memoryService.snapshot(harness.projectId!, String(memory.proposedChange!.path))).body).toBe(null);
      await harness.app.get(ApplyImprovementProposalUseCase).execute(memory.id);
      await harness.app.get(ApplyImprovementProposalUseCase).execute(instruction.id);
      expect((await memoryService.snapshot(harness.projectId!, String(memory.proposedChange!.path))).body).toBe(body);
      expect((await harness.db.getRepository(AgentEntity).findOneByOrFail({ id: target.id })).systemPrompt).toContain(delta);
      expect(
        (await harness.db.getRepository(ImprovementProposalEntity).find({ where: { projectId: harness.projectId! } })).every(
          (proposal) => proposal.status === 'applied',
        ),
      ).toBe(true);
      expect(harness.stub.modelRequests).toHaveLength(0);
      expect(run.metrics.generativeCalls).toBe(2);
      console.log(
        JSON.stringify({
          evidence: 'real-processing-writer',
          decision: 'controlled Jev protocol fixture, not real semantics',
          writer: 'LM Studio qwen/qwen3-4b',
          scope: 'temporary project and memory store',
          metrics: run.metrics,
          memoryBody: body,
          instructionDelta: delta,
          proposalsReviewedAndApplied: 2,
          effectiveTargetsReadBack: true,
        }),
      );
    } finally {
      await harness.close();
    }
  }, 300000);
});
