import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Card } from '@/client/lilka/components/molecules/Card';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';

export interface SkillsTabProps {
  agent: AgentResponse;
}

const rootStyle: CSSProperties = {
  height: '100%',
  padding: 20,
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 14,
  overflow: 'auto',
};

/**
 * SkillsTab — two-column Card grid toggling Skills + Tools for an agent.
 * Mutations are not wired (round-4); Toggle state derives from the agent's
 * current `skills` / `toolPermissions` arrays.
 */
export function SkillsTab({ agent }: SkillsTabProps) {
  const skillsQuery = trpc.skillRouter.querySkills.useQuery();
  const toolsQuery = trpc.toolRouter.queryTools.useQuery();

  const activeSkillIds = useMemo(() => new Set<string>((agent.skills ?? []).map((s) => s.id)), [agent.skills]);
  const activeToolIds = useMemo(() => new Set<string>((agent.toolPermissions ?? []).map((t) => t.toolId)), [agent.toolPermissions]);

  return (
    <div style={rootStyle}>
      <Card
        title="Skills"
        subtitle="Habilidades pré-definidas que o agente pode invocar"
        right={
          <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />}>
            Adicionar
          </Button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(skillsQuery.data ?? []).map((s) => {
            const on = activeSkillIds.has(s.id);
            return (
              <div
                key={s.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  background: on ? 'var(--lk-bg)' : 'var(--lk-bg-2)',
                  border: `1px solid ${on ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                  borderRadius: 8,
                }}
              >
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 6,
                    background: on ? 'var(--lk-accent-soft)' : 'var(--lk-bg-3)',
                    color: on ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <Icon name="Sparkles" />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{s.name}</div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--lk-fg-3)',
                      marginTop: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {s.description}
                  </div>
                </div>
                <Toggle on={on} />
              </div>
            );
          })}
          {skillsQuery.data?.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5 }}>Nenhuma skill cadastrada.</div>}
        </div>
      </Card>

      <Card
        title="Tools (function calls)"
        subtitle="Handlers customizados e integrações"
        right={
          <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />}>
            Nova tool
          </Button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(toolsQuery.data ?? []).map((t) => {
            const on = activeToolIds.has(t.id);
            return (
              <div
                key={t.id}
                style={{
                  padding: 12,
                  background: on ? 'var(--lk-bg)' : 'var(--lk-bg-2)',
                  border: `1px solid ${on ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                  borderRadius: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Icon name="Tool" size="sm" style={{ color: on ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
                  <div className="lk-mono" style={{ fontSize: 12.5, fontWeight: 600, flex: 1 }}>
                    {t.name}
                  </div>
                  <Toggle on={on} />
                </div>
                <div
                  className="lk-mono"
                  style={{
                    fontSize: 11,
                    color: 'var(--lk-fg-3)',
                    marginTop: 4,
                    marginLeft: 22,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t.description}
                </div>
              </div>
            );
          })}
          {toolsQuery.data?.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5 }}>Nenhuma tool cadastrada.</div>}
        </div>
      </Card>
    </div>
  );
}
