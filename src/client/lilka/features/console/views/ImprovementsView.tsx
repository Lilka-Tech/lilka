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
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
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
const proposalDetailGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: 8,
  marginTop: 10,
};
const proposalMetaStyle: CSSProperties = {
  minWidth: 0,
  padding: '7px 9px',
  borderRadius: 6,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg-2)',
};
const proposalMetaLabelStyle: CSSProperties = { fontSize: 10.5, color: 'var(--lk-fg-4)', fontWeight: 650, marginBottom: 3 };
const proposalMetaValueStyle: CSSProperties = { fontSize: 11.5, color: 'var(--lk-fg-2)', lineHeight: 1.35, overflowWrap: 'anywhere' };
const proposalSectionStyle: CSSProperties = { marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--lk-divider)', minWidth: 0 };
const proposalSectionTitleStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg)', fontWeight: 700, marginBottom: 5 };
const proposalListStyle: CSSProperties = { margin: 0, paddingLeft: 18, color: 'var(--lk-fg-2)', fontSize: 12, lineHeight: 1.45 };
const proposalCodeStyle: CSSProperties = {
  margin: 0,
  padding: '9px 10px',
  borderRadius: 6,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11,
  lineHeight: 1.45,
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
};
const sideBySideGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 8,
};
const sideBySidePanelStyle: CSSProperties = {
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};
const sideBySideLabelStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-4)',
  fontWeight: 650,
  textTransform: 'uppercase',
  letterSpacing: 0.3,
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
  ['agency', 'Agência'],
  ['skill', 'Skill'],
  ['skill_file', 'Arquivo de skill'],
]);

const POLICY_TARGETS = [
  {
    targetType: ImprovementTargetType.AGENT_PROMPT,
    title: 'Prompts',
    description: 'System prompts de agentes e do próprio Improvement Manager.',
  },
  {
    targetType: ImprovementTargetType.SKILL,
    title: 'Skills',
    description: 'Novas skills e arquivos de skills existentes.',
  },
  {
    targetType: ImprovementTargetType.AGENCY,
    title: 'Agências',
    description: 'Fluxos, steps, handoffs e rotas dinâmicas de agências existentes.',
  },
];

const STATUS_LABELS = new Map([
  ['pending_review', 'Aguardando revisão'],
  ['applied', 'Aplicada'],
  ['rejected', 'Rejeitada'],
]);

