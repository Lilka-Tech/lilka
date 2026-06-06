// @ts-nocheck
import { Brain } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = { padding: '10px 14px', borderRadius: 6, border: '1px solid var(--lk-border)', marginBottom: 6 };
const formStyle: CSSProperties = {
  padding: 16,
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  alignItems: 'flex-end',
};
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 };
const labelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3 };
const textAreaStyle: CSSProperties = { ...inputStyle, minHeight: 220, resize: 'vertical', lineHeight: 1.5 };
const scopeTypes = [MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT] as const;

type Tab = 'principal' | 'memories' | 'strategy' | 'automation';
type ScopeType = (typeof scopeTypes)[number];
type ScheduleKind = 'off' | 'interval' | 'daily' | 'cron';

const tabs: TopBarTabDef[] = [
  { id: 'principal', label: 'Principal' },
  { id: 'memories', label: 'Memórias' },
  { id: 'strategy', label: 'Estratégia' },
  { id: 'automation', label: 'Automação' },
];

const EVENT_TRIGGER_LABELS: Record<string, string> = {
  [TriggerType.CONVERSATION_END]: 'Após conversa',
  [TriggerType.TASK_COMPLETE]: 'Após task',
  [TriggerType.ERROR_DETECTED]: 'Após erro',
};
const EVENT_TRIGGER_TYPES = [TriggerType.CONVERSATION_END, TriggerType.TASK_COMPLETE, TriggerType.ERROR_DETECTED] as const;

export function MemoriesView() {
  const [tab, setTab] = useState<Tab>('principal');
  const scope = useMemoryScopeSelection();

  return (
    <section style={rootStyle} aria-label="Memories">
      <TopBar
        icon="Prompt"
        title="Memories"
        subtitle="Contexto persistente por usuário, projeto, agência e agente."
        tabs={tabs}
        activeTab={tab}
        onTabChange={(id) => setTab(id as Tab)}
      />
      {tab !== 'automation' && <ScopeSelector scope={scope} />}
      {tab === 'principal' && <PrincipalMemoryTab scope={scope} />}
      {tab === 'memories' && <MemoriesTab scope={scope} />}
      {tab === 'strategy' && <StrategyTab scope={scope} />}
      {tab === 'automation' && <MemoryAutomationTab />}
    </section>
  );
}

