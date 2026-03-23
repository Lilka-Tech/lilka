import type React from 'react';
import './MainLayout.css';

export interface MainLayoutProps {
  leftSidebar: React.ReactNode;
  centerWorkspace: React.ReactNode;
  rightSidebar: React.ReactNode;
  overlays?: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({
  leftSidebar,
  centerWorkspace,
  rightSidebar,
  overlays,
}) => {
  return (
    <div className="lilka-main-layout">
      {/* Background wallpaper that bleeds through glass panels */}
      <div className="layout-background" />

      <div className="layout-content">
        <aside className="layout-left">{leftSidebar}</aside>
        <main className="layout-center">{centerWorkspace}</main>
        <aside className="layout-right">{rightSidebar}</aside>
      </div>

      {overlays && <div className="layout-overlays">{overlays}</div>}
    </div>
  );
};
