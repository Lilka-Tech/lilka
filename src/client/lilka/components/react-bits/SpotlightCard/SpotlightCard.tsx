// Adapted from React Bits SpotlightCard (https://reactbits.dev/components/spotlight-card).
// Token colors and reduced-motion support match the Lilka surface system.
import { type HTMLAttributes, useRef } from 'react';
import './SpotlightCard.css';

export function SpotlightCard({ children, className = '', onPointerMove, ...props }: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div {...props} ref={ref} className={`lk-spotlight-card ${className}`} onPointerMove={(event) => {
      onPointerMove?.(event);
      if (!ref.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const rect = ref.current.getBoundingClientRect();
      ref.current.style.setProperty('--mouse-x', `${event.clientX - rect.left}px`);
      ref.current.style.setProperty('--mouse-y', `${event.clientY - rect.top}px`);
    }}>
      {children}
    </div>
  );
}
