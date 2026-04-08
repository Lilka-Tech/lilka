import type React from 'react';
import './Badge.css';

export interface BadgeProps {
  label: string;
  variant?: 'primary' | 'secondary' | 'error' | 'outline';
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({ label, variant = 'primary', size = 'md' }) => {
  return <span className={`lilka-badge badge-${variant} badge-${size}`}>{label}</span>;
};
