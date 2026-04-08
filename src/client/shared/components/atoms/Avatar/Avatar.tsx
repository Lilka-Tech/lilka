import type React from 'react';
import './Avatar.css';

export interface AvatarProps {
  src?: string;
  initials?: string;
  size?: 'sm' | 'md' | 'lg';
  isMascot?: boolean;
}

export const Avatar: React.FC<AvatarProps> = ({ src, initials, size = 'md', isMascot }) => {
  const classNames = ['lilka-avatar', `avatar-${size}`, isMascot ? 'avatar-mascot' : ''];

  return (
    <div className={classNames.filter(Boolean).join(' ')}>
      {src ? <img src={src} alt="avatar" /> : <span>{initials || '?'}</span>}
    </div>
  );
};
