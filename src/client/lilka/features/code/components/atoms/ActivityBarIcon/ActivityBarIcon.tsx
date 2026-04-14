import type { ReactNode } from 'react';
import './ActivityBarIcon.css';

interface ActivityBarIconProps {
  icon: ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
}

export function ActivityBarIcon({ icon, label, isActive, onClick }: ActivityBarIconProps) {
  return (
    <button
      className={`activity-bar-icon ${isActive ? 'activity-bar-icon--active' : ''}`}
      onClick={onClick}
      title={label}
      type="button"
    >
      {icon}
    </button>
  );
}
