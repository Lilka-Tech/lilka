import type React from 'react';
import './ModalityBadges.css';

interface ModalityBadgesProps {
  inputModalities: string[] | null;
  outputModalities: string[] | null;
  compact?: boolean;
}

export const ModalityBadges: React.FC<ModalityBadgesProps> = ({
  inputModalities,
  outputModalities,
  compact = false,
}) => {
  const hasInput = inputModalities && inputModalities.length > 0;
  const hasOutput = outputModalities && outputModalities.length > 0;

  if (!hasInput && !hasOutput) return null;

  if (compact) {
    return (
      <div className="modality-badges modality-badges--compact">
        {inputModalities?.map((mod) => (
          <span key={mod} className="modality-badge">
            {mod}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="modality-badges">
      {hasInput && (
        <div className="modality-badges__row">
          <span className="modality-badges__label">Input</span>
          {inputModalities.map((mod) => (
            <span key={`in-${mod}`} className="modality-badge">
              {mod}
            </span>
          ))}
        </div>
      )}
      {hasOutput && (
        <div className="modality-badges__row">
          <span className="modality-badges__label">Output</span>
          {outputModalities.map((mod) => (
            <span key={`out-${mod}`} className="modality-badge">
              {mod}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
