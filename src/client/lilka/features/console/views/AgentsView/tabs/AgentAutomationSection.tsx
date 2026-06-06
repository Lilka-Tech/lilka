import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { trpc } from '@/client/lilka/service';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

interface AgentAutomationSectionProps {
  agentId: string;
}

const EVENT_TRIGGER_LABELS: Record<string, string> = {
  [TriggerType.CONVERSATION_END]: 'After conversation ends',
  [TriggerType.TASK_COMPLETE]: 'After task completes',
  [TriggerType.ERROR_DETECTED]: 'After error detected',
  [TriggerType.CRON]: 'Scheduled (cron)',
};

const CRON_PRESETS = [
  { label: 'Every 6 hours', expression: '0 */6 * * *' },
  { label: 'Every 12 hours', expression: '0 */12 * * *' },
  { label: 'Daily', expression: '0 0 * * *' },
  { label: 'Weekly', expression: '0 0 * * 1' },
];

export function AgentAutomationSection({ agentId }: AgentAutomationSectionProps) {
  const utils = trpc.useUtils();
  const triggersQuery = trpc.triggerRouter.queryTriggers.useQuery();
  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: () => utils.triggerRouter.queryTriggers.invalidate(),
  });
  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => utils.triggerRouter.queryTriggers.invalidate(),
  });
  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: () => utils.triggerRouter.queryTriggers.invalidate(),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [cronExpression, setCronExpression] = useState('0 */6 * * *');

  const agentTriggers = (triggersQuery.data ?? []).filter((t) => t.agentId === agentId);

  const handleCreateEventTrigger = (type: TriggerType) => {
    createTrigger.mutate({
      type: type as typeof TriggerType.CONVERSATION_END,
      name: EVENT_TRIGGER_LABELS[type],
      agentId,
      isActive: true,
    });
    setShowAdd(false);
  };

  const handleCreateCronTrigger = () => {
    createTrigger.mutate({
      type: TriggerType.CRON,
      name: `Schedule: ${cronExpression}`,
      agentId,
      cronExpression,
      isActive: true,
    });
    setShowAdd(false);
  };

  return (
    <Card title="Automation">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {agentTriggers.length === 0 && !showAdd && (
          <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            No automations configured. This agent will only run when manually invoked.
          </p>
        )}

        {agentTriggers.map((trigger) => (
          <div key={trigger.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Chip tone={trigger.isActive ? 'ok' : 'default'}>
                {trigger.isActive ? 'Active' : 'Paused'}
              </Chip>
              <span style={{ fontSize: 13 }}>
                {trigger.type === TriggerType.CRON ? `⏰ ${trigger.cronExpression}` : EVENT_TRIGGER_LABELS[trigger.type] ?? trigger.type}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => updateTrigger.mutate({ id: trigger.id, isActive: !trigger.isActive })}
              >
                {trigger.isActive ? 'Pause' : 'Resume'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => deleteTrigger.mutate({ id: trigger.id })}>
                <Icon name="Trash" size="sm" />
              </Button>
            </div>
          </div>
        ))}

        {showAdd && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>
            <p style={{ fontSize: 12, fontWeight: 500 }}>Add automation trigger:</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              <Button size="sm" onClick={() => handleCreateEventTrigger(TriggerType.CONVERSATION_END)}>After conversation</Button>
              <Button size="sm" onClick={() => handleCreateEventTrigger(TriggerType.TASK_COMPLETE)}>After task</Button>
              <Button size="sm" onClick={() => handleCreateEventTrigger(TriggerType.ERROR_DETECTED)}>On error</Button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <select
                value={cronExpression}
                onChange={(e) => setCronExpression(e.target.value)}
                style={{ fontSize: 12, padding: '4px 8px', borderRadius: 4, border: '1px solid var(--border)' }}
              >
                {CRON_PRESETS.map((p) => (
                  <option key={p.expression} value={p.expression}>{p.label}</option>
                ))}
              </select>
              <Button size="sm" onClick={handleCreateCronTrigger}>Add schedule</Button>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>Cancel</Button>
          </div>
        )}

        {!showAdd && (
          <Button size="sm" variant="default" onClick={() => setShowAdd(true)}>
            <Icon name="Plus" size="sm" /> Add Automation
          </Button>
        )}
      </div>
    </Card>
  );
}
