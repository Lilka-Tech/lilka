import { Button } from '@/client/lilka/components/atoms/Button';
import { Text } from '@/client/lilka/components/ui/text';
import { t } from '@/client/lilka/i18n';
export type LegacyMemoryVariant = { path: string; source: string; digest: string; body: string; status: 'pending' | 'imported' | 'conflict' };
export function MemoryMigrationConflicts({
  files,
  editable,
  pending,
  onResolve,
}: {
  files: LegacyMemoryVariant[];
  editable: boolean;
  pending: boolean;
  onResolve: (item: LegacyMemoryVariant) => void;
}) {
  const conflicts = files.filter((item) => item.status === 'conflict');
  if (!conflicts.length) return null;
  return (
    <section aria-label={t('memory.native.migration')} className="memory-feature">
      <strong>{t('memory.native.migration')}</strong>
      {conflicts.map((item) => (
        <div key={item.source} style={{ marginTop: 12 }}>
          <div>{item.path}</div>
          <Text as="div" size={12} style={{ overflowWrap: 'anywhere' }}>
            {item.source}
          </Text>
          <details>
            <summary>{t('memory.native.compare')}</summary>
            <pre style={{ whiteSpace: 'pre-wrap' }}>{item.body}</pre>
          </details>
          {editable && (
            <Button size="sm" disabled={pending} onClick={() => onResolve(item)}>
              {t('memory.native.keepFile')}
            </Button>
          )}
        </div>
      ))}
    </section>
  );
}
