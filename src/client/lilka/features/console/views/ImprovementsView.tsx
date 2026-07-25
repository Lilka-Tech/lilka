import { Sparkles } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ImprovementExplainerCard } from '@/client/lilka/features/improvements/components/ImprovementExplainerCard';
import { ImprovementTriggerInfoCard } from '@/client/lilka/features/improvements/components/ImprovementTriggerInfoCard';
import {
  improvementCardStyle,
  improvementContentStyle,
  improvementPanelStyle,
  improvementScrollStyle,
} from '@/client/lilka/features/improvements/improvementUiShared';
import { trpc } from '@/client/lilka/service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

const splitStyle: CSSProperties = { flex: 1, display: 'grid', gridTemplateColumns: '320px minmax(0, 1fr)', minHeight: 0, minWidth: 0 };
const railStyle: CSSProperties = {
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};
const railListStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 };
const itemStyle: CSSProperties = {
  width: '100%',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'transparent',
  borderRadius: 8,
  padding: '10px 12px',
  background: 'transparent',
  textAlign: 'left',
  cursor: 'pointer',
  color: 'var(--lk-fg)',
};
const detailScrollStyle: CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' };
const detailContentStyle: CSSProperties = {
  padding: '20px clamp(16px, 4vw, 28px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};
const tabSectionsCss = `
.lk-console-tab-sections > * {
  flex-shrink: 0;
  min-width: 0;
}
`;
const sectionStyle: CSSProperties = { marginBottom: 0 };
const bodyStyle: CSSProperties = { fontSize: 13, lineHeight: 1.55, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
const codeStyle: CSSProperties = {
  margin: 0,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  fontSize: 12,
  lineHeight: 1.45,
  overflowX: 'auto',
  fontFamily: 'var(--lk-ff-mono)',
};

const statGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
  gap: 10,
};

const TARGET_LABELS: Record<ImprovementTargetType, string> = {
  [ImprovementTargetType.AGENT_PROMPT]: 'Prompt de agente',
  [ImprovementTargetType.SKILL]: 'Skill',
  [ImprovementTargetType.AGENCY]: 'Agência',
};

const STATUS_LABELS: Record<ImprovementProposalStatus, string> = {
  [ImprovementProposalStatus.PENDING]: 'Pendente',
  [ImprovementProposalStatus.APPLIED]: 'Aplicada',
  [ImprovementProposalStatus.REJECTED]: 'Rejeitada',
};

type FilterStatus = 'all' | ImprovementProposalStatus;
export type ImprovementViewTab = 'proposals' | 'automation';

const tabs: TopBarTabDef[] = [
  { id: 'proposals', label: 'Propostas' },
  { id: 'automation', label: 'Automação' },
];

export const improvementViewTabs = tabs;

export interface ImprovementsViewProps {
  initialProposalId?: string | null;
  embedded?: boolean;
  activeTab?: ImprovementViewTab;
}

export function ImprovementsView({ initialProposalId = null, embedded = false, activeTab: controlledTab }: ImprovementsViewProps) {
  const [internalTab, setInternalTab] = useState<ImprovementViewTab>(initialProposalId ? 'proposals' : 'proposals');
  const tab = controlledTab ?? internalTab;

  return (
    <section style={improvementPanelStyle} aria-label="Melhorias">
      {!embedded ? (
        <TopBar
          icon="Sparkles"
          title="Melhorias"
          subtitle="Propostas evidence-based do Improvement Manager para prompts, skills e agências."
          tabs={tabs}
          activeTab={tab}
          onTabChange={(id) => setInternalTab(id as ImprovementViewTab)}
        />
      ) : null}
      {tab === 'proposals' ? <ImprovementProposalsTab initialProposalId={initialProposalId} /> : null}
      {tab === 'automation' ? <ImprovementAutomationTab /> : null}
    </section>
  );
}

function ImprovementProposalsTab({ initialProposalId }: { initialProposalId: string | null }) {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(initialProposalId);
  const { data: prefs } = trpc.notificationRouter.getPreferences.useQuery();

  useEffect(() => {
    if (initialProposalId) setSelectedId(initialProposalId);
  }, [initialProposalId]);

  const {
    data: proposals = [],
    isLoading,
    isError,
  } = trpc.improvementRouter.queryProposals.useQuery({
    ...(filter === 'all' ? {} : { status: filter }),
    limit: 100,
  });

  const selected = useMemo(() => proposals.find((item) => item.id === selectedId) ?? null, [proposals, selectedId]);

  const counts = useMemo(() => {
    return {
      pending: proposals.filter((item) => item.status === ImprovementProposalStatus.PENDING).length,
      applied: proposals.filter((item) => item.status === ImprovementProposalStatus.APPLIED).length,
      rejected: proposals.filter((item) => item.status === ImprovementProposalStatus.REJECTED).length,
    };
  }, [proposals]);

  const applyProposal = trpc.improvementRouter.applyProposal.useMutation({
    onSuccess: (result) => {
      utils.improvementRouter.queryProposals.invalidate();
      setSelectedId(result.proposal.id);
    },
  });

  const rejectProposal = trpc.improvementRouter.rejectProposal.useMutation({
    onSuccess: (result) => {
      utils.improvementRouter.queryProposals.invalidate();
      setSelectedId(result.id);
    },
  });

  return (
    <>
      <div style={{ padding: '0 16px 10px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {(['all', ImprovementProposalStatus.PENDING, ImprovementProposalStatus.APPLIED, ImprovementProposalStatus.REJECTED] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            style={{
              border: '1px solid var(--lk-border)',
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: 12,
              cursor: 'pointer',
              background: filter === value ? 'var(--lk-accent-soft)' : 'transparent',
              color: filter === value ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
            }}
          >
            {value === 'all' ? 'Todas' : STATUS_LABELS[value]}
          </button>
        ))}
        <InlineStatus compact style={{ marginLeft: 'auto' }}>
          {prefs?.autoApplyImprovementProposals ? 'Aprovação automática ativa' : counts.pending > 0 ? `${counts.pending} aguardando revisão` : 'Revisão manual'}
        </InlineStatus>
      </div>
      <div style={splitStyle}>
        <aside style={railStyle}>
          <div style={{ padding: '10px 10px 0' }}>
            <div style={statGridStyle}>
              <StatChip label="Pendentes" value={counts.pending} />
              <StatChip label="Aplicadas" value={counts.applied} />
              <StatChip label="Rejeitadas" value={counts.rejected} />
            </div>
          </div>
          <div style={railListStyle}>
            {isLoading ? <InlineStatus>Carregando propostas…</InlineStatus> : null}
            {isError ? <InlineStatus tone="error">Não foi possível carregar propostas.</InlineStatus> : null}
            {!isLoading && proposals.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title="Sem propostas"
                description="A agência Self Improvement roda diariamente. Propostas duráveis aparecem aqui quando o Improvement Manager usa propose_improvement."
                density="inline"
              />
            ) : null}
            {proposals.map((proposal) => {
              const isActive = proposal.id === selectedId;
              return (
                <button
                  key={proposal.id}
                  type="button"
                  onClick={() => setSelectedId(proposal.id)}
                  style={{
                    ...itemStyle,
                    ...(isActive ? { background: 'var(--lk-panel)', borderColor: 'var(--lk-border)' } : {}),
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <Chip>{STATUS_LABELS[proposal.status]}</Chip>
                    <span style={{ fontSize: 10, color: 'var(--lk-fg-3)', marginLeft: 'auto' }}>{TARGET_LABELS[proposal.targetType]}</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 4 }}>{proposal.title}</div>
                  {proposal.targetName ? <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{proposal.targetName}</div> : null}
                </button>
              );
            })}
          </div>
        </aside>
        <div style={detailScrollStyle}>
          {!selected ? (
            <EmptyState
              icon={Sparkles}
              title="Selecione uma proposta"
              description="Escolha uma proposta na lista para revisar evidências, riscos e aplicar ou rejeitar a mudança."
              density="fill"
            />
          ) : (
            <div className="lk-console-tab-sections" style={detailContentStyle}>
              <style>{tabSectionsCss}</style>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <Chip>{STATUS_LABELS[selected.status]}</Chip>
                    <Chip>{TARGET_LABELS[selected.targetType]}</Chip>
                  </div>
                  <h2 style={{ margin: 0, fontSize: 18, color: 'var(--lk-fg)' }}>{selected.title}</h2>
                  {selected.targetName ? <p style={{ margin: '6px 0 0', color: 'var(--lk-fg-2)', fontSize: 13 }}>{selected.targetName}</p> : null}
                </div>
                {selected.status === ImprovementProposalStatus.PENDING ? (
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                    <Button variant="ghost" size="sm" onClick={() => rejectProposal.mutate({ id: selected.id })} disabled={rejectProposal.isPending}>
                      Rejeitar
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => applyProposal.mutate({ id: selected.id })} disabled={applyProposal.isPending}>
                      Aplicar
                    </Button>
                  </div>
                ) : null}
              </div>

              {applyProposal.isError ? <InlineStatus tone="error">Falha ao aplicar: {applyProposal.error.message}</InlineStatus> : null}
              {applyProposal.isSuccess ? <InlineStatus tone="success">{applyProposal.data.applyResult.summary}</InlineStatus> : null}

              <CollapsibleCard defaultExpanded title="Racional" subtitle="Por que esta mudança foi proposta">
                <div style={sectionStyle}>
                  <div style={bodyStyle}>{selected.rationale ?? '—'}</div>
                </div>
              </CollapsibleCard>
              {selected.validationPlan ? (
                <CollapsibleCard defaultExpanded title="Plano de validação" subtitle="Como verificar a mudança">
                  <div style={sectionStyle}>
                    <div style={bodyStyle}>{selected.validationPlan}</div>
                  </div>
                </CollapsibleCard>
              ) : null}
              {selected.riskAssessment ? (
                <CollapsibleCard defaultExpanded title="Riscos" subtitle="Avaliação de impacto">
                  <div style={sectionStyle}>
                    <div style={bodyStyle}>{selected.riskAssessment}</div>
                  </div>
                </CollapsibleCard>
              ) : null}
              <CollapsibleCard defaultExpanded={false} title="Mudança proposta" subtitle="Payload JSON da alteração">
                <div style={sectionStyle}>
                  <pre style={codeStyle}>{JSON.stringify(selected.proposedChange ?? {}, null, 2)}</pre>
                </div>
              </CollapsibleCard>
              {selected.metadata ? (
                <CollapsibleCard defaultExpanded={false} title="Metadados" subtitle="Contexto adicional da proposta">
                  <div style={sectionStyle}>
                    <pre style={codeStyle}>{JSON.stringify(selected.metadata, null, 2)}</pre>
                  </div>
                </CollapsibleCard>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function ImprovementAutomationTab() {
  const utils = trpc.useUtils();
  const { data: prefs, isLoading: prefsLoading } = trpc.notificationRouter.getPreferences.useQuery();
  const updatePreferences = trpc.notificationRouter.updatePreferences.useMutation({
    onSuccess: () => utils.notificationRouter.getPreferences.invalidate(),
  });

  return (
    <div style={improvementScrollStyle}>
      <div className="lk-console-tab-sections" style={improvementContentStyle}>
        <style>{tabSectionsCss}</style>

        <CollapsibleCard defaultExpanded title="Como funciona" subtitle="Improvement Manager e extração de propostas">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <ImprovementExplainerCard />
            <ImprovementTriggerInfoCard />
          </div>
        </CollapsibleCard>

        <CollapsibleCard defaultExpanded title="Aprovação de propostas" subtitle="Notificações e aplicação automática">
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '0 0 14px', lineHeight: 1.5 }}>
            Quando o Improvement Manager usa <code style={{ fontSize: 11 }}>propose_improvement</code>, a mudança fica pendente até você aplicar ou rejeitar na
            aba Propostas. Com aprovação automática, o servidor aplica assim que a proposta é criada.
          </p>

          {prefsLoading ? <InlineStatus>Carregando preferências…</InlineStatus> : null}
          {updatePreferences.isError ? <InlineStatus tone="error">{updatePreferences.error.message}</InlineStatus> : null}

          {prefs ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <PreferenceRow
                label="Notificar propostas na inbox"
                help="Receba um aviso quando uma proposta durável for criada."
                checked={prefs.improvementProposal}
                disabled={updatePreferences.isPending}
                onChange={(checked) => updatePreferences.mutate({ improvementProposal: checked })}
              />
              <PreferenceRow
                label="Aplicar melhorias automaticamente"
                help="Propostas via propose_improvement são aplicadas sem revisão manual. Mudanças diretas em skills ou prompts não passam por esta fila."
                checked={prefs.autoApplyImprovementProposals}
                disabled={updatePreferences.isPending}
                onChange={(checked) => updatePreferences.mutate({ autoApplyImprovementProposals: checked })}
              />
            </div>
          ) : null}
        </CollapsibleCard>

        <CollapsibleCard defaultExpanded={false} title="Fluxo resumido" subtitle="Cron, triggers e revisão manual">
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--lk-fg-2)', lineHeight: 1.55 }}>
            <li>O cron da agência Self Improvement dispara o Improvement Manager (padrão: diariamente às 13:00).</li>
            <li>Edite horário, timezone e pausa na aba Triggers, como qualquer outro disparo cron.</li>
            <li>Improvement Manager lê conversas recentes e analisa gaps em skills, prompts e agências.</li>
            <li>Mudanças fortes podem ser aplicadas direto; as que precisam revisão viram propostas.</li>
            <li>Você revisa na aba Propostas, ou o servidor aplica sozinho se a opção acima estiver ativa.</li>
          </ol>
        </CollapsibleCard>
      </div>
    </div>
  );
}

function StatChip({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ ...improvementCardStyle, padding: '8px 10px', textAlign: 'center' }}>
      <div style={{ fontSize: 10, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)', marginTop: 2 }}>{value}</div>
    </div>
  );
}

function PreferenceRow({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  help: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, paddingTop: 4 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{label}</div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4, lineHeight: 1.45 }}>{help}</div>
      </div>
      <Toggle on={checked} disabled={disabled} onChange={onChange} ariaLabel={label} />
    </div>
  );
}
