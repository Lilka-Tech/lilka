import type React from 'react';
import { Button } from '@/client/shared/components/atoms/Button';
import { Typography } from '@/client/shared/components/atoms/Typography';
import './QuickViewModal.css';

export interface QuickViewModalProps {
  isOpen: boolean;
  fileName: string;
  onClose: () => void;
}

export const QuickViewModal: React.FC<QuickViewModalProps> = ({ isOpen, fileName, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="lilka-quick-view-overlay" onClick={onClose}>
      <div className="quick-view-container floating-layer" onClick={(e) => e.stopPropagation()}>
        <div className="quick-view-header">
          <Typography variant="title">{fileName}</Typography>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="quick-view-content">
          <div className="media-placeholder">
            <Typography variant="body" color="surface-variant">
              Preview of {fileName}
            </Typography>
          </div>
        </div>
        <div className="quick-view-actions">
          <Button variant="primary">Summarize</Button>
          <Button variant="secondary">Extract Data</Button>
        </div>
      </div>
    </div>
  );
};
