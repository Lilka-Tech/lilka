import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { projectHarnessPath, projectHarnessWorkshopPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import { resolveCognitivePolicy } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import type { ConversationProcessingPolicy, ConversationProcessingRun } from '@/server/shared/types/conversation-processing';
import { ConversationProcessingPolicyEditor } from './ConversationProcessingPolicyEditor';

const copy = (key: string) => uiText(`processing.${key}`);

export function ProcessingRunDetails({ run }: { run: ConversationProcessingRun }) {
  return (
    <details style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12 }}>
      <summary>
        {new Date(run.startedAt).toLocaleString()} · {copy(run.status)} · {run.events.length} {copy('events')}
      </summary>
      <p style={{ fontSize: 12 }}>
        {run.metrics.elapsedMs} ms · {copy('decisionCalls')}: {run.metrics.decisionCalls} · {copy('generativeCalls')}: {run.metrics.generativeCalls} ·{' '}
        {copy('delegations')}: {run.metrics.delegations}
        {' · '}
        {copy('inputTokens')}: {run.metrics.inputTokens ?? copy('unreported')}
        {' · '}
        {copy('outputTokens')}: {run.metrics.outputTokens ?? copy('unreported')}
      </p>
      {run.error ? <InlineStatus tone="error">{run.error}</InlineStatus> : null}
      {run.events.map((event) => (
        <section key={event.id} style={{ padding: '12px 0', borderTop: '1px solid var(--lk-border)', fontSize: 12 }}>
          <strong>
            {copy('evidence')} · {event.evidence.role}
          </strong>
          <blockquote style={{ margin: '8px 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{event.evidence.text}</blockquote>
          <div style={{ color: 'var(--lk-fg-3)' }}>
            {copy('message')}: {event.evidence.messageId} · {copy('context')}: {event.evidence.contextMessageIds.join(', ') || copy('none')}
          </div>
          <details>
            <summary>{copy('evaluations')}</summary>
            <ul>
              {[...event.evaluations, ...event.subjects].map((evaluation) => (
                <li key={evaluation.id}>
                  {evaluation.id}: {evaluation.outcome}
                  {evaluation.probability !== undefined ? ` · ${copy('probability')}: ${evaluation.probability}` : ''}
                  {evaluation.confidence !== undefined ? ` · ${copy('confidence')}: ${evaluation.confidence}` : ''}
                </li>
              ))}
            </ul>
          </details>
          <ul>
            {event.routes.map((route) => (
              <li key={route.id} style={{ padding: '6px 0' }}>
                <strong>{route.id}</strong> → {copy(route.destination)} · {copy(route.status)}
                {route.reason ? `: ${route.reason}` : ''}
                {route.proposalId ? (
                  <div>
                    {copy('proposal')}:{' '}
                    <a href={projectHarnessPath(run.projectId, { section: 'harness-improvements', proposal: route.proposalId })}>{route.proposalId}</a>
                  </div>
                ) : null}
                {route.handoff ? (
                  <details>
                    <summary>{copy('handoff')}</summary>
                    <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(route.handoff, null, 2)}</pre>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </details>
  );
}

export function ConversationProcessingPanel({ agency, policy }: { agency: AgencyResponse; policy: ConversationProcessingPolicy }) {
  const utils = trpc.useUtils();
  const [conversationId, setConversationId] = useState('');
  const projectId = agency.projectId ?? '';
  const agents = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId });
  const engines = trpc.agentRouter.cognitiveEngines.useQuery();
  const labs = trpc.knowledgeLabsRouter.queryLabs.useQuery({ projectId });
  const conversations = trpc.conversationRouter.queryConversations.useQuery({ projectId });
  const runs = trpc.conversationProcessingRouter.runs.useQuery({ agencyId: agency.id });
  const update = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: () => {
      void utils.agencyRouter.queryAgencyById.invalidate({ id: agency.id });
    },
  });
  const execute = trpc.conversationProcessingRouter.run.useMutation({
    onSuccess: () => {
      void runs.refetch();
    },
  });
  const readiness = [policy.decisionAgentId, policy.draftingAgentId].flatMap((id) => {
    if (!id || !agents.data) return [];
    const participant = agents.data.find((item) => item.id === id);
    if (!participant) return [{ id, name: id, reason: copy('missing') }];
    try {
      const primary = resolveCognitivePolicy({
        ...participant,
        model: typeof participant.model?.id === 'string' ? { id: participant.model.id } : null,
      }).policy.routes.loop?.engines[0];
      if (!primary) return [{ id, name: participant.name, reason: copy('participantEngineMissing') }];
      const descriptor = engines.data?.find((item) => item.ref.kind === primary.kind && item.ref.id === primary.id);
      return descriptor?.unavailableReason ? [{ id, name: participant.name, reason: descriptor.unavailableReason }] : [];
    } catch (error) {
      return [{ id, name: participant.name, reason: error instanceof Error ? error.message : copy('participantEngineMissing') }];
    }
  });
  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {readiness.map((item) => (
        <InlineStatus key={item.id} tone="warning">
          {item.name}: {String(item.reason)} <a href={projectHarnessWorkshopPath(projectId, 'agents', item.id, 'identity')}>{copy('configureParticipant')}</a>
        </InlineStatus>
      ))}

      <ConversationProcessingPolicyEditor
        policy={policy}
        agents={agents.data ?? []}
        labs={labs.data ?? []}
        busy={update.isPending}
        onSave={(conversationProcessing) => update.mutate({ id: agency.id, conversationProcessing })}
      />
      {update.isError ? <InlineStatus tone="error">{update.error.message}</InlineStatus> : null}
      {update.isSuccess ? <InlineStatus>{copy('saved')}</InlineStatus> : null}
      <section style={{ display: 'grid', gap: 12 }}>
        <strong>{copy('manual')}</strong>
        <p style={{ margin: 0, fontSize: 12 }}>{copy('manualHelp')}</p>
        <select aria-label={copy('conversation')} value={conversationId} style={inputStyle} onChange={(event) => setConversationId(event.target.value)}>
          <option value="">{copy('chooseConversation')}</option>
          {(conversations.data ?? []).map((conversation) => (
            <option key={conversation.id} value={conversation.id}>
              {conversation.title ?? conversation.id}
            </option>
          ))}
        </select>
        <Button disabled={!conversationId || execute.isPending || update.isPending} onClick={() => execute.mutate({ agencyId: agency.id, conversationId })}>
          {execute.isPending ? copy('running') : copy('run')}
        </Button>
        {execute.isError ? <InlineStatus tone="error">{execute.error.message}</InlineStatus> : null}
        {execute.data ? <ProcessingRunDetails run={execute.data as ConversationProcessingRun} /> : null}
      </section>
      <section style={{ display: 'grid', gap: 12 }}>
        <strong>{copy('history')}</strong>
        {runs.isError ? <InlineStatus tone="error">{runs.error.message}</InlineStatus> : null}
        {(runs.data ?? []).map((run) => (
          <ProcessingRunDetails key={run.id} run={run as ConversationProcessingRun} />
        ))}
      </section>
    </div>
  );
}
