import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { resolveCloudPlatformAuth } from '@/client/lilka/features/task-workflow/hooks/cloud-task-kanban.helpers';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  maxWidth: 'var(--lk-content-max)',
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

const cardHeaderStyle: CSSProperties = {
  padding: '16px 16px 0',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
};

const cardBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const metricRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
};

const metricPillStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '4px 10px',
  fontSize: 11,
  fontWeight: 600,
  display: 'flex',
  gap: 4,
  alignItems: 'center',
  color: 'var(--lk-fg-3)',
};

const quickLinksStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 8,
};

const quickLinkStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 500,
  color: 'var(--lk-fg-2)',
  textAlign: 'left',
  width: '100%',
};

interface AgencyOverviewSectionProps {
  agency: AgencyResponse;
  onNavigate: (section: string) => void;
}

export function AgencyOverviewSection({ agency, onNavigate }: AgencyOverviewSectionProps) {
  const steps = (agency as AgencyResponse & { steps?: unknown[] }).steps ?? [];
  const utils = trpc.useUtils();
  const { getAccessToken } = useAuth();
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedDigest, setPublishedDigest] = useState<string | null>(null);
  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: () => void utils.agencyRouter.queryAgencyById.invalidate({ id: agency.id }),
  });
  const publishCloudArtifact = trpc.agencyRouter.publishAgencyCloudArtifact.useMutation({
    onSuccess: (result) => {
      setPublishError(null);
      setPublishedDigest(result.digest);
    },
    onError: (error) => setPublishError(error.message),
  });
  const cloudEnabled = (agency as AgencyResponse & { cloudEnabled?: boolean }).cloudEnabled ?? true;

  const publishToCloud = async () => {
    setPublishError(null);
    setPublishedDigest(null);
    const auth = await resolveCloudPlatformAuth(getAccessToken);
    if (!auth) {
      setPublishError('Sign in and select a client before publishing to Lilka Cloud.');
      return;
    }
    publishCloudArtifact.mutate({ agencyId: agency.id, tenantId: auth.tenantId, accessToken: auth.accessToken });
  };

  return (
    <div style={rootStyle}>
      {/* Summary card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('console.summary.ef8d51')}</span>
        </div>
        <div style={cardBodyStyle}>
          <div style={metricRowStyle}>
            <span style={metricPillStyle}>
              <Icon name="Split" size="sm" /> {steps.length} {uiText('components.steps.7734a8')}
            </span>
            <span style={metricPillStyle}>
              <Icon name="Agency" size="sm" /> {uiText('components.agency.0a20ba')}
            </span>
          </div>
          {agency.description && (
            <Text as="p" size={12} tone="muted" leading={1.5} style={{ margin: 0 }}>
              {agency.description}
            </Text>
          )}
          <Text
            as="label"
            size={12}
            tone="secondary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <input
              type="checkbox"
              checked={cloudEnabled}
              disabled={updateAgency.isPending}
              onChange={(event) => updateAgency.mutate({ id: agency.id, cloudEnabled: event.target.checked })}
            />
            Run tasks in Lilka Cloud by default (use &quot;Run locally&quot; in Work to override)
          </Text>
          {cloudEnabled ? (
            <Stack gap={8}>
              <Button size="sm" disabled={publishCloudArtifact.isPending} onClick={() => void publishToCloud()}>
                {publishCloudArtifact.isPending ? uiText('components.publishing.ecbf57') : 'Publish harness bundle to Lilka Cloud'}
              </Button>
              {publishedDigest ? (
                <Text
                  as="p"
                  tone="muted"
                  style={{
                    margin: 0,
                    fontSize: 11,
                    fontFamily: 'var(--lk-ff-mono)',
                    overflowWrap: 'anywhere',
                  }}
                >
                  Approved artifact digest: {publishedDigest}
                </Text>
              ) : null}
              {publishError ? (
                <Text role="alert" as="p" tone="err" style={{ margin: 0, fontSize: 11 }}>
                  {publishError}
                </Text>
              ) : null}
            </Stack>
          ) : null}
        </div>
      </div>

      {/* Quick links */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('workshop.shortcuts.c7f81c')}</span>
        </div>
        <div style={cardBodyStyle}>
          <div style={quickLinksStyle}>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('flow')}>
              <Icon name="Split" size="sm" /> {uiText('workshop.edit.workflow.c9844a')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('participants')}>
              <Icon name="Agents" size="sm" /> {uiText('components.view.participants.ab3314')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('executions')}>
              <Icon name="Play" size="sm" /> {uiText('workshop.view.executions.22e7b8')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('versions')}>
              <Icon name="Clock" size="sm" /> {uiText('console.view.versions.279493')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
