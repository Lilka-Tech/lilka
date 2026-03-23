import type React from 'react';
import { Badge } from '../../atoms/Badge/Badge';
import { Typography } from '../../atoms/Typography/Typography';

interface AgencyRef {
  id: string;
  name: string;
}

interface StepInfo {
  id: string;
  name: string;
  description: string;
}

interface AgencyInfoProps {
  name: string;
  description: string;
  outputPath: string;
  triggerFolder?: string | null;
  enableDirectChat?: boolean;
  parentAgency?: AgencyRef | null;
  childAgencies?: AgencyRef[];
  steps?: StepInfo[];
}

export const AgencyInfo: React.FC<AgencyInfoProps> = ({
  name,
  description,
  outputPath,
  triggerFolder,
  enableDirectChat,
  parentAgency,
  childAgencies,
  steps,
}) => {
  return (
    <>
      <div className="agency-info-section">
        <Typography variant="title">{name}</Typography>
        <Typography variant="body" color="surface-variant">
          {description}
        </Typography>
        <div className="agency-meta-badges">
          <Badge label={`Saída: ${outputPath}`} variant="secondary" />
          {parentAgency && <Badge label={`Pai: ${parentAgency.name}`} variant="outline" />}
          {(childAgencies?.length ?? 0) > 0 && (
            <Badge label={`${childAgencies?.length} sub-agência(s)`} variant="outline" />
          )}
          {triggerFolder && <Badge label={`Trigger: ${triggerFolder}`} variant="primary" />}
          {enableDirectChat && <Badge label="Chat Direto" variant="primary" />}
        </div>
      </div>

      <div className="agency-steps-section">
        <Typography variant="title" style={{ fontSize: '18px' }}>
          Etapas ({steps?.length || 0})
        </Typography>
        {steps && steps.length > 0 ? (
          <div className="steps-list">
            {steps.map((step, index) => (
              <div key={step.id} className="step-card">
                <Typography variant="label">
                  {index + 1}. {step.name}
                </Typography>
                <Typography variant="body" color="surface-variant">
                  {step.description}
                </Typography>
              </div>
            ))}
          </div>
        ) : (
          <Typography variant="body" color="surface-variant">
            Nenhuma etapa cadastrada.
          </Typography>
        )}
      </div>
    </>
  );
};