function useMemoryScopeSelection() {
  const [scopeType, setScopeType] = useState<ScopeType>(MemoryScopeType.USER);
  const [scopeId, setScopeId] = useState<string>('');
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();

  const options = useMemo(() => {
    if (scopeType === MemoryScopeType.AGENT) return (agentsQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    if (scopeType === MemoryScopeType.AGENCY) return (agenciesQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    if (scopeType === MemoryScopeType.PROJECT) return (projectsQuery.data ?? []).map((item) => ({ id: item.id, name: item.name }));
    return [];
  }, [agenciesQuery.data, agentsQuery.data, projectsQuery.data, scopeType]);

  const effectiveScopeId = scopeType === MemoryScopeType.USER ? null : scopeId || null;
  const needsScopeId = scopeType !== MemoryScopeType.USER;
  const ready = !needsScopeId || Boolean(scopeId);

  return {
    scopeType,
    setScopeType: (next: ScopeType) => {
      setScopeType(next);
      setScopeId('');
    },
    scopeId,
    setScopeId,
    effectiveScopeId,
    needsScopeId,
    ready,
    options,
  };
}

function ScopeSelector({ scope }: { scope: ReturnType<typeof useMemoryScopeSelection> }) {
  return (
    <div style={formStyle}>
      <label style={{ ...fieldStyle, flex: '0 1 180px' }}>
        <span style={labelStyle}>Escopo</span>
        <select
          value={scope.scopeType}
          onChange={(event) => scope.setScopeType(event.target.value as ScopeType)}
          style={inputStyle}
          aria-label="Escopo da memória"
        >
          <option value={MemoryScopeType.USER}>Usuário / global</option>
          <option value={MemoryScopeType.PROJECT}>Projeto</option>
          <option value={MemoryScopeType.AGENCY}>Agência</option>
          <option value={MemoryScopeType.AGENT}>Agente</option>
        </select>
      </label>
      {scope.needsScopeId && (
        <label style={{ ...fieldStyle, flex: '1 1 280px' }}>
          <span style={labelStyle}>Alvo</span>
          <select value={scope.scopeId} onChange={(event) => scope.setScopeId(event.target.value)} style={inputStyle} aria-label="Alvo da memória">
            <option value="">Selecione</option>
            {scope.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <InlineStatus compact>
        {scope.scopeType === MemoryScopeType.USER
          ? 'Injetada em todos os prompts.'
          : scope.ready
            ? 'Injetada apenas quando este escopo participa da execução.'
            : 'Selecione um alvo para editar este escopo.'}
      </InlineStatus>
    </div>
  );
}

function PrincipalMemoryTab({ scope }: { scope: ReturnType<typeof useMemoryScopeSelection> }) {
  const utils = trpc.useUtils();
  const profileQuery = trpc.memoryRouter.queryProfiles.useQuery(scope.ready ? { scopeType: scope.scopeType, scopeId: scope.effectiveScopeId } : undefined, {
    enabled: scope.ready,
  });
  const profile = profileQuery.data?.[0];
  const [draft, setDraft] = useState('');
  const [active, setActive] = useState(true);

  useEffect(() => {
    setDraft(profile?.content ?? '');
    setActive(profile?.active ?? true);
  }, [profile?.content, profile?.active]);

  const updateProfile = trpc.memoryRouter.upsertProfile.useMutation({
    onSuccess: () => utils.memoryRouter.queryProfiles.invalidate(),
  });

  const handleSave = () => {
    if (!scope.ready) return;
    updateProfile.mutate({
      scopeType: scope.scopeType,
      scopeId: scope.effectiveScopeId,
      content: draft,
      active,
      source: 'manual',
      updatedBy: 'user',
    });
  };

  if (!scope.ready) return <EmptyPrompt message="Selecione um alvo para editar a memória principal." />;

  return (
    <div style={listStyle}>
      {profileQuery.isLoading && <InlineStatus>Carregando memória principal.</InlineStatus>}
      {profileQuery.isError && <InlineStatus tone="error">Não foi possível carregar a memória principal.</InlineStatus>}
      <div style={{ ...rowStyle, marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>Memória principal</span>
          <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', marginLeft: 'auto' }}>v{profile?.version ?? 0}</span>
        </div>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Consolide aqui o contexto que deve ser injetado para este escopo."
          style={textAreaStyle}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--lk-fg-3)' }}>
            <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
            Ativa
          </label>
          <Button variant="primary" size="sm" onClick={handleSave} disabled={updateProfile.isPending}>
            {updateProfile.isPending ? 'Salvando...' : 'Salvar memória principal'}
          </Button>
          {updateProfile.isError && (
            <InlineStatus tone="error" compact>
              {updateProfile.error?.message ?? 'Falha ao salvar.'}
            </InlineStatus>
          )}
        </div>
      </div>
      <InlineStatus compact>
        Preview: usuário/global entra sempre; agente entra sempre para o agente; agência e projeto entram apenas quando fazem parte da execução.
      </InlineStatus>
    </div>
  );
}

function MemoriesTab({ scope }: { scope: ReturnType<typeof useMemoryScopeSelection> }) {
  const utils = trpc.useUtils();
  const memoriesQuery = trpc.memoryRouter.queryMemories.useQuery(
    scope.ready ? { scopeType: scope.scopeType, scopeId: scope.effectiveScopeId, active: true } : { scopeType: MemoryScopeType.USER, active: true },
    { enabled: scope.ready },
  );
  const createMutation = trpc.memoryRouter.createMemory.useMutation({ onSuccess: () => utils.memoryRouter.queryMemories.invalidate() });
  const updateMutation = trpc.memoryRouter.updateMemory.useMutation({ onSuccess: () => utils.memoryRouter.queryMemories.invalidate() });

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const memories = memoriesQuery.data ?? [];

  const handleCreate = () => {
    if (!scope.ready || !title.trim() || !content.trim()) return;
    createMutation.mutate({ scopeType: scope.scopeType, scopeId: scope.effectiveScopeId, title: title.trim(), content: content.trim(), source: 'manual' });
    setTitle('');
    setContent('');
  };

  if (!scope.ready) return <EmptyPrompt message="Selecione um alvo para listar memórias granulares." />;

  return (
    <>
      <div style={formStyle}>
        <label style={{ ...fieldStyle, flex: '1 1 160px' }}>
          <span style={labelStyle}>Título</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Preferência de estilo" style={inputStyle} />
        </label>
        <label style={{ ...fieldStyle, flex: '2 1 280px' }}>
          <span style={labelStyle}>Conteúdo</span>
          <input value={content} onChange={(e) => setContent(e.target.value)} placeholder="Sempre usar TypeScript strict..." style={inputStyle} />
        </label>
        <Button variant="primary" size="sm" onClick={handleCreate} disabled={createMutation.isPending || !title.trim() || !content.trim()}>
          {createMutation.isPending ? 'Criando...' : 'Criar memória'}
        </Button>
      </div>
      <div style={listStyle}>
        {memoriesQuery.isLoading && <InlineStatus>Carregando memórias do escopo.</InlineStatus>}
        {memoriesQuery.isError && <InlineStatus tone="error">Não foi possível carregar memórias.</InlineStatus>}
        {!memoriesQuery.isLoading && !memoriesQuery.isError && memories.length === 0 && (
          <EmptyState
            icon={Brain}
            title="Sem memórias granulares"
            description="Crie fatos ou correções pontuais que os agentes consultam por tool quando necessário."
          />
        )}
        {memories.map((memory) => (
          <div key={memory.id} style={rowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: memory.active ? 'var(--lk-ok)' : 'var(--lk-fg-4)' }} />
              <span style={{ fontSize: 13, fontWeight: 600 }}>{memory.title}</span>
              <Button
                size="sm"
                onClick={() => updateMutation.mutate({ id: memory.id, active: false })}
                disabled={updateMutation.isPending}
                style={{ marginLeft: 'auto' }}
              >
                Desativar
              </Button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, whiteSpace: 'pre-wrap' }}>{memory.content}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function StrategyTab({ scope }: { scope: ReturnType<typeof useMemoryScopeSelection> }) {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.memoryRouter.queryScopeSettings.useQuery(
    scope.ready ? { scopeType: scope.scopeType, scopeId: scope.effectiveScopeId } : undefined,
    {
      enabled: scope.ready,
    },
  );
  const setting = settingsQuery.data?.[0];
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    setEnabled(setting?.enabled ?? true);
  }, [setting?.enabled]);

  const updateMutation = trpc.memoryRouter.updateScopeSettings.useMutation({
    onSuccess: () => utils.memoryRouter.queryScopeSettings.invalidate(),
  });

  const handleSave = () => {
    if (!scope.ready) return;
    updateMutation.mutate({
      scopeType: scope.scopeType,
      scopeId: scope.effectiveScopeId,
      enabled,
      config: { backend: 'mempalace' },
    });
  };

  if (!scope.ready) return <EmptyPrompt message="Selecione um alvo para configurar a estratégia." />;

  return (
    <div style={listStyle}>
      <div style={rowStyle}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Estratégia de memória do escopo</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <div style={fieldStyle}>
            <span style={labelStyle}>Backend</span>
            <div style={{ ...inputStyle, display: 'flex', alignItems: 'center' }}>MemPalace</div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--lk-fg-3)', paddingTop: 22 }}>
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            Injetar memória principal deste escopo
          </label>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
          <Button variant="primary" size="sm" onClick={handleSave} disabled={updateMutation.isPending}>
            {updateMutation.isPending ? 'Salvando...' : 'Salvar estratégia'}
          </Button>
          <InlineStatus compact>MemPalace é a única estratégia de memória disponível; entradas granulares são consultadas por tools.</InlineStatus>
        </div>
        {updateMutation.isError && <InlineStatus tone="error">{updateMutation.error?.message ?? 'Não foi possível atualizar a estratégia.'}</InlineStatus>}
      </div>
    </div>
  );
}

function MemoryAutomationTab() {
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const triggersQuery = trpc.triggerRouter.queryTriggers.useQuery();
  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({ onSuccess: () => utils.triggerRouter.queryTriggers.invalidate() });
  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({ onSuccess: () => utils.triggerRouter.queryTriggers.invalidate() });
  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({ onSuccess: () => utils.triggerRouter.queryTriggers.invalidate() });

  const memoryAgent = (agentsQuery.data ?? []).find((agent) => agent.name === 'Memory Manager');
  const agentTriggers = useMemo(
    () => (triggersQuery.data ?? []).filter((trigger) => trigger.agentId === memoryAgent?.id),
    [memoryAgent?.id, triggersQuery.data],
  );
  const cronTrigger = agentTriggers.find((trigger) => trigger.type === TriggerType.CRON);
  const eventTriggers = useMemo(
    () =>
      new Map(
        agentTriggers
          .filter((trigger) => EVENT_TRIGGER_TYPES.includes(trigger.type as (typeof EVENT_TRIGGER_TYPES)[number]))
          .map((trigger) => [trigger.type, trigger]),
      ),
    [agentTriggers],
  );

  const [scheduleKind, setScheduleKind] = useState<ScheduleKind>('off');
  const [intervalMinutes, setIntervalMinutes] = useState(360);
  const [dailyTime, setDailyTime] = useState('09:00');
  const [customCron, setCustomCron] = useState('0 */6 * * *');

  useEffect(() => {
    setScheduleKind(inferScheduleKind(cronTrigger?.cronExpression));
    setIntervalMinutes(inferIntervalMinutes(cronTrigger?.cronExpression));
    setDailyTime(inferDailyTime(cronTrigger?.cronExpression));
    setCustomCron(cronTrigger?.cronExpression ?? '0 */6 * * *');
  }, [cronTrigger?.cronExpression]);

  const isBusy = createTrigger.isPending || updateTrigger.isPending || deleteTrigger.isPending;
  const errorMessage = createTrigger.error?.message ?? updateTrigger.error?.message ?? deleteTrigger.error?.message ?? null;

  const toggleEvent = (type: (typeof EVENT_TRIGGER_TYPES)[number]) => {
    if (!memoryAgent) return;
    const existing = eventTriggers.get(type);
    if (existing) {
      deleteTrigger.mutate({ id: existing.id });
      return;
    }
    createTrigger.mutate({
      type,
      name: `Memory Manager: ${EVENT_TRIGGER_LABELS[type]}`,
      agentId: memoryAgent.id,
      isActive: true,
    });
  };

  const saveSchedule = () => {
    if (!memoryAgent) return;
    const cronExpression = scheduleToCron(scheduleKind, intervalMinutes, dailyTime, customCron);
    if (!cronExpression) {
      if (cronTrigger) deleteTrigger.mutate({ id: cronTrigger.id });
      return;
    }
    const name = `Memory Manager: ${describeSchedule(scheduleKind, intervalMinutes, dailyTime, customCron)}`;
    if (cronTrigger) {
      updateTrigger.mutate({ id: cronTrigger.id, type: TriggerType.CRON, name, cronExpression, agentId: memoryAgent.id, isActive: true });
      return;
    }
    createTrigger.mutate({ type: TriggerType.CRON, name, cronExpression, agentId: memoryAgent.id, isActive: true });
  };

  return (
    <div style={listStyle}>
      {agentsQuery.isLoading || triggersQuery.isLoading ? <InlineStatus>Carregando automação do Memory Manager.</InlineStatus> : null}
      {!memoryAgent && !agentsQuery.isLoading && (
        <InlineStatus tone="error">Memory Manager não encontrado. Recrie os agentes de sistema antes de configurar a automação.</InlineStatus>
      )}
      {errorMessage && <InlineStatus tone="error">{errorMessage}</InlineStatus>}
      <div style={rowStyle}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Execução do Memory Manager</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={fieldStyle}>
            <span style={labelStyle}>Eventos</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {EVENT_TRIGGER_TYPES.map((type) => {
                const active = Boolean(eventTriggers.get(type));
                return (
                  <Button key={type} size="sm" variant={active ? 'primary' : 'default'} disabled={isBusy || !memoryAgent} onClick={() => toggleEvent(type)}>
                    {active ? '✓ ' : ''}
                    {EVENT_TRIGGER_LABELS[type]}
                  </Button>
                );
              })}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <label style={fieldStyle}>
              <span style={labelStyle}>Agenda</span>
              <select
                value={scheduleKind}
                disabled={isBusy || !memoryAgent}
                onChange={(event) => setScheduleKind(event.target.value as ScheduleKind)}
                style={inputStyle}
              >
                <option value="off">Sem agenda</option>
                <option value="interval">A cada X tempo</option>
                <option value="daily">Diário</option>
                <option value="cron">Cron</option>
              </select>
            </label>
            {scheduleKind === 'interval' && (
              <label style={fieldStyle}>
                <span style={labelStyle}>Minutos</span>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={intervalMinutes}
                  onChange={(event) => setIntervalMinutes(Number(event.target.value) || 60)}
                  style={inputStyle}
                />
              </label>
            )}
            {scheduleKind === 'daily' && (
              <label style={fieldStyle}>
                <span style={labelStyle}>Horário</span>
                <input type="time" value={dailyTime} onChange={(event) => setDailyTime(event.target.value)} style={inputStyle} />
              </label>
            )}
            {scheduleKind === 'cron' && (
              <label style={fieldStyle}>
                <span style={labelStyle}>Expressão cron</span>
                <input value={customCron} onChange={(event) => setCustomCron(event.target.value)} style={inputStyle} />
              </label>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" variant="primary" disabled={isBusy || !memoryAgent} onClick={saveSchedule}>
              {isBusy ? 'Salvando...' : 'Salvar agenda'}
            </Button>
            <InlineStatus compact>
              {scheduleKind === 'off' ? 'Sem execução recorrente.' : `Cron efetivo: ${scheduleToCron(scheduleKind, intervalMinutes, dailyTime, customCron)}`}
            </InlineStatus>
          </div>
        </div>
      </div>
    </div>
  );
}

function scheduleToCron(kind: ScheduleKind, intervalMinutes: number, dailyTime: string, customCron: string): string | null {
  if (kind === 'off') return null;
  if (kind === 'cron') return customCron.trim() || null;
  if (kind === 'daily') {
    const [hour, minute] = dailyTime.split(':').map((part) => Number.parseInt(part, 10));
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return `${minute} ${hour} * * *`;
  }
  const minutes = Math.max(1, Math.round(intervalMinutes));
  if (minutes < 60) return `*/${minutes} * * * *`;
  return `0 */${Math.max(1, Math.round(minutes / 60))} * * *`;
}

function describeSchedule(kind: ScheduleKind, intervalMinutes: number, dailyTime: string, customCron: string): string {
  if (kind === 'off') return 'Sem agenda fixa';
  if (kind === 'daily') return `Diariamente às ${dailyTime}`;
  if (kind === 'cron') return customCron.trim() || 'Cron customizado';
  if (intervalMinutes < 60) return `A cada ${intervalMinutes} min`;
  return `A cada ${Math.round(intervalMinutes / 60)} h`;
}

function inferScheduleKind(cronExpression?: string | null): ScheduleKind {
  if (!cronExpression) return 'off';
  if (/^\*\/\d+ \* \* \* \*$/.test(cronExpression)) return 'interval';
  if (/^0 \*\/\d+ \* \* \*$/.test(cronExpression)) return 'interval';
  if (/^\d+ \d+ \* \* \*$/.test(cronExpression)) return 'daily';
  return 'cron';
}

function inferIntervalMinutes(cronExpression?: string | null): number {
  const minuteMatch = cronExpression?.match(/^\*\/(\d+) \* \* \* \*$/);
  if (minuteMatch) return Number.parseInt(minuteMatch[1], 10);
  const hourMatch = cronExpression?.match(/^0 \*\/(\d+) \* \* \*$/);
  if (hourMatch) return Number.parseInt(hourMatch[1], 10) * 60;
  return 360;
}

function inferDailyTime(cronExpression?: string | null): string {
  const match = cronExpression?.match(/^(\d+) (\d+) \* \* \*$/);
  if (!match) return '09:00';
  return `${match[2].padStart(2, '0')}:${match[1].padStart(2, '0')}`;
}

function EmptyPrompt({ message }: { message: string }) {
  return (
    <div style={listStyle}>
      <EmptyState icon={Brain} title="Escopo incompleto" description={message} />
    </div>
  );
}
