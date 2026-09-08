import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { AcpWarmSessionStatus } from '@/client/lilka/hooks/useAcpWarmSession';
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
  if (status === 'warming') return 'Aquecendo sessão…';
  if (status === 'ready') return 'Sessão pronta';
  if (status === 'busy') return 'Sessão ocupada';
  if (status === 'error') return 'Sessão indisponível';
  return 'Aguardando sessão…';
}

/** Deliberately return fixed copy: upstream errors can contain command arguments or secrets. */
export function acpFailureHint(error?: string | null): string {
  if (/auth|login|credential|unauthorized|401|403/i.test(error ?? '')) return 'Autentique o ACP no Perfil e reconecte.';
  if (/ENOENT|not found|não encontrado|no ACP provider|mapeamento|not configured/i.test(error ?? '')) return 'Configure um ACP disponível no Perfil.';
  if (/timeout|timed out|network|ECONN|closed|exited/i.test(error ?? '')) return 'A conexão com o ACP foi interrompida. Tente reconectar.';
  if (/protocol|handshake|initialize|json.?rpc/i.test(error ?? '')) return 'O ACP não concluiu a conexão. Verifique sua instalação no Perfil.';
  return 'Não foi possível iniciar a sessão ACP. Tente reconectar.';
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
          {status === 'error' ? 'Configurar ACP no Perfil' : 'Configurar agente'}
        </Link>
      )}
      {status === 'error' && (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Refresh" size="sm" />}
          aria-label="Reconectar sessão"
          title="Reconectar sessão"
          onClick={onRefresh}
          style={{ height: 28, width: 28, minHeight: 28, minWidth: 28 }}
        />
      )}
    </div>
  );
}
