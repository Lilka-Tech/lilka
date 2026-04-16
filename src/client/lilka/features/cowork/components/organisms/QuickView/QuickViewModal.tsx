import type React from 'react';
import { useEffect } from 'react';
import { Typography } from '@/client/lilka/components/ui/typography';
import { Button } from '@/client/lilka/components/ui/button';

export interface QuickViewModalProps {
  isOpen: boolean;
  fileName: string;
  onClose: () => void;
}

export const QuickViewModal: React.FC<QuickViewModalProps> = ({ isOpen, fileName, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[rgba(12,14,16,0.85)] backdrop-blur-xl">
      <button type="button" aria-label="Fechar pré-visualização" className="absolute inset-0 cursor-default border-0 bg-transparent" onClick={onClose} />
      <section className="floating-layer relative flex h-[80vh] w-[80vw] flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--outline-variant)] bg-surface-container-high">
        <div className="flex items-center justify-between border-b border-[var(--outline-variant)] bg-surface-container px-[var(--spacing-6)] py-[var(--spacing-4)]">
          <Typography variant="title">{fileName}</Typography>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="flex flex-1 items-center justify-center bg-surface-container-lowest">
          <div className="text-center">
            <Typography variant="body" color="surface-variant">
              Preview of {fileName}
            </Typography>
          </div>
        </div>
        <div className="flex justify-end gap-[var(--spacing-4)] border-t border-[var(--outline-variant)] bg-surface-container px-[var(--spacing-6)] py-[var(--spacing-4)]">
          <Button variant="primary">Summarize</Button>
          <Button variant="secondary">Extract Data</Button>
        </div>
      </section>
    </div>
  );
};
