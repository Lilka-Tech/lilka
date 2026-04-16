import type React from 'react';
import type { SVGProps } from 'react';

export type IconName =
  | 'search'
  | 'folder'
  | 'folder-open'
  | 'file'
  | 'code'
  | 'sparkles'
  | 'chevron-right'
  | 'chevron-down'
  | 'more-vertical'
  | 'gear'
  | 'x'
  | 'arrow-left'
  | 'menu'
  | 'panel-left'
  | 'panel-right'
  | 'bot'
  | 'network'
  | 'terminal'
  | 'wand'
  | 'list-checks'
  | 'zap'
  | 'clock'
  | 'layout-dashboard'
  | 'trash'
  | 'eye'
  | 'eye-off'
  | 'home'
  | 'monitor'
  | 'file-text'
  | 'download'
  | 'grid'
  | 'image'
  | 'music'
  | 'send'
  | 'edit'
  | 'plus'
  | 'help-circle'
  | 'refresh-cw'
  | 'user'
  | 'log-out'
  | 'building'
  | 'message-square'
  | 'command'
  | 'clipboard-list'
  | 'hexagon'
  | 'star'
  | 'users'
  | 'store'
  | 'package'
  | 'upload'
  | 'check'
  | 'tag'
  | 'loader';

export interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number | string;
}

