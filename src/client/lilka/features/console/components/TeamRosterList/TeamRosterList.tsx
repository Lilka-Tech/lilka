import { useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { SYNTHETIC_END_ID, SYNTHETIC_START_ID } from '../../utils/agency-ui.helpers';
import { TeamMemberRow } from './TeamMemberRow';
import { Stack } from '@/client/lilka/components/ui/layout';
import styles from './TeamRosterList.module.css';

export interface TeamRosterListProps {
  agencyId: string;
  selectedStepId: string | null;
  onSelectStep: (stepId: string | null) => void;
  onAddStep?: () => void;
}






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
      <Stack key={step.id} gap={4}>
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
        {children.length > 0 && <div className={styles.groupContainer}>{children.map((child) => renderStep(child))}</div>}
      </Stack>
    );
  };

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <div className={styles.title}>Team Roster</div>
        <div className={styles.subtitle}>{uiText('console.define.the.default.sequence.and.team.members.f02c6f')}</div>
      </div>
      <div className={styles.list}>
        <TeamMemberRow
          id={SYNTHETIC_START_ID}
          name={uiText('common.input')}
          description={uiText('console.workflow.start.5e415d')}
          kind="agent"
          active={selectedStepId === SYNTHETIC_START_ID}
          onClick={() => onSelectStep(SYNTHETIC_START_ID)}
        />

        <div className={styles.connectorRow}>
          <div className={styles.connector} />
        </div>

        {rootSteps.map((step) => (
          <Stack key={step.id} gap={4}>
            {renderStep(step)}
            <div className={styles.connectorRow}>
              <div className={styles.connector} />
            </div>
          </Stack>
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
          className={`${styles.addButton} hover:border-accent hover:text-accent hover:bg-accent-soft`}
        >
          <Icon name="Plus" size="sm" />

          {uiText('console.add.new.member.a51bb0')}
        </button>
      </div>
    </div>
  );
}
