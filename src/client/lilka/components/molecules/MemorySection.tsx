import { ChevronRight } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { SpotlightCard } from '@/client/lilka/components/react-bits/SpotlightCard/SpotlightCard';
import { t } from '@/client/lilka/i18n';
import './memorySurfaces.css';

/** Chronicle surface shared by memory configuration and learning controls. */
export function MemorySection({
  title,
  subtitle,
  children,
  defaultExpanded = true,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <SpotlightCard className="memory-surface memory-section">
      <button
        className="memory-section-toggle"
        type="button"
        aria-expanded={expanded}
        aria-label={t('components.section.1cd6e4', { value0: expanded ? t('components.collapse.a5691e') : t('components.expand.a06da2'), value1: title })}
        onClick={() => setExpanded(!expanded)}
      >
        <span>
          <strong>{title}</strong>
          {subtitle ? <span className="memory-section-subtitle">{subtitle}</span> : null}
        </span>
        <ChevronRight size={18} style={{ transform: expanded ? 'rotate(90deg)' : undefined }} />
      </button>
      {expanded ? <div className="memory-section-body">{children}</div> : null}
    </SpotlightCard>
  );
}
