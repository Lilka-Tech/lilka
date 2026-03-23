import type React from 'react';
import type { SVGProps } from 'react';

export interface IconProps extends SVGProps<SVGSVGElement> {
  name:
    | 'search'
    | 'folder'
    | 'file'
    | 'code'
    | 'sparkles'
    | 'chevron-right'
    | 'more-vertical'
    | 'gear'
    | 'x'
    | 'arrow-left';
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
        return 'M12 15a3 3 0 100-6 3 3 0 000 6z';
      case 'x':
        return 'M6 18L18 6M6 6l12 12';
      case 'arrow-left':
        return 'M19 12H5m7-7l-7 7 7 7';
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
      {...props}
    >
      <path d={getDPath()} />
    </svg>
  );
};
