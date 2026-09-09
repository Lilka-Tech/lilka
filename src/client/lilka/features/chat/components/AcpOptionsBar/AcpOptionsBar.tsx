import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { AcpWarmSessionStatus } from '@/client/lilka/hooks/useAcpWarmSession';
import { t as uiText } from '@/client/lilka/i18n';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

export interface AcpOptionsBarProps {
  agentId: string;
  projectId?: string | null;
  acpProvider: { id: string; name: string; command: string };
  discovery: AcpDiscoveryResultResponse | null;
  warmStatus: AcpWarmSessionStatus;
  onRefresh: () => void;
}

const barStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 5,
  flexWrap: 'wrap',
  fontSize: 11,
  minWidth: 0,
};

function warmStatusLabel(status: AcpWarmSessionStatus): string {
  if (status === 'warming') return uiText('chat.warming.up.session.531ea7');
  if (status === 'ready') return uiText('chat.session.ready.a1ec82');
  if (status === 'busy') return uiText('chat.session.busy.e71554');
  if (status === 'error') return uiText('chat.session.unavailable.d8ab16');
  return uiText('chat.waiting.for.session.70c416');
}

/** Deliberately return fixed copy: upstream errors can contain command arguments or secrets. */
export function acpFailureHint(error?: string | null): string {
  if (/auth|login|credential|unauthorized|401|403/i.test(error ?? '')) return uiText('chat.authenticate.the.acp.in.profile.and.reconnect.515270');
  if (/ENOENT|not found|não encontrado|no ACP provider|mapeamento|not configured/i.test(error ?? ''))
    return uiText('chat.configure.an.available.acp.in.profile.d3d377');
  if (/timeout|timed out|network|ECONN|closed|exited/i.test(error ?? '')) return uiText('chat.the.acp.connection.was.interrupted.try.reconnecting.1cad27');
  if (/protocol|handshake|initialize|json.?rpc/i.test(error ?? '')) return uiText('chat.the.acp.did.not.complete.the.connection.check.its.023e83');
  return uiText('chat.could.not.start.the.acp.session.try.reconnecting.c742c6');
}

/** Chat reports session state; ACP-native configuration belongs to the agent editor. */
export function AcpOptionsBar({ agentId, projectId, acpProvider, discovery, warmStatus, onRefresh }: AcpOptionsBarProps) {
  const status = warmStatus === 'warming' ? 'warming' : discovery?.ok === false ? 'error' : warmStatus;
  return (
    <div style={barStyle}>
      <span role="status" style={{ color: status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)' }}>
        {acpProvider.name} · {warmStatusLabel(status)}
      </span>
      {status === 'error' && <span role="alert">{acpFailureHint(discovery?.error)}</span>}
      {projectId && (
        <Link
          to={status === 'error' ? '/settings' : `/projects/${projectId}/harness/workshop/agents/${agentId}/identity`}
          style={{ color: 'var(--lk-accent)' }}
        >
          {status === 'error' ? uiText('chat.configure.acp.in.profile.62b636') : uiText('chat.configure.agent.11fa44')}
        </Link>
      )}
      {status === 'error' && (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Refresh" size="sm" />}
          aria-label={uiText('chat.reconnect.session.a57347')}
          title={uiText('chat.reconnect.session.a57347')}
          onClick={onRefresh}
          style={{ height: 28, width: 28, minHeight: 28, minWidth: 28 }}
        />
      )}
    </div>
  );
}