export const Icon: React.FC<IconProps> = ({ name, size = 20, className = '', ...props }) => {
  // A simple placeholder matching mechanism for icons using inline SVG strings
  const getDPath = () => {
    switch (name) {
      case 'search':
        return 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z';
      case 'folder':
        return 'M3 7a2 2 0 012-2h4l2 2h7a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2V7z';
      case 'file':
        return 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z';
      case 'code':
        return 'M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4';
      case 'sparkles':
        return 'M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z';
      case 'chevron-right':
        return 'M9 5l7 7-7 7';
      case 'more-vertical':
        return 'M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z';
      case 'gear':
        return 'M12.22 2h-.44a2 2 0 00-2 2v.18a2 2 0 01-1 1.73l-.43.25a2 2 0 01-2 0l-.15-.08a2 2 0 00-2.73.73l-.22.38a2 2 0 00.73 2.73l.15.1a2 2 0 011 1.72v.51a2 2 0 01-1 1.74l-.15.09a2 2 0 00-.73 2.73l.22.38a2 2 0 002.73.73l.15-.08a2 2 0 012 0l.43.25a2 2 0 011 1.73V20a2 2 0 002 2h.44a2 2 0 002-2v-.18a2 2 0 011-1.73l.43-.25a2 2 0 012 0l.15.08a2 2 0 002.73-.73l.22-.39a2 2 0 00-.73-2.73l-.15-.08a2 2 0 01-1-1.74v-.5a2 2 0 011-1.74l.15-.09a2 2 0 00.73-2.73l-.22-.38a2 2 0 00-2.73-.73l-.15.08a2 2 0 01-2 0l-.43-.25a2 2 0 01-1-1.73V4a2 2 0 00-2-2zM12 15a3 3 0 100-6 3 3 0 000 6z';
      case 'x':
        return 'M6 18L18 6M6 6l12 12';
      case 'arrow-left':
        return 'M19 12H5m7-7l-7 7 7 7';
      case 'menu':
        return 'M4 6h16M4 12h16M4 18h16';
      case 'panel-left':
        return 'M3 3h18v18H3V3zm6 0v18';
      case 'panel-right':
        return 'M3 3h18v18H3V3zm12 0v18';
      case 'bot':
        return 'M12 2a1 1 0 011 1v2h-2V3a1 1 0 011-1zM6 8h12a2 2 0 012 2v6a2 2 0 01-2 2H6a2 2 0 01-2-2v-6a2 2 0 012-2zm3 4a1 1 0 100 2 1 1 0 000-2zm6 0a1 1 0 100 2 1 1 0 000-2zM2 12h1m18 0h1M8 20h8';
      case 'network':
        return 'M5 3a2 2 0 100 4 2 2 0 000-4zm14 0a2 2 0 100 4 2 2 0 000-4zM12 15a2 2 0 100 4 2 2 0 000-4zM7 5h10M5 7v5a3 3 0 003 3h1m6 0h1a3 3 0 003-3V7';
      case 'terminal':
        return 'M4 17l6-5-6-5m8 10h8';
      case 'wand':
        return 'M15 4V2m0 14v-2M8 9H6m12 0h-2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M19.07 4.93l-1.41 1.41M6.34 17.66l-1.41 1.41M12 12l-8 8 4 4 8-8';
      case 'list-checks':
        return 'M10 6h11M10 12h11M10 18h11M3 6l2 2 4-4M3 18l2 2 4-4';
      case 'zap':
        return 'M13 2L3 14h9l-1 8 10-12h-9l1-8z';
      case 'clock':
        return 'M12 21a9 9 0 100-18 9 9 0 000 18zm0-13v4l3 3';
      case 'layout-dashboard':
        return 'M3 3h7v9H3V3zm11 0h7v5h-7V3zm0 8h7v9h-7v-9zM3 15h7v6H3v-6z';
      case 'trash':
        return 'M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14zM10 11v6M14 11v6';
      case 'eye':
        return 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 100-6 3 3 0 000 6z';
      case 'eye-off':
        return 'M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24M1 1l22 22';
      case 'home':
        return 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-4 0a1 1 0 01-1-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 01-1 1m-2 0h2';
      case 'monitor':
        return 'M2 6a2 2 0 012-2h16a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zm6 14h8m-4-4v4';
      case 'file-text':
        return 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-6 8h8m-8 4h8m-8 4h4m4-14v4h4';
      case 'download':
        return 'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4m4-5l5 5 5-5m-5 5V3';
      case 'grid':
        return 'M3 3h7v7H3V3zm11 0h7v7h-7V3zm0 11h7v7h-7v-7zM3 14h7v7H3v-7z';
      case 'image':
        return 'M19 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V5a2 2 0 00-2-2zM8.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM21 15l-5-5L5 21';
      case 'music':
        return 'M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zm12-2a3 3 0 11-6 0 3 3 0 016 0z';
      case 'send':
        return 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z';
      case 'edit':
        return 'M12 20h9M16.5 3.5a2.121 2.121 0 113 3L7 19l-4 1 1-4L16.5 3.5z';
      case 'plus':
        return 'M12 5v14m-7-7h14';
      case 'help-circle':
        return 'M12 22a10 10 0 100-20 10 10 0 000 20zm0-6v.01M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3';
      case 'refresh-cw':
        return 'M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15';
      case 'user':
        return 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z';
      case 'log-out':
        return 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4m7 14l5-5-5-5m5 5H9';
      case 'folder-open':
        return 'M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2l1-5a2 2 0 00-2-2H7a2 2 0 00-2 2l-1 5a2 2 0 002 2z';
      case 'chevron-down':
        return 'M6 9l6 6 6-6';
      case 'building':
        return 'M3 21h18M3 7v14m6-14v14m6-14v14m6-14v14M3 7l9-4 9 4M6 11h.01M6 15h.01M12 11h.01M12 15h.01M18 11h.01M18 15h.01';
      case 'message-square':
        return 'M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2v10z';
      case 'command':
        return 'M18 3a3 3 0 00-3 3v12a3 3 0 003 3 3 3 0 003-3 3 3 0 00-3-3H6a3 3 0 00-3 3 3 3 0 003 3 3 3 0 003-3V6a3 3 0 00-3-3 3 3 0 00-3 3 3 3 0 003 3h12a3 3 0 003-3 3 3 0 00-3-3z';
      case 'clipboard-list':
        return 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4';
      case 'hexagon':
        return 'M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z';
      case 'star':
        return 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z';
      case 'users':
        return 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zm14 10v-2a4 4 0 00-3-3.87m-4-12a4 4 0 010 7.75';
      case 'store':
        return 'M3 9l1-4h16l1 4M3 9h18M3 9v10a1 1 0 001 1h16a1 1 0 001-1V9M7 9v3a2 2 0 004 0V9m2 0v3a2 2 0 004 0V9';
      case 'package':
        return 'M16.5 9.4l-9-5.19M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16zM3.27 6.96L12 12.01l8.73-5.05M12 22.08V12';
      case 'upload':
        return 'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4m14-7l-5-5-5 5m5-5v12';
      case 'check':
        return 'M20 6L9 17l-5-5';
      case 'tag':
        return 'M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82zM7 7h.01';
      case 'loader':
        return 'M12 2v4m0 12v4m-7.07-3.93l2.83-2.83m8.48-8.48l2.83-2.83M2 12h4m12 0h4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83';
      default:
        return '';
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`lilka-icon ${className}`}
      role={props['aria-label'] ? 'img' : undefined}
      aria-hidden={props['aria-label'] ? undefined : true}
      {...props}
    >
      <title>{props['aria-label'] ?? name}</title>
      <path d={getDPath()} />
    </svg>
  );
};
