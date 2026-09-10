import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { harnessEntityGridStyle, harnessEntityItemStyle } from '../../harnessUiShared';

const sharedBoundaryItems = [
  uiText('projects.prompts.commands.skills.and.model.requirements.e6e6aa'),
  uiText('projects.provider.and.model.metadata.name.endpoint.and.authentication.requirements.4b8e81'),
  uiText('projects.conversations.tasks.comments.and.traces.ea8031'),
  uiText('projects.recording.metadata.becae7'),
  uiText('projects.triggers.and.improvements.for.local.review.f33171'),
] as const;

const privateBoundaryItems = [
  uiText('projects.provider.api.keys.and.authentication.values.d76e03'),
  uiText('projects.oauth.connections.and.tokens.5059ed'),
  uiText('projects.local.files.and.paths.f0f575'),
  uiText('projects.user.and.project.memories.27a381'),
] as const;

export function HarnessSharingContent() {
  return (
    <>
      <div style={harnessEntityGridStyle}>
        <div style={harnessEntityItemStyle}>
          <Icon name="Check" size="sm" style={{ color: 'var(--lk-ok)', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{uiText('projects.shared.with.the.team.49beb4')}</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16, color: 'var(--lk-fg-2)', fontSize: 11.5, lineHeight: 1.55 }}>
              {sharedBoundaryItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
        <div style={harnessEntityItemStyle}>
          <Icon name="Lock" size="sm" style={{ color: 'var(--lk-info)', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{uiText('components.remains.private.on.this.computer.cd8669')}</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16, color: 'var(--lk-fg-2)', fontSize: 11.5, lineHeight: 1.55 }}>
              {privateBoundaryItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>
        {uiText('projects.the.shared.harness.is.versioned.through.git.in.one.231e5d')} <code>.lilka/</code>{' '}
        {uiText('projects.inside.the.project.folder.or.in.a.dedicated.harness.83f797')}
      </p>
      <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>
        {uiText('projects.configure.providers.and.models.on.the.destination.computer.before.9caacc')}
      </p>
    </>
  );
}
