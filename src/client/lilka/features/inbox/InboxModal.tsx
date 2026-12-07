import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './InboxPage.module.css';
import { InboxPanel } from './InboxPanel';

export interface InboxModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function InboxModal({ isOpen, onClose }: InboxModalProps) {
  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      ariaLabel={uiText('inbox.notifications.e9c967')}
      hideClose
      width={380}
      placement="top-right"
      bodyClassName={styles.inboxDialogBody}
    >
      <InboxPanel layout="modal" onClose={onClose} />
    </Dialog>
  );
}
