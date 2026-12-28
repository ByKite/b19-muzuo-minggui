import * as React from 'react';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { cn } from '../../lib/utils';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: React.ReactNode;
  readonly disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  readonly value: T;
  readonly onValueChange: (value: T) => void;
  readonly options: readonly SegmentedOption<T>[];
  readonly ariaLabel: string;
  readonly size?: 'sm' | 'md';
  readonly fullWidth?: boolean;
  readonly className?: string;
}

/**
 * Concentric Segmented Control built on Radix ToggleGroup.
 * Outer track: 10px radius + 4px padding -> Inner active pill: 6px radius (exact concentric math).
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  size = 'md',
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-[var(--radius-lg)] border border-[#DDD7CA] bg-[#E8E3D8]/80 p-1',
        fullWidth && 'grid w-full',
        className,
      )}
      style={fullWidth ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}
    >
      {options.map((opt) => (
        <ToggleGroup.Item
          key={opt.value}
          value={opt.value}
          disabled={opt.disabled}
          className={cn(
            'btn-press inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] font-medium whitespace-nowrap text-[#5C5E55] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1F2A22] disabled:pointer-events-none disabled:opacity-50',
            'data-[state=on]:bg-[#FFFDF7] data-[state=on]:font-semibold data-[state=on]:text-[#1F211C] data-[state=on]:shadow-[0_1px_2px_rgba(31,33,28,0.08)]',
            'hover:text-[#1F211C]',
            size === 'sm' ? 'min-h-[28px] px-2.5 text-[12px]' : 'min-h-[34px] px-3.5 text-[13px]',
          )}
        >
          {opt.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
