import type React from 'react';
import { useState } from 'react';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import { trpc } from '@/client/lilka/service';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { TabItem } from '../../molecules/TabItem/TabItem';
import './HistoryPanel.css';

type FilterType = 'all' | 'agency' | 'step' | 'command';

const TYPE_BADGE_MAP: Record<
  string,
  { label: string; variant: 'primary' | 'secondary' | 'error' | 'outline' }
> = {
  agency: { label: 'Agencia', variant: 'secondary' },
  step: { label: 'Step', variant: 'primary' },
  command: { label: 'Comando', variant: 'outline' },
  raw: { label: 'Raw', variant: 'outline' },
  subagent: { label: 'Subagent', variant: 'outline' },
};

const truncate = (text: string | undefined | null, maxLen: number) => {
  if (!text) return '';
  return text.length > maxLen ? `${text.substring(0, maxLen)}...` : text;
};

export const HistoryPanel: React.FC = () => {
  const [filter, setFilter] = useState<FilterType>('all');

  const query = trpc.tasksRouter.queryTasks.useQuery(filter === 'all' ? {} : { type: filter });

  const tasks = query.data || [];

  return (
    <div className="lilka-history-panel">
      <PanelHeader title="Historico de Execucoes" icon="clock" />
      <div className="history-content">
        <Typography variant="body" color="surface-variant" className="history-desc">
          Visualize os logs e status das automacoes passadas.
        </Typography>

        <div className="history-filters">
          <TabItem label="Todos" active={filter === 'all'} onClick={() => setFilter('all')} />
          <TabItem
            label="Agencia"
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
              Carregando historico...
            </Typography>
          ) : query.error ? (
            <Typography variant="body" color="error">
              Erro ao carregar: {query.error.message}
            </Typography>
          ) : tasks.length === 0 ? (
            <EmptyState
              icon="clock"
              title="Nenhuma execucao encontrada"
              subtitle="Quando voce executar agencias, comandos ou steps, o historico aparecera aqui."
            />
          ) : (
            tasks.map((task: any) => {
              const badgeInfo = TYPE_BADGE_MAP[task.type] || {
                label: task.type,
                variant: 'outline' as const,
              };
              return (
                <Card key={task.id} variant="outlined" className="history-card">
                  <div className="history-card-header">
                    <Badge label={badgeInfo.label} variant={badgeInfo.variant} size="sm" />
                    <Badge
                      label={task.status}
                      variant={
                        task.status === 'completed'
                          ? 'primary'
                          : task.status === 'failed'
                            ? 'error'
                            : 'outline'
                      }
                      size="sm"
                    />
                    <Typography variant="label" color="surface-variant">
                      {new Date(task.createdAt).toLocaleString()}
                    </Typography>
                  </div>
                  {task.input && (
                    <div className="history-card-section">
                      <Typography variant="label" color="surface-variant">
                        Input:
                      </Typography>
                      <Typography
                        variant="body"
                        className="history-text-truncate"
                        title={task.input}
                      >
                        {truncate(task.input, 100)}
                      </Typography>
                    </div>
                  )}
                  {task.output && (
                    <div className="history-card-section">
                      <Typography variant="label" color="surface-variant">
                        Output:
                      </Typography>
                      <Typography
                        variant="body"
                        className="history-text-truncate"
                        title={task.output}
                      >
                        {truncate(task.output, 150)}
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
