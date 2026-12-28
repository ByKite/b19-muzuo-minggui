import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11.5px] font-medium leading-tight whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'border-[#DDD7CA] bg-[#F3F0E8] text-[#5C5E55]',
        pass: 'border-[#23533A]/25 bg-[#EDF4EF] text-[#23533A]',
        warn: 'border-[#9A5B13]/30 bg-[#FBF4E6] text-[#9A5B13]',
        danger: 'border-[#B8352B]/30 bg-[#FDF2F0] text-[#B8352B]',
        wood: 'border-[#7C5D43]/25 bg-[#7C5D43]/10 text-[#7C5D43]',
        solidDanger: 'border-[#B8352B] bg-[#B8352B] text-[#FFFDF7]',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export const Badge: React.FC<BadgeProps> = ({ className, tone, ...props }) => (
  <span className={cn(badgeVariants({ tone }), className)} {...props} />
);