type ProposalViewModel = {
  id: string;
  title: string;
  rationale: string;
  status: string;
  targetType: string;
  targetId?: string | null;
  targetField?: string | null;
  proposedChange?: Record<string, unknown> | null;
  signalId?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
};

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
  const [expandedPayload, setExpandedPayload] = useState<Record<string, boolean>>({});
  const proposalsQuery = trpc.improvementRouter.queryProposals.useQuery({});
  const applyMutation = trpc.improvementRouter.applyProposal.useMutation({
    onSuccess: () => {
      void utils.improvementRouter.queryProposals.invalidate();
      void utils.improvementRouter.queryRevisions.invalidate();
    },
  });
  const rejectMutation = trpc.improvementRouter.rejectProposal.useMutation({ onSuccess: () => void utils.improvementRouter.queryProposals.invalidate() });

  const proposals = (proposalsQuery.data ?? []) as ProposalViewModel[];

  return (
    <div style={listStyle}>
      <TabExplainer
        title="Propostas"
        description="Alterações sugeridas pelo Improvement Manager para prompts, skills e fluxos de agências. Cada proposta mostra o motivo, o alvo e o estado, e pode ser aplicada automaticamente apenas se a política do alvo permitir."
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
      {proposals.map((p) => {
        const details = getProposalDetails(p);
        return (
          <div key={p.id} style={rowStyle}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 0 }}>
              <StatusDot status={p.status} />
              <span style={{ fontSize: 13, fontWeight: 600, flex: 1, minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.35 }}>{p.title}</span>
              <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)' }}>{STATUS_LABELS.get(p.status) ?? p.status}</span>
              <span style={{ fontSize: 10.5, color: 'var(--lk-accent)', fontWeight: 650 }}>{TARGET_TYPE_LABELS.get(p.targetType) ?? p.targetType}</span>
            </div>
            <div style={proposalDetailGridStyle}>
              <ProposalMeta label="Alvo" value={details.targetLabel} mono />
              <ProposalMeta label="Campo" value={details.targetField} mono />
              <ProposalMeta label="Origem" value={details.originLabel} />
              <ProposalMeta label="Aplicação" value={details.applicationLabel} />
            </div>
            <ProposalTextSection title="Mudança proposta" text={details.changeSummary} />
            <ProposalListSection title="Edições" items={details.editPlan} />
            <ProposalListSection title="Evidências" items={details.evidence} />
            <ProposalListSection title="Validação" items={details.validationPlan} />
            <ProposalListSection title="Riscos" items={details.riskNotes} />
            <ProposalTextSection title="Resultado esperado" text={details.expectedOutcome} />
            {details.hasApplyContent ? (
              <ProposalSideBySideSection
                title={details.contentTitle}
                beforeContent={details.previousContent}
                afterContent={details.applyContent}
                expanded={Boolean(expandedPayload[p.id])}
                onToggle={() => setExpandedPayload((current) => ({ ...current, [p.id]: !current[p.id] }))}
              />
            ) : (
              <ProposalCodeSection
                title={details.contentTitle}
                text={details.applyContent}
                expanded={Boolean(expandedPayload[p.id])}
                onToggle={() => setExpandedPayload((current) => ({ ...current, [p.id]: !current[p.id] }))}
              />
            )}
            {isPendingReview(p.status) && !details.hasApplyContent && (
              <InlineStatus tone="error" style={{ marginTop: 10 }}>
                Esta proposta não contém {details.targetField} aplicável. Rejeite ou gere uma nova proposta com payload completo.
              </InlineStatus>
            )}
            <div style={proposalSectionStyle}>
              <div style={proposalSectionTitleStyle}>Justificativa</div>
              <ExpandableText
                text={p.rationale}
                expanded={Boolean(expandedText[p.id])}
                onToggle={() => setExpandedText((current) => ({ ...current, [p.id]: !current[p.id] }))}
              />
            </div>
            {isPendingReview(p.status) && (
              <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => applyMutation.mutate({ id: p.id })}
                  disabled={applyMutation.isPending || !details.hasApplyContent}
                >
                  {applyMutation.isPending ? 'Aplicando...' : 'Aplicar proposta'}
                </Button>
                <Button size="sm" onClick={() => rejectMutation.mutate({ id: p.id })} disabled={rejectMutation.isPending}>
                  {rejectMutation.isPending ? 'Rejeitando...' : 'Rejeitar proposta'}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ProposalMeta({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={proposalMetaStyle}>
      <div style={proposalMetaLabelStyle}>{label}</div>
      <div style={{ ...proposalMetaValueStyle, fontFamily: mono ? 'var(--lk-ff-mono)' : undefined }}>{value}</div>
    </div>
  );
}

function ProposalTextSection({ title, text }: { title: string; text?: string | null }) {
  if (!text) return null;
  return (
    <div style={proposalSectionStyle}>
      <div style={proposalSectionTitleStyle}>{title}</div>
      <div style={{ ...itemBodyStyle, color: 'var(--lk-fg-2)', marginTop: 0 }}>{text}</div>
    </div>
  );
}

function ProposalListSection({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div style={proposalSectionStyle}>
      <div style={proposalSectionTitleStyle}>{title}</div>
      <ul style={proposalListStyle}>
        {items.map((item) => (
          <li key={`${title}-${item}`} style={{ marginBottom: 4, overflowWrap: 'anywhere' }}>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProposalCodeSection({ title, text, expanded, onToggle }: { title: string; text: string; expanded: boolean; onToggle: () => void }) {
  if (!text.trim()) return null;
  const shouldCollapse = text.length > 1400 || text.split('\n').length > 20;
  return (
    <div style={proposalSectionStyle}>
      <div style={proposalSectionTitleStyle}>{title}</div>
      <pre style={{ ...proposalCodeStyle, maxHeight: shouldCollapse && !expanded ? 260 : undefined }}>{text}</pre>
      {shouldCollapse && (
        <Button size="sm" onClick={onToggle} style={{ marginTop: 6 }}>
          {expanded ? 'Recolher conteúdo' : 'Mostrar conteúdo completo'}
        </Button>
      )}
    </div>
  );
}

function ProposalSideBySideSection({
  title,
  beforeContent,
  afterContent,
  expanded,
  onToggle,
}: {
  title: string;
  beforeContent?: string | null;
  afterContent: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  if (!afterContent.trim()) return null;

  const hasBefore = Boolean(beforeContent?.trim());
  const combinedLength = (beforeContent?.length ?? 0) + afterContent.length;
  const combinedLines = (beforeContent?.split('\n').length ?? 0) + afterContent.split('\n').length;
  const shouldCollapse = combinedLength > 1400 || combinedLines > 20;
  const maxHeight = shouldCollapse && !expanded ? 260 : undefined;

  return (
    <div style={proposalSectionStyle}>
      <div style={proposalSectionTitleStyle}>{title}</div>
      <div style={{ ...sideBySideGridStyle, gridTemplateColumns: hasBefore ? 'repeat(auto-fit, minmax(280px, 1fr))' : '1fr' }}>
        {hasBefore && (
          <div style={sideBySidePanelStyle}>
            <div style={sideBySideLabelStyle}>Antes</div>
            <pre style={{ ...proposalCodeStyle, maxHeight }}>{beforeContent}</pre>
          </div>
        )}
        <div style={sideBySidePanelStyle}>
          <div style={sideBySideLabelStyle}>Depois</div>
          <pre style={{ ...proposalCodeStyle, maxHeight }}>{afterContent}</pre>
        </div>
      </div>
      {shouldCollapse && (
        <Button size="sm" onClick={onToggle} style={{ marginTop: 6 }}>
          {expanded ? 'Recolher conteúdo' : 'Mostrar conteúdo completo'}
        </Button>
      )}
    </div>
  );
}

function getProposalDetails(proposal: ProposalViewModel) {
  const change = asRecord(proposal.proposedChange) ?? {};
  const target = asRecord(change.target) ?? {};
  const targetId = asText(target.id) ?? proposal.targetId ?? (proposal.targetType === 'skill' ? 'novo registro' : 'sem targetId');
  const targetName = asText(target.name) ?? (proposal.targetType === 'skill' ? asText(change.name) : null);
  const targetPath = asText(target.path) ?? asText(target.filePath) ?? (proposal.targetType === 'skill' ? formatSkillFilePaths(change.files) : null);
  const targetField = proposal.targetField ?? asText(target.field) ?? defaultTargetField(proposal.targetType);
  const targetKind = TARGET_TYPE_LABELS.get(proposal.targetType) ?? proposal.targetType;
  const targetLabel = [targetKind, targetName, targetPath, targetId].filter(Boolean).join(' · ');
  const applyContent = proposalApplyContent(proposal.targetType, change);
  const hasApplyContent = hasProposalApplyContent(proposal.targetType, change, applyContent);
  const previousContent = proposalPreviousContent(proposal.targetType, change);

  return {
    targetLabel,
    targetField,
    originLabel: originLabel(proposal),
    applicationLabel: proposal.status === 'applied' ? 'Já aplicada' : isPendingReview(proposal.status) ? 'Aguardando decisão' : 'Não será aplicada',
    changeSummary: asText(change.changeSummary) ?? fallbackChangeSummary(proposal, applyContent),
    evidence: normalizeProposalItems(change.evidence, formatEvidenceItem),
    editPlan: normalizeProposalItems(change.editPlan, formatEditPlanItem),
    validationPlan: normalizeProposalItems(change.validationPlan, formatPlainItem),
    riskNotes: normalizeProposalItems(change.riskNotes, formatPlainItem),
    expectedOutcome: asText(change.expectedOutcome),
    contentTitle: hasApplyContent ? proposalContentTitle(proposal.targetType) : 'Payload bruto',
    hasApplyContent,
    previousContent,
    applyContent: applyContent || formatJson(proposal.proposedChange ?? {}),
  };
}

function originLabel(proposal: ProposalViewModel): string {
  const metadata = asRecord(proposal.metadata);
  const generatedBy = asText(metadata?.generatedBy);
  const harnessVersion = asText(metadata?.harnessVersion);
  if (generatedBy && harnessVersion) return `${generatedBy} (${harnessVersion})`;
  if (generatedBy) return generatedBy;
  return proposal.signalId ? `Sinal ${proposal.signalId}` : 'Manual ou legado';
}

function fallbackChangeSummary(proposal: ProposalViewModel, applyContent: string): string {
  if (applyContent.trim()) {
    if (proposal.targetType === 'agent_prompt') return 'Substitui o systemPrompt completo do agente pelo conteúdo proposto abaixo.';
    if (proposal.targetType === 'agency') return 'Substitui a definição de fluxo da agência pelos steps propostos abaixo.';
    if (proposal.targetType === 'skill') return 'Cria uma nova skill com os arquivos propostos abaixo.';
    return 'Substitui o conteúdo completo do arquivo de skill pelo conteúdo proposto abaixo.';
  }
  return 'Payload antigo sem resumo estruturado. Revise o JSON antes de aplicar.';
}

function defaultTargetField(targetType: string): string {
  return targetType === 'agent_prompt'
    ? 'systemPrompt'
    : targetType === 'agency'
      ? 'steps'
      : targetType === 'skill'
        ? 'files'
        : targetType === 'skill_file'
          ? 'content'
          : 'desconhecido';
}

function proposalApplyContent(targetType: string, change: Record<string, unknown>): string {
  if (targetType === 'agent_prompt') return asText(change.systemPrompt) ?? '';
  if (targetType === 'agency') return formatAgencyProposalContent(change);
  if (targetType === 'skill') return formatSkillProposalContent(change);
  return asText(change.content) ?? '';
}

function proposalPreviousContent(targetType: string, change: Record<string, unknown>): string | null {
  if (targetType === 'agent_prompt') return asText(change.previousSystemPrompt);
  if (targetType === 'agency') return formatAgencyPreviousContent(change.previousAgency);
  if (targetType === 'skill_file') return asText(change.previousContent);
  return null;
}

function hasProposalApplyContent(targetType: string, change: Record<string, unknown>, applyContent: string): boolean {
  if (targetType === 'agency') return Array.isArray(change.steps) && change.steps.length > 0 && applyContent.trim().length > 0;
  if (targetType === 'skill') return Array.isArray(change.files) && change.files.length > 0 && applyContent.trim().length > 0;
  return applyContent.trim().length > 0;
}

function proposalContentTitle(targetType: string): string {
  if (targetType === 'agent_prompt') return 'System prompt';
  if (targetType === 'agency') return 'Fluxo de agência';
  if (targetType === 'skill') return 'Skill proposta';
  return 'Conteúdo de arquivo';
}

function formatSkillFilePaths(value: unknown): string | null {
  const files = normalizeSkillFiles(value);
  if (files.length === 0) return null;
  return files.map((file) => file.path).join(', ');
}

function formatSkillProposalContent(change: Record<string, unknown>): string {
  const parts: string[] = [];
  const name = asText(change.name);
  const description = asText(change.description);
  if (name) parts.push(`name: ${name}`);
  if (description) parts.push(`description: ${description}`);
  for (const file of normalizeSkillFiles(change.files)) {
    parts.push(`--- ${file.path} ---\n${file.content}`);
  }
  return parts.join('\n\n');
}

function formatAgencyProposalContent(change: Record<string, unknown>): string {
  const parts: string[] = [];
  const name = asText(change.name);
  const description = asText(change.description);
  if (name) parts.push(`name: ${name}`);
  if (description) parts.push(`description: ${description}`);
  const steps = normalizeAgencySteps(change.steps);
  if (steps.length) {
    parts.push(
      steps
        .map((step) =>
          [
            `${step.order}. ${step.name}`,
            step.description ? `description: ${step.description}` : null,
            step.agentId ? `agentId: ${step.agentId}` : null,
            step.subAgencyId ? `subAgencyId: ${step.subAgencyId}` : null,
            step.parentId ? `parentId: ${step.parentId}` : step.parentKey ? `parentKey: ${step.parentKey}` : null,
            step.allowedNextStepIds?.length
              ? `allowedNextStepIds: ${step.allowedNextStepIds.join(', ')}`
              : step.allowedNextStepKeys?.length
                ? `allowedNextStepKeys: ${step.allowedNextStepKeys.join(', ')}`
                : null,
            step.maxRetries != null ? `maxRetries: ${step.maxRetries}` : null,
          ]
            .filter(Boolean)
            .join('\n'),
        )
        .join('\n\n'),
    );
  }
  return parts.join('\n\n');
}

function formatAgencyPreviousContent(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  return formatAgencyProposalContent({ name: record.name, description: record.description, steps: record.steps });
}

function formatEvidenceItem(item: unknown): string {
  const record = asRecord(item);
  if (!record) return formatPlainItem(item);
  const source = asText(record.source);
  const excerpt = asText(record.excerpt);
  const interpretation = asText(record.interpretation);
  return [source ? `[${source}]` : null, excerpt, interpretation].filter(Boolean).join(' | ') || formatJson(record);
}

function formatEditPlanItem(item: unknown): string {
  const record = asRecord(item);
  if (!record) return formatPlainItem(item);
  const operation = asText(record.operation);
  const path = asText(record.path);
  const before = asText(record.before);
  const after = asText(record.after);
  const beforeAfter = before || after ? `${before ? `antes: ${before}` : ''}${before && after ? ' -> ' : ''}${after ? `depois: ${after}` : ''}` : null;
  return [operation, path, beforeAfter].filter(Boolean).join(' · ') || formatJson(record);
}

function formatPlainItem(item: unknown): string {
  if (typeof item === 'string') return item;
  return formatJson(item);
}

function normalizeProposalItems(value: unknown, formatter: (item: unknown) => string): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(formatter).filter((item) => item.trim().length > 0);
}

function normalizeSkillFiles(value: unknown): Array<{ path: string; content: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const record = asRecord(item);
    if (!record) return [];
    const path = asText(record.path);
    const content = typeof record.content === 'string' ? record.content : null;
    if (!path || content == null) return [];
    return [{ path, content }];
  });
}

function normalizeAgencySteps(
  value: unknown,
): Array<Record<string, unknown> & { name: string; order: number; allowedNextStepIds?: string[]; allowedNextStepKeys?: string[] }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    const record = asRecord(item);
    const name = asText(record?.name);
    if (!record || !name) return [];

    const allowedNextStepIds = Array.isArray(record.allowedNextStepIds) ? record.allowedNextStepIds.map(String) : undefined;
    const allowedNextStepKeys = Array.isArray(record.allowedNextStepKeys) ? record.allowedNextStepKeys.map(String) : undefined;

    return [
      {
        ...record,
        name,
        order: typeof record.order === 'number' ? record.order : index,
        allowedNextStepIds,
        allowedNextStepKeys,
      },
    ];
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function formatJson(value: unknown): string {
  try {
    const json = JSON.stringify(value, null, 2);
    return typeof json === 'string' ? json : String(value);
  } catch {
    return String(value);
  }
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
    targetType?: string | null;
    mode: string;
    inactivityTimeoutMinutes: number | null;
    evaluationEnabled?: boolean;
  }>;
  const policyByTarget = new Map(
    policies
      .filter((policy) => policy.scopeType === MemoryScopeType.USER && !policy.scopeId)
      .map((policy) => [policy.targetType ?? ImprovementTargetType.AGENT_PROMPT, policy]),
  );
  const schedulePolicy = policyByTarget.get(ImprovementTargetType.AGENT_PROMPT) ?? policies[0];
  const agentPromptMode = (policyByTarget.get(ImprovementTargetType.AGENT_PROMPT)?.mode as ImprovementPolicyMode) ?? ImprovementPolicyMode.REQUEST_REVIEW;
  const skillMode = (policyByTarget.get(ImprovementTargetType.SKILL)?.mode as ImprovementPolicyMode) ?? ImprovementPolicyMode.REQUEST_REVIEW;
  const agencyMode = (policyByTarget.get(ImprovementTargetType.AGENCY)?.mode as ImprovementPolicyMode) ?? ImprovementPolicyMode.REQUEST_REVIEW;
  const [enabled, setEnabled] = useState(true);
  const [modes, setModes] = useState<Record<string, ImprovementPolicyMode>>({
    [ImprovementTargetType.AGENT_PROMPT]: ImprovementPolicyMode.REQUEST_REVIEW,
    [ImprovementTargetType.SKILL]: ImprovementPolicyMode.REQUEST_REVIEW,
    [ImprovementTargetType.AGENCY]: ImprovementPolicyMode.REQUEST_REVIEW,
  });
  const [timeoutMinutes, setTimeoutMinutes] = useState(10);

  useEffect(() => {
    setEnabled(schedulePolicy?.evaluationEnabled ?? true);
    setTimeoutMinutes(schedulePolicy?.inactivityTimeoutMinutes ?? 10);
    setModes({
      [ImprovementTargetType.AGENT_PROMPT]: agentPromptMode,
      [ImprovementTargetType.SKILL]: skillMode,
      [ImprovementTargetType.AGENCY]: agencyMode,
    });
  }, [schedulePolicy?.evaluationEnabled, schedulePolicy?.inactivityTimeoutMinutes, agentPromptMode, skillMode, agencyMode]);

  const policyPayload = (targetType: ImprovementTargetType) => ({
    scopeType: MemoryScopeType.USER,
    scopeId: null,
    targetType: targetType as any,
    mode: modes[targetType] ?? ImprovementPolicyMode.REQUEST_REVIEW,
    inactivityTimeoutMinutes: timeoutMinutes,
    evaluationEnabled: enabled,
  });
  const handleSaveTarget = (targetType: ImprovementTargetType) => {
    updatePolicy.mutate(policyPayload(targetType));
  };
  const handleSaveAll = async () => {
    for (const target of POLICY_TARGETS) {
      await updatePolicy.mutateAsync(policyPayload(target.targetType));
    }
  };

  return (
    <div style={listStyle}>
      <TabExplainer
        title="Políticas"
        description="Regras que definem quando o Improvement Manager roda e se uma proposta precisa de revisão antes de ser aplicada. O modo automático é independente para prompts, skills e agências."
      />
      {policiesQuery.isLoading && <InlineStatus>Carregando políticas de melhoria e limites de inatividade.</InlineStatus>}
      {policiesQuery.isError && (
        <InlineStatus tone="error">Não foi possível carregar políticas. Revise o serviço local antes de ajustar a automação.</InlineStatus>
      )}
      {updatePolicy.isError && <InlineStatus tone="error">{updatePolicy.error?.message ?? 'Não foi possível salvar a política.'}</InlineStatus>}
      <div style={rowStyle}>
        <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 10 }}>Aplicação automática por alvo</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          {POLICY_TARGETS.map((target) => (
            <div key={target.targetType} style={{ ...proposalMetaStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 650 }}>{target.title}</div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.35, marginTop: 2 }}>{target.description}</div>
              </div>
              <label style={fieldStyle}>
                <span style={labelStyle}>Modo</span>
                <select
                  value={modes[target.targetType] ?? ImprovementPolicyMode.REQUEST_REVIEW}
                  onChange={(event) => setModes((current) => ({ ...current, [target.targetType]: event.target.value as ImprovementPolicyMode }))}
                  style={inputStyle}
                >
                  <option value={ImprovementPolicyMode.REQUEST_REVIEW}>Pedir revisão</option>
                  <option value={ImprovementPolicyMode.AUTO}>Aplicar automaticamente</option>
                </select>
              </label>
              <Button size="sm" onClick={() => handleSaveTarget(target.targetType)} disabled={updatePolicy.isPending}>
                {updatePolicy.isPending ? 'Salvando...' : 'Salvar alvo'}
              </Button>
            </div>
          ))}
        </div>
      </div>
      <div style={rowStyle}>
        <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 10 }}>Janela de avaliação</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <label style={fieldStyle}>
            <span style={labelStyle}>Inatividade da conversa (minutos)</span>
            <input type="number" min={1} value={timeoutMinutes} onChange={(event) => setTimeoutMinutes(Number(event.target.value) || 10)} style={inputStyle} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--lk-fg-3)', paddingTop: 22 }}>
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            Rodar avaliação automática
          </label>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <Button size="sm" variant="primary" onClick={handleSaveAll} disabled={updatePolicy.isPending}>
            {updatePolicy.isPending ? 'Salvando...' : 'Salvar janela para todos'}
          </Button>
          <InlineStatus compact>{enabled ? `Executa após ${timeoutMinutes}min de inatividade` : 'Desativado'}</InlineStatus>
        </div>
      </div>
      {policies.map((p) => (
        <div key={p.id} style={{ ...rowStyle, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              {TARGET_TYPE_LABELS.get(p.targetType ?? ImprovementTargetType.AGENT_PROMPT) ?? p.targetType} · {p.scopeType}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
              Modo: <strong>{p.mode}</strong>
              {p.inactivityTimeoutMinutes != null && ` · Timeout: ${p.inactivityTimeoutMinutes}min`}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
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
