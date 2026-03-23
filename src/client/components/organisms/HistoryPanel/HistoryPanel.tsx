import type React from 'react';
import { Badge } from '../../atoms/Badge/Badge';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import './HistoryPanel.css';

export const HistoryPanel: React.FC = () => {
  return (
    <div className="lilka-history-panel">
      <PanelHeader
        title="Histórico de Execuções"
        icon="search"
        onActionClick={() => {}}
        actionLabel="Limpar"
      />
      <div className="history-content">
        <Typography variant="body" color="surface-variant" className="history-desc">
          Visualize os logs e status das automações passadas.
        </Typography>

        <div className="history-list">
          <Card variant="outlined" className="history-card">
            <div className="history-card-header">
              <Typography variant="title">Code Refactor Executed</Typography>
              <Badge label="Sucesso" variant="secondary" size="sm" />
            </div>
            <Typography variant="label" color="surface-variant">
              Executado por: Refactor Bot • Hoje às 14:32
            </Typography>
          </Card>

          <Card variant="outlined" className="history-card">
            <div className="history-card-header">
              <Typography variant="title">Github Sync</Typography>
              <Badge label="Falha" variant="error" size="sm" />
            </div>
            <Typography variant="label" color="surface-variant">
              Executado por: Git Bot • Ontem às 18:40
            </Typography>
          </Card>
        </div>
      </div>
    </div>
  );
};
