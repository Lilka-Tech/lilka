import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';
import styles from './HtmlBrowserViewer.module.css';

/** Isolated browser preview for HTML workspace files. */
export function HtmlBrowserViewer({ ctx }: DocumentViewerProps) {
  return (
    <div className={styles.root}>
      <div className={styles.toolbar} role="toolbar" aria-label={uiText('code.html.preview.e46116')}>
        <Text as="span" size={12} tone="muted">
          <Icon name="Web" size="sm" /> {uiText('components.browser.d4fd11')}
        </Text>
        <div className={styles.spacer} />
        <Button type="button" variant="ghost" size="sm" onClick={ctx.requestOpenAsText}>
          <Icon name="CodeM" size="sm" /> {uiText('code.open.as.text.8222e3')}
        </Button>
      </div>
      <iframe
        title={uiText('code.browser.522650', { value0: ctx.descriptor.name })}
        src={ctx.assetUrl}
        sandbox="allow-forms allow-popups allow-scripts"
        className={styles.frame}
      />
    </div>
  );
}

export default HtmlBrowserViewer;
