import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { HistoryCaptureCapabilities } from '@/server/shared/schemas/history-capture-capabilities';

export function HistoryCaptureCapabilitiesPanel({ capabilities }: { capabilities?: HistoryCaptureCapabilities }) {
  if (!capabilities) return null;
  return (
    <details>
      <summary>{uiText('components.capture.capabilities.of.this.device.30cd44')}</summary>
      <Text as="p" size={12}>
        {uiText('components.platform.aa489e')} {capabilities.platform}
        {uiText('memories.this.list.reports.implemented.adapters.it.does.not.confirm.096f9c')}
      </Text>
      <Text as="p" size={12}>
        {uiText('components.image.98d376')}{' '}
        {capabilities.screenshotAdapter === 'electron'
          ? uiText('memories.adapter.present.depends.on.permission.and.the.selected.surface.26afb5')
          : uiText('memories.adapter.not.implemented.471f9a')}
        .
      </Text>
      {capabilities.platform === 'linux' && (
        <Text as="p" size={12}>
          {uiText('memories.linux.session.3e98d7')} {capabilities.linuxSession ?? 'unknown'}
          {uiText('memories.wayland.portal.session.integration.673bd0')}{' '}
          {capabilities.waylandPortalSession === 'not-implemented'
            ? uiText('memories.not.implemented.the.electron.adapter.does.not.prove.wayland.ee8d5b')
            : uiText('memories.not.reported.by.this.app.version.5bcb37')}
          .
        </Text>
      )}
      <Text as="p" size={12}>
        {uiText('components.accessibility.text.a22f3d')}{' '}
        {capabilities.accessibilityAdapter === 'not-implemented'
          ? uiText('memories.not.implemented.on.this.platform.images.are.not.equivalent.f7c0b0')
          : uiText('memories.adapter.present.depends.on.permission.and.accessible.window.content.545901')}
        .
      </Text>
      <Text as="p" size={12}>
        {uiText('components.native.active.window.identity.8545fd')}{' '}
        {capabilities.activeWindowIdentity !== 'not-implemented'
          ? uiText('components.adapter.present.d52580')
          : uiText('memories.not.implemented.on.this.platform.b1f906')}
        .
      </Text>
      {capabilities.platform === 'linux' && (
        <Text as="p" size={12}>
          {uiText('memories.on.linux.x11.capture.requires.python.3.with.gi.ebd797')}
        </Text>
      )}
      <Text as="p" size={12}>
        {uiText('memories.folder.binding.d96ea4')}{' '}
        {capabilities.documentPathAdapter === 'mac-ax-document'
          ? uiText('components.adapter.present.requires.an.application.provided.document.path.verified.0f07ff')
          : uiText('memories.document.path.reading.is.not.implemented.on.this.platform.e78eef')}
        {uiText('memories.window.titles.do.not.determine.the.project.6764a2')}
      </Text>
      <Text as="p" size={12}>
        {uiText('components.website.origin.0e6719')}{' '}
        {capabilities.browserOriginApps.length
          ? uiText('memories.adapters.for.require.authorized.automation.b4f47b', { value0: capabilities.browserOriginApps.join(', ') })
          : uiText('memories.no.adapter.implemented.on.this.platform.9659ae')}
        .
      </Text>
    </details>
  );
}
