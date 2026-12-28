import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

/**
 * Unified 4-tier button hierarchy (shadcn/ui + CVA pattern).
 * Radius locked to --radius-md (8px) across all actions; never mixes full-pill with 0px square.
 */
export const buttonVariants = cva(
  'btn-press inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-md)] font-medium tracking-[0.02em] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F2A22] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        // L1 Primary: Max 1 per viewport (terminal conversion / apply action)
        primary:
          'bg-[#1F2A22] text-[#FFFDF7] shadow-[0_1px_2px_rgba(31,42,34,0.18)] hover:bg-[#2A392E]',
        // L2 Secondary: Important supporting action (e.g. Photo Calibrator, Fit Check jump)
        secondary:
          'border border-[#C6BFB1] bg-[#FFFDF7] text-[#1F211C] shadow-[0_1px_2px_rgba(31,33,28,0.05)] hover:border-[#8F8777] hover:bg-[#FAF7F0]',
        // L3 Subtle: Quiet recessed action inside sidebars / drawers
        subtle:
          'border border-transparent bg-[#E8E3D8]/85 text-[#1F211C] hover:bg-[#DFD9CB]',
        // L4 Ghost: Low-priority utility / QA trigger (e.g. Red Team, Inline Edit, Log FAQ)
        ghost:
          'border border-transparent bg-transparent text-[#5C5E55] hover:bg-[#1F211C]/[0.05] hover:text-[#1F211C]',
        // Semantic Danger / Restore
        danger:
          'border border-[#B8352B]/55 bg-[#FDF2F0] text-[#B8352B] hover:border-[#B8352B] hover:bg-[#FCE6E3]',
      },
      size: {
        xs: 'min-h-[30px] rounded-[var(--radius-sm)] px-2.5 text-[12px]',
        sm: 'min-h-[34px] px-3 text-[12.5px]',
        md: 'min-h-[40px] px-3.5 text-[13px]',
        lg: 'min-h-[44px] px-5 text-[13.5px]',
        icon: 'size-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);
Button.displayName = 'Button';
