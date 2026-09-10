import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { SYNTHETIC_END_ID, SYNTHETIC_START_ID } from '../../utils/agency-ui.helpers';
import { TeamMemberRow } from './TeamMemberRow';

export interface TeamRosterListProps {
  agencyId: string;
  selectedStepId: string | null;
  onSelectStep: (stepId: string | null) => void;
  onAddStep?: () => void;
}

const listStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: 16,
  overflowY: 'auto',
  flex: 1,
};

const headerStyle: CSSProperties = {
  padding: '0 16px 12px 16px',
  borderBottom: '1px solid var(--lk-divider)',
  marginBottom: 8,
};

const titleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  color: 'var(--lk-fg)',
};

const subtitleStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  marginTop: 2,
};

const groupContainerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: '4px 0 4px 12px',
  marginLeft: 16,
  borderLeft: '1px solid var(--lk-divider)',
  position: 'relative',
};

function sortSteps(steps: StepResponse[]): StepResponse[] {
  return [...steps].sort((a, b) => a.id.localeCompare(b.id));
}

function getStepKind(step: StepResponse, steps: StepResponse[]): 'agent' | 'subagency' | 'parallel' {
  if (steps.some((candidate) => candidate.parentId === step.id)) return 'parallel';
  if (step.subAgencyId) return 'subagency';
  return 'agent';
}

export function TeamRosterList({ agencyId, selectedStepId, onSelectStep, onAddStep }: TeamRosterListProps) {
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agencyId, { enabled: !!agencyId });
  const steps = (stepsQuery.data ?? []) as StepResponse[];

  const rootSteps = useMemo(() => sortSteps(steps.filter((s) => !s.parentId)), [steps]);

  const renderStep = (step: StepResponse) => {
    const kind = getStepKind(step, steps);
    const children = sortSteps(steps.filter((s) => s.parentId === step.id));
    const allowedNextStepNames = step.allowedNextStepIds?.map((id) => steps.find((s) => s.id === id)?.name).filter(Boolean) as string[] | undefined;

    return (
      <div key={step.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <TeamMemberRow
          id={step.id}
          name={step.name}
          description={step.description}
          agentId={step.agentId}
          subAgencyId={step.subAgencyId}
          kind={kind}
          allowedNextStepNames={allowedNextStepNames}
          active={selectedStepId === step.id}
          onClick={() => onSelectStep(step.id)}
        />
        {children.length > 0 && <div style={groupContainerStyle}>{children.map((child) => renderStep(child))}</div>}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div style={headerStyle}>
        <div style={titleStyle}>Team Roster</div>
        <div style={subtitleStyle}>{uiText('console.define.the.default.sequence.and.team.members.f02c6f')}</div>
      </div>
      <div style={listStyle}>
        <TeamMemberRow
          id={SYNTHETIC_START_ID}
          name={uiText('common.input')}
          description={uiText('console.workflow.start.5e415d')}
          kind="agent"
          active={selectedStepId === SYNTHETIC_START_ID}
          onClick={() => onSelectStep(SYNTHETIC_START_ID)}
        />

        <div style={{ padding: '8px 0', display: 'flex', justifyContent: 'center' }}>
          <div style={{ width: 1, height: 16, background: 'var(--lk-divider)' }} />
        </div>

        {rootSteps.map((step) => (
          <div key={step.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {renderStep(step)}
            <div style={{ padding: '8px 0', display: 'flex', justifyContent: 'center' }}>
              <div style={{ width: 1, height: 16, background: 'var(--lk-divider)' }} />
            </div>
          </div>
        ))}

        <TeamMemberRow
          id={SYNTHETIC_END_ID}
          name={uiText('common.output')}
          description={uiText('components.final.process.result.515d9e')}
          kind="agent"
          active={selectedStepId === SYNTHETIC_END_ID}
          onClick={() => onSelectStep(SYNTHETIC_END_ID)}
        />

        <button
          type="button"
          onClick={onAddStep}
          style={{
            marginTop: 12,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: '10px',
            borderRadius: 8,
            border: '1px dashed var(--lk-border)',
            color: 'var(--lk-fg-3)',
            fontSize: 13,
            cursor: 'pointer',
            background: 'transparent',
            transition: 'all 0.12s',
          }}
          className="hover:border-accent hover:text-accent hover:bg-accent-soft"
        >
          <Icon name="Plus" size="sm" />

          {uiText('console.add.new.member.a51bb0')}
        </button>
      </div>
    </div>
  );
}
