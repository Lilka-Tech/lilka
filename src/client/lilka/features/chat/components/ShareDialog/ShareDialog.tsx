import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';

export interface ShareDialogProps {
  isOpen: boolean;
  onClose: () => void;
  conversationId: string;
  onToast: (message: string) => void;
}

const dialogButtonStyle: CSSProperties = {
  minHeight: 44,
};

export function ShareDialog({ isOpen, onClose, conversationId, onToast }: ShareDialogProps) {
  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      width={480}
      title={uiText('chat.share.conversation.ae8bd1')}
      description={
        <>
          {uiText('chat.shareable.links.are.not.yet.available.in.this.local.c18f52')} {conversationId}.
        </>
      }
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} style={dialogButtonStyle}>
            {uiText('components.close.7b2006')}
          </Button>
          <Button
            variant="default"
            size="sm"
            aria-label={uiText('chat.keep.this.conversation.local.only.c65577')}
            style={dialogButtonStyle}
            onClick={() => {
              onToast(uiText('chat.sharing.links.are.unavailable.in.this.local.build.ce07c9'));
              onClose();
            }}
          >
            <Icon name="Split" size="sm" /> {uiText('chat.keep.conversation.local.772b86')}
          </Button>
        </>
      }
    />
  );
}
