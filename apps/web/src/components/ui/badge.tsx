import * as React from 'react';
import { cn } from '@/lib/cn';

export type BadgeVariant =
  | 'default'
  | 'primary'
  | 'available'
  | 'held'
  | 'booked'
  | 'destructive'
  | 'outline';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  default: 'bg-muted text-foreground border-border',
  primary:
    'bg-primary/15 text-primary-hover border-primary/30 dark:text-primary',
  available:
    'bg-accent/15 text-accent-hover border-accent/30 dark:text-accent',
  held: 'bg-held/15 text-[#92400E] border-held/30 dark:text-held',
  booked:
    'bg-booked/15 text-[#334155] border-booked/30 dark:text-[#CBD5E1]',
  destructive:
    'bg-destructive/15 text-[#B91C1C] border-destructive/30 dark:text-[#FCA5A5]',
  outline: 'bg-transparent text-foreground border-border',
};

export function Badge({
  className,
  variant = 'default',
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide',
        BADGE_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
