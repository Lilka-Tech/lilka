import { useSidebarRail } from '@/client/lilka/layouts/WorkspaceSidebar/WorkspaceSidebar';

export function WorkSidebarTopBar() {
  const rail = useSidebarRail();
  return (
    <div className="lk-work-sidebar-topbar" data-rail={rail ? 'true' : undefined}>
      <div className="lk-work-sidebar-topbar__band" aria-hidden="true" />
    </div>
  );
}
