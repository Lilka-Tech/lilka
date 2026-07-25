import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImprovementsView, type ImprovementViewTab, improvementViewTabs } from '@/client/lilka/features/console/views/ImprovementsView';
import { HarnessSection } from '../../components/HarnessSection';

export function ProjectImprovementsSection() {
  const [searchParams] = useSearchParams();
  const initialProposalId = searchParams.get('proposal');
  const [tab, setTab] = useState<ImprovementViewTab>(initialProposalId ? 'proposals' : 'proposals');

  return (
    <HarnessSection
      id="harness-improvements"
      variant="panel"
      icon="Sparkles"
      title="Melhorias"
      description="Propostas evidence-based do Improvement Manager para prompts, skills e agências."
      tabs={improvementViewTabs}
      activeTab={tab}
      onTabChange={(id) => setTab(id as ImprovementViewTab)}
    >
      <ImprovementsView embedded activeTab={tab} initialProposalId={initialProposalId} />
    </HarnessSection>
  );
}
