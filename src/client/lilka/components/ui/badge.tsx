import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from '@/client/lilka/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
        destructive:
          'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80',
        outline: 'text-foreground',
        // Legacy aliases from the removed atoms/Badge
        primary: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
        error: 'border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/20',
      },
      size: {
        default: 'px-2.5 py-0.5 text-xs',
        sm: 'px-2 py-0.5 text-[0.7rem]',
        md: 'px-2.5 py-0.5 text-xs',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  /**
   * Legacy prop preserved from the removed atoms/Badge. Prefer `children`.
   */
  label?: string;
}

function Badge({ className, variant, size, label, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant, size }), className)} {...props}>
      {children ?? label}
    </div>
  );
}

export { Badge, badgeVariants };
