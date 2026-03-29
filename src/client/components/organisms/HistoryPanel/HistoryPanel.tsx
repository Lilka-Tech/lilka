import type React from 'react';
import { useState } from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
import { EmptyState } from '../../molecules/EmptyState/EmptyState';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { TabItem } from '../../molecules/TabItem/TabItem';
import './HistoryPanel.css';

type FilterType = 'all' | 'agency' | 'step' | 'command';

const TYPE_BADGE_MAP: Record<
  string,
  { label: string; variant: 'primary' | 'secondary' | 'error' | 'outline' }
> = {
  agency: { label: 'Agência', variant: 'secondary' },
  step: { label: 'Step', variant: 'primary' },
  command: { label: 'Comando', variant: 'outline' },
  raw: { label: 'Raw', variant: 'outline' },
};

const truncate = (text: string | undefined | null, maxLen: number) => {
  if (!text) return '';
  return text.length > maxLen ? `${text.substring(0, maxLen)}...` : text;
};

export const HistoryPanel: React.FC = () => {
  const [filter, setFilter] = useState<FilterType>('all');
  const [limit] = useState(50);

  const allQuery = trpc.executionRouter.queryExecutionHistories.useQuery(
    { take: limit, offset: 0 },
    { enabled: filter === 'all' },
  );

  const typedQuery = trpc.executionRouter.queryExecutionHistoriesByType.useQuery(
    { type: filter as 'agency' | 'step' | 'command', take: limit, offset: 0 },
    { enabled: filter !== 'all' },
  );

  const query = filter === 'all' ? allQuery : typedQuery;
  const executions = query.data || [];

  return (
    <div className="lilka-history-panel">
      <PanelHeader title="Histórico de Execuções" icon="clock" />
      <div className="history-content">
        <Typography variant="body" color="surface-variant" className="history-desc">
          Visualize os logs e status das automações passadas.
        </Typography>

        <div className="history-filters">
          <TabItem label="Todos" active={filter === 'all'} onClick={() => setFilter('all')} />
          <TabItem
            label="Agência"
            active={filter === 'agency'}
            onClick={() => setFilter('agency')}
          />
          <TabItem label="Step" active={filter === 'step'} onClick={() => setFilter('step')} />
          <TabItem
            label="Comando"
            active={filter === 'command'}
            onClick={() => setFilter('command')}
          />
        </div>

        <div className="history-list">
          {query.isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando histórico...
            </Typography>
          ) : query.error ? (
            <Typography variant="body" color="error">
              Erro ao carregar: {query.error.message}
            </Typography>
          ) : executions.length === 0 ? (
            <EmptyState
              icon="clock"
              title="Nenhuma execução encontrada"
              subtitle="Quando você executar agências, comandos ou steps, o histórico aparecerá aqui."
            />
          ) : (
            executions.map((exec: any) => {
              const badgeInfo = TYPE_BADGE_MAP[exec.type] || {
                label: exec.type,
                variant: 'outline' as const,
              };
              return (
                <Card key={exec.id} variant="outlined" className="history-card">
                  <div className="history-card-header">
                    <Badge label={badgeInfo.label} variant={badgeInfo.variant} size="sm" />
                    <Typography variant="label" color="surface-variant">
                      {new Date(exec.createdAt).toLocaleString()}
                    </Typography>
                  </div>
                  {exec.input && (
                    <div className="history-card-section">
                      <Typography variant="label" color="surface-variant">
                        Input:
                      </Typography>
                      <Typography variant="body" className="history-text-truncate" title={exec.input}>
                        {truncate(exec.input, 100)}
                      </Typography>
                    </div>
                  )}
                  {exec.output && (
                    <div className="history-card-section">
                      <Typography variant="label" color="surface-variant">
                        Output:
                      </Typography>
                      <Typography variant="body" className="history-text-truncate" title={exec.output}>
                        {truncate(exec.output, 150)}
                      </Typography>
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
