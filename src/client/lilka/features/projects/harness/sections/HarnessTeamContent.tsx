import { ProjectTeamPanel } from '../../components/ProjectTeamPanel';

/**
 * Inner content for the Team harness section.
 * Renders ProjectTeamPanel directly — HarnessContentShell provides the outer card/header.
 */
export function HarnessTeamContent() {
  return <ProjectTeamPanel showJoinForm={false} hideHeader />;
}
