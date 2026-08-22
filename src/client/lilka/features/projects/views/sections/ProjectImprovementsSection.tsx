import { useSearchParams } from 'react-router-dom';
import { ImprovementsView } from '@/client/lilka/features/console/views/ImprovementsView';
import { HarnessSection } from '../../components/HarnessSection';

export function ProjectImprovementsSection() {
  const [searchParams] = useSearchParams();
  const initialProposalId = searchParams.get('proposal');

  return (
    <HarnessSection
      id="harness-improvements"
      variant="panel"
      icon="Sparkles"
      title="Melhorias"
      description="Propostas do Improvement Manager, revisão e automação do projeto."
    >
      <ImprovementsView embedded initialProposalId={initialProposalId} />
    </HarnessSection>
  );
}
