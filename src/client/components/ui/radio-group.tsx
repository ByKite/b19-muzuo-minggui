import React from 'react';
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import { cn } from '../../lib/utils';

export const RadioGroup = React.forwardRef<
  React.ComponentRef<typeof RadioGroupPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root>
>(({ className, ...props }, ref) => (
  <RadioGroupPrimitive.Root
    ref={ref}
    className={cn('grid gap-2', className)}
    {...props}
  />
));
RadioGroup.displayName = RadioGroupPrimitive.Root.displayName;

export const RadioGroupCardItem = React.forwardRef<
  React.ComponentRef<typeof RadioGroupPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <RadioGroupPrimitive.Item
    ref={ref}
    className={cn(
      'btn-press cursor-pointer rounded-[var(--radius-lg)] border border-[#D6D0C3] bg-[#FFFDF7] p-2.5 text-left transition-colors',
      'hover:border-[#A9A190]',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2A22]/25',
      'data-[state=checked]:border-[#1F2A22] data-[state=checked]:bg-[#FFFDF7] data-[state=checked]:ring-1 data-[state=checked]:ring-[#1F2A22] data-[state=checked]:shadow-[var(--shadow-xs)]',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    {children}
  </RadioGroupPrimitive.Item>
));
RadioGroupCardItem.displayName = 'RadioGroupCardItem';
