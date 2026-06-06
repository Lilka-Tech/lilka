// @ts-nocheck
import { Lightbulb } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { ImprovementPolicyMode } from '@/server/shared/enums/improvements/improvement-policy-mode.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = { padding: '10px 14px', borderRadius: 6, border: '1px solid var(--lk-border)', marginBottom: 6, minWidth: 0 };
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 };
const labelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3 };
const explainerStyle: CSSProperties = {
  padding: '10px 14px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  marginBottom: 10,
  maxWidth: 860,
};
const explainerTitleStyle: CSSProperties = { fontSize: 13, fontWeight: 650, color: 'var(--lk-fg)', marginBottom: 3 };
const explainerTextStyle: CSSProperties = { fontSize: 12, lineHeight: 1.45, color: 'var(--lk-fg-2)', overflowWrap: 'anywhere', textWrap: 'pretty' };
const itemBodyStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.5,
  marginTop: 5,
  overflowWrap: 'anywhere',
  whiteSpace: 'pre-wrap',
  textWrap: 'pretty',
};

type Tab = 'proposals' | 'signals' | 'policies' | 'revisions';

const tabs: TopBarTabDef[] = [
  { id: 'proposals', label: 'Propostas' },
  { id: 'signals', label: 'Sinais' },
  { id: 'policies', label: 'Políticas' },
  { id: 'revisions', label: 'Revisões' },
];

const TARGET_TYPE_LABELS = new Map([
  ['memory', 'Memória'],
  ['agent_prompt', 'Prompt de agente'],
  ['skill_file', 'Arquivo de skill'],
]);

const STATUS_LABELS = new Map([
  ['pending_review', 'Aguardando revisão'],
  ['applied', 'Aplicada'],
  ['rejected', 'Rejeitada'],
]);

function isPendingReview(status: string): boolean {
  return status === 'pending_review' || status === 'pending';
}

export function ImprovementsView() {
  const [tab, setTab] = useState<Tab>('proposals');

  return (
    <section style={rootStyle} aria-label="Improvements">
      <TopBar
        icon="Zap"
        title="Improvements"
        subtitle="Melhorias contínuas sugeridas pela IA."
        tabs={tabs}
        activeTab={tab}
        onTabChange={(id) => setTab(id as Tab)}
      />
      {tab === 'proposals' && <ProposalsTab />}
      {tab === 'signals' && <SignalsTab />}
      {tab === 'policies' && <PoliciesTab />}
      {tab === 'revisions' && <RevisionsTab />}
    </section>
  );
}

