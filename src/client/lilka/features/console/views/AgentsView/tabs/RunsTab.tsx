import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { TaskResponse } from '@/server/lilka/tasks/inbound/response-dtos/task.response-dto';

export interface RunsTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  overflow: 'auto',
  padding: 20,
};

function mapTaskStatus(s: TaskResponse['status']): StatusKind {
  if (s === 'pending') return 'queued';
  if (s === 'running') return 'running';
  if (s === 'completed') return 'done';
  return 'error';
}

function toRelative(createdAt: Date | string): string {
  try {
    const d = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
    const minutes = Math.floor((Date.now() - d.getTime()) / 60_000);
    if (minutes < 1) return 'agora mesmo';
    if (minutes < 60) return `há ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `há ${hours}h`;
    const days = Math.floor(hours / 24);
    return `há ${days}d`;
  } catch {
    return String(createdAt);
  }
}

/**
 * RunsTab — table of recent runs for this agent. The `tasksRouter.queryTasks`
 * input does not accept `agentId` filter, so we fetch the full list and filter
 * client-side by the agent's step ids (resolved via `stepRouter.querySteps`).
 *
 * Gap: tokens/cost/duration columns from the mock are placeholders — the
 * server doesn't track these on TaskResponse today.
 */
export function RunsTab({ agent }: RunsTabProps) {
  const tasksQuery = trpc.tasksRouter.queryTasks.useQuery();
  const stepsQuery = trpc.stepRouter.querySteps.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();

  const stepIdsForAgent = useMemo(() => {
    const data = stepsQuery.data?.data ?? [];
    return new Set<string>(data.filter((s) => s.agentId === agent.id).map((s) => s.id));
  }, [stepsQuery.data, agent.id]);

  const agencyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agenciesQuery.data ?? []) map.set(a.id, a.name);
    return map;
  }, [agenciesQuery.data]);

  const runs = useMemo(() => {
    const tasks = tasksQuery.data ?? [];
    return tasks.filter((t) => t.stepId && stepIdsForAgent.has(t.stepId));
  }, [tasksQuery.data, stepIdsForAgent]);

  return (
    <div style={rootStyle}>
      <Card pad={false}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: 'var(--lk-bg-2)', borderBottom: '1px solid var(--lk-border)' }}>
              {['ID', 'Quando', 'Agência', 'Status', ''].map((h) => (
                <th
                  key={h}
                  style={{
                    textAlign: 'left',
                    padding: '10px 14px',
                    fontSize: 10.5,
                    textTransform: 'uppercase',
                    letterSpacing: 0.5,
                    color: 'var(--lk-fg-3)',
                    fontWeight: 600,
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.length === 0 && (
              <tr>
                <td colSpan={5} style={{ padding: 24, textAlign: 'center', color: 'var(--lk-fg-3)', fontSize: 12 }}>
                  Nenhum run pra este agente ainda.
                </td>
              </tr>
            )}
            {runs.map((r) => (
              <tr key={r.id} style={{ borderBottom: '1px solid var(--lk-divider)' }}>
                <td style={{ padding: '10px 14px', fontFamily: 'var(--lk-ff-mono)', fontSize: 11.5 }}>{r.id.slice(0, 8)}</td>
                <td style={{ padding: '10px 14px', color: 'var(--lk-fg-3)' }}>{toRelative(r.createdAt)}</td>
                <td style={{ padding: '10px 14px' }}>{r.agencyId ? (agencyMap.get(r.agencyId) ?? '—') : '—'}</td>
                <td style={{ padding: '10px 14px' }}>
                  <StatusChip status={mapTaskStatus(r.status)} />
                </td>
                <td style={{ padding: '10px 14px' }}>
                  <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="ChevR" size="sm" />} aria-label="Abrir run" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