function ProposalsTab() {
  const utils = trpc.useUtils();
  const [expandedText, setExpandedText] = useState<Record<string, boolean>>({});
  const proposalsQuery = trpc.improvementRouter.queryProposals.useQuery({});
  const applyMutation = trpc.improvementRouter.applyProposal.useMutation({
    onSuccess: () => {
      void utils.improvementRouter.queryProposals.invalidate();
      void utils.improvementRouter.queryRevisions.invalidate();
    },
  });
  const rejectMutation = trpc.improvementRouter.rejectProposal.useMutation({ onSuccess: () => void utils.improvementRouter.queryProposals.invalidate() });

  const proposals = (proposalsQuery.data ?? []) as Array<{
    id: string;
    title: string;
    rationale: string;
    status: string;
    targetType: string;
    createdAt: string;
  }>;

  return (
    <div style={listStyle}>
      <TabExplainer
        title="Propostas"
        description="Alterações sugeridas pelo Improvement Manager para prompts e skills. Cada proposta mostra o motivo, o alvo e o estado, e pode ser aplicada automaticamente apenas se a política permitir."
      />
      {proposalsQuery.isLoading && <InlineStatus>Carregando propostas pendentes, aplicadas e rejeitadas.</InlineStatus>}
      {proposalsQuery.isError && (
        <InlineStatus tone="error">Não foi possível carregar propostas. Tente atualizar a Console antes de aplicar ou rejeitar melhorias.</InlineStatus>
      )}
      {(applyMutation.isError || rejectMutation.isError) && (
        <InlineStatus tone="error" style={{ marginBottom: 8 }}>
          {applyMutation.error?.message ?? rejectMutation.error?.message ?? 'A ação na proposta falhou.'}
        </InlineStatus>
      )}
      {!proposalsQuery.isLoading && !proposalsQuery.isError && proposals.length === 0 && (
        <EmptyState
          icon={Lightbulb}
          title="Propostas aparecerão após avaliação"
          description="Quando a IA identificar uma melhoria concreta, ela entra aqui para revisão antes de ser aplicada."
        />
      )}
      {proposals.map((p) => (
        <div key={p.id} style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 0 }}>
            <StatusDot status={p.status} />
            <span style={{ fontSize: 13, fontWeight: 600, flex: 1, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.35 }}>{p.title}</span>
            <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)' }}>{STATUS_LABELS.get(p.status) ?? p.status}</span>
            <span style={{ fontSize: 10.5, color: 'var(--lk-accent)', fontWeight: 650 }}>{TARGET_TYPE_LABELS.get(p.targetType) ?? p.targetType}</span>
          </div>
          <ExpandableText
            text={p.rationale}
            expanded={Boolean(expandedText[p.id])}
            onToggle={() => setExpandedText((current) => ({ ...current, [p.id]: !current[p.id] }))}
          />
          {isPendingReview(p.status) && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              <Button size="sm" variant="primary" onClick={() => applyMutation.mutate({ id: p.id })} disabled={applyMutation.isPending}>
                {applyMutation.isPending ? 'Aplicando...' : 'Aplicar proposta'}
              </Button>
              <Button size="sm" onClick={() => rejectMutation.mutate({ id: p.id })} disabled={rejectMutation.isPending}>
                {rejectMutation.isPending ? 'Rejeitando...' : 'Rejeitar proposta'}
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function SignalsTab() {
  const [expandedText, setExpandedText] = useState<Record<string, boolean>>({});
  const signalsQuery = trpc.improvementRouter.querySignals.useQuery({});
  const signals = (signalsQuery.data ?? []) as Array<{ id: string; type: string; content: string; source?: string | null; createdAt: string }>;

  return (
    <div style={listStyle}>
      <TabExplainer
        title="Sinais"
        description="Observações brutas coletadas em conversas, execuções e logs. Sinais não mudam nada sozinhos, eles alimentam futuras propostas quando apontam para um ajuste concreto."
      />
      {signalsQuery.isLoading && <InlineStatus>Carregando sinais coletados em conversas e execuções.</InlineStatus>}
      {signalsQuery.isError && <InlineStatus tone="error">Não foi possível carregar sinais. As propostas existentes não foram alteradas.</InlineStatus>}
      {signals.length === 0 && !signalsQuery.isLoading && !signalsQuery.isError && (
        <EmptyState
          icon={Lightbulb}
          title="Sinais serão coletados automaticamente"
          description="Conversas e execuções podem gerar sinais. Eles ficam aqui como matéria-prima para futuras propostas."
        />
      )}
      {signals.map((s) => (
        <div key={s.id} style={rowStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, fontFamily: 'var(--lk-ff-mono)', color: 'var(--lk-accent)', fontWeight: 600, overflowWrap: 'anywhere' }}>
              {s.type}
            </span>
            {s.source && <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>{s.source}</span>}
          </div>
          <ExpandableText
            text={s.content}
            expanded={Boolean(expandedText[s.id])}
            onToggle={() => setExpandedText((current) => ({ ...current, [s.id]: !current[s.id] }))}
          />
        </div>
      ))}
    </div>
  );
}

function ExpandableText({ text, expanded, onToggle }: { text: string; expanded: boolean; onToggle: () => void }) {
  const shouldCollapse = text.length > 320 || text.split('\n').length > 5;
  return (
    <div>
      <div style={{ ...itemBodyStyle, maxHeight: shouldCollapse && !expanded ? 112 : undefined, overflow: shouldCollapse && !expanded ? 'hidden' : undefined }}>
        {text}
      </div>
      {shouldCollapse && (
        <Button size="sm" onClick={onToggle} style={{ marginTop: 6 }}>
          {expanded ? 'Recolher texto' : 'Mostrar texto completo'}
        </Button>
      )}
    </div>
  );
}

function PoliciesTab() {
  const utils = trpc.useUtils();
  const policiesQuery = trpc.improvementRouter.queryPolicies.useQuery({});
  const updatePolicy = trpc.improvementRouter.updatePolicy.useMutation({
    onSuccess: () => void utils.improvementRouter.queryPolicies.invalidate(),
  });
  const policies = (policiesQuery.data ?? []) as Array<{
    id: string;
    scopeType: string;
    scopeId?: string | null;
    mode: string;
    inactivityTimeoutMinutes: number | null;
    evaluationCronExpression?: string | null;
    evaluationEnabled?: boolean;
  }>;
  const globalPolicy = policies.find((policy) => policy.scopeType === MemoryScopeType.USER && !policy.scopeId) ?? policies[0];
  const [enabled, setEnabled] = useState(true);
  const [mode, setMode] = useState(ImprovementPolicyMode.REQUEST_REVIEW);
  const [timeoutMinutes, setTimeoutMinutes] = useState(10);
  const [scheduleKind, setScheduleKind] = useState<'interval' | 'daily' | 'cron'>('interval');
  const [intervalMinutes, setIntervalMinutes] = useState(120);
  const [dailyTime, setDailyTime] = useState('09:00');
  const [customCron, setCustomCron] = useState('*/120 * * * *');

  useEffect(() => {
    setEnabled(globalPolicy?.evaluationEnabled ?? true);
    setMode((globalPolicy?.mode as ImprovementPolicyMode) ?? ImprovementPolicyMode.REQUEST_REVIEW);
    setTimeoutMinutes(globalPolicy?.inactivityTimeoutMinutes ?? 10);
    setScheduleKind(inferScheduleKind(globalPolicy?.evaluationCronExpression));
    setIntervalMinutes(inferIntervalMinutes(globalPolicy?.evaluationCronExpression));
    setDailyTime(inferDailyTime(globalPolicy?.evaluationCronExpression));
    setCustomCron(globalPolicy?.evaluationCronExpression ?? '*/120 * * * *');
  }, [globalPolicy?.evaluationEnabled, globalPolicy?.mode, globalPolicy?.inactivityTimeoutMinutes, globalPolicy?.evaluationCronExpression]);

  const cronExpression = scheduleToCron(scheduleKind, intervalMinutes, dailyTime, customCron);
  const handleSave = () => {
    updatePolicy.mutate({
      scopeType: MemoryScopeType.USER,
      scopeId: null,
      mode,
      inactivityTimeoutMinutes: timeoutMinutes,
      evaluationEnabled: enabled,
      evaluationCronExpression: cronExpression,
    });
  };

  return (
    <div style={listStyle}>
      <TabExplainer
        title="Políticas"
        description="Regras que definem quando o Improvement Manager roda e se uma proposta precisa de revisão antes de ser aplicada. Esta configuração controla a janela de execução e o modo automático."
      />
      {policiesQuery.isLoading && <InlineStatus>Carregando políticas de melhoria e limites de inatividade.</InlineStatus>}
      {policiesQuery.isError && (
        <InlineStatus tone="error">Não foi possível carregar políticas. Revise o serviço local antes de ajustar a automação.</InlineStatus>
      )}
      {updatePolicy.isError && <InlineStatus tone="error">{updatePolicy.error?.message ?? 'Não foi possível salvar a política.'}</InlineStatus>}
      <div style={rowStyle}>
        <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 10 }}>Execução automática</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <label style={fieldStyle}>
            <span style={labelStyle}>Modo</span>
            <select value={mode} onChange={(event) => setMode(event.target.value as ImprovementPolicyMode)} style={inputStyle}>
              <option value={ImprovementPolicyMode.REQUEST_REVIEW}>Pedir revisão</option>
              <option value={ImprovementPolicyMode.AUTO}>Aplicar automaticamente</option>
            </select>
          </label>
          <label style={fieldStyle}>
            <span style={labelStyle}>Inatividade da conversa</span>
            <input type="number" min={1} value={timeoutMinutes} onChange={(event) => setTimeoutMinutes(Number(event.target.value) || 10)} style={inputStyle} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--lk-fg-3)', paddingTop: 22 }}>
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            Rodar avaliação automática
          </label>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginTop: 10 }}>
          <label style={fieldStyle}>
            <span style={labelStyle}>Janela</span>
            <select value={scheduleKind} onChange={(event) => setScheduleKind(event.target.value as 'interval' | 'daily' | 'cron')} style={inputStyle}>
              <option value="interval">A cada X minutos</option>
              <option value="daily">Diário no horário</option>
              <option value="cron">Cron customizado</option>
            </select>
          </label>
          {scheduleKind === 'interval' && (
            <label style={fieldStyle}>
              <span style={labelStyle}>Minutos</span>
              <input
                type="number"
                min={1}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <Button size="sm" variant="primary" onClick={handleSave} disabled={updatePolicy.isPending || !cronExpression}>
            {updatePolicy.isPending ? 'Salvando...' : 'Salvar janela'}
          </Button>
          <InlineStatus compact>Cron efetivo: {enabled ? cronExpression : 'desativado'}</InlineStatus>
        </div>
      </div>
      {policies.map((p) => (
        <div key={p.id} style={{ ...rowStyle, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{p.scopeType}</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
              Modo: <strong>{p.mode}</strong>
              {p.inactivityTimeoutMinutes != null && ` · Timeout: ${p.inactivityTimeoutMinutes}min`}
              {p.evaluationCronExpression && ` · Janela: ${p.evaluationCronExpression}`}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function scheduleToCron(kind: 'interval' | 'daily' | 'cron', intervalMinutes: number, dailyTime: string, customCron: string): string {
  if (kind === 'interval') {
    if (intervalMinutes < 60) return `*/${Math.max(1, intervalMinutes)} * * * *`;
    const hours = Math.max(1, Math.round(intervalMinutes / 60));
    return `0 */${hours} * * *`;
  }
  if (kind === 'daily') {
    const [hour = '9', minute = '0'] = dailyTime.split(':');
    return `${Number(minute)} ${Number(hour)} * * *`;
  }
  return customCron.trim();
}

function inferScheduleKind(cronExpression?: string | null): 'interval' | 'daily' | 'cron' {
  if (/^\*\/\d+ \* \* \* \*$/.test(cronExpression ?? '')) return 'interval';
  if (/^0 \*\/\d+ \* \* \*$/.test(cronExpression ?? '')) return 'interval';
  if (/^\d+ \d+ \* \* \*$/.test(cronExpression ?? '')) return 'daily';
  return 'cron';
}

function inferIntervalMinutes(cronExpression?: string | null): number {
  const minuteMatch = cronExpression?.match(/^\*\/(\d+) \* \* \* \*$/);
  if (minuteMatch) return Number(minuteMatch[1]);
  const hourMatch = cronExpression?.match(/^0 \*\/(\d+) \* \* \*$/);
  if (hourMatch) return Number(hourMatch[1]) * 60;
  return 120;
}

function inferDailyTime(cronExpression?: string | null): string {
  const match = cronExpression?.match(/^(\d+) (\d+) \* \* \*$/);
  if (!match) return '09:00';
  return `${match[2].padStart(2, '0')}:${match[1].padStart(2, '0')}`;
}

function RevisionsTab() {
  const revisionsQuery = trpc.improvementRouter.queryRevisions.useQuery({});
  const revisions = (revisionsQuery.data ?? []) as Array<{ id: string; targetType: string; appliedBy: string; createdAt: string; proposalId?: string | null }>;

  return (
    <div style={listStyle}>
      <TabExplainer
        title="Revisões"
        description="Histórico das propostas que já foram aplicadas. Use esta aba para conferir qual alvo foi alterado, quem aplicou e de qual proposta a revisão veio."
      />
      {revisionsQuery.isLoading && <InlineStatus>Carregando revisões aplicadas a partir de propostas.</InlineStatus>}
      {revisionsQuery.isError && (
        <InlineStatus tone="error">Não foi possível carregar revisões. O histórico de propostas aplicadas pode estar incompleto.</InlineStatus>
      )}
      {revisions.length === 0 && !revisionsQuery.isLoading && !revisionsQuery.isError && (
        <EmptyState
          icon={Lightbulb}
          title="Revisões surgem após aplicar propostas"
          description="Aplique uma proposta para registrar quem aplicou, o alvo revisado e o vínculo com a proposta original."
        />
      )}
      {revisions.map((r) => (
        <div key={r.id} style={{ ...rowStyle, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, fontFamily: 'var(--lk-ff-mono)' }}>{r.targetType}</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-4)', marginTop: 2 }}>Aplicado por: {r.appliedBy}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function TabExplainer({ title, description }: { title: string; description: string }) {
  return (
    <div style={explainerStyle}>
      <div style={explainerTitleStyle}>{title}</div>
      <div style={explainerTextStyle}>{description}</div>
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  const color = isPendingReview(status) ? 'var(--lk-run)' : status === 'applied' ? 'var(--lk-ok)' : 'var(--lk-err)';
  return <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />;
}
