import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    readonly title: string;
    readonly description?: string;
    readonly side?: 'right' | 'bottom';
    readonly widthClass?: string;
  }
>(({ className, children, title, description, side = 'right', widthClass = 'sm:max-w-[540px]', ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#1F211C]/35 backdrop-blur-[2px] transition-opacity" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed z-50 flex flex-col bg-[#FFFDF7] text-[#1F211C] shadow-[var(--shadow-popover)] focus:outline-none',
        side === 'right'
          ? cn('inset-y-0 right-0 w-full border-l border-[#D6D0C3]', widthClass)
          : 'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-[var(--radius-modal)] border-t border-[#D6D0C3]',
        className,
      )}
      {...props}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E5DFD2] bg-[#F8F5EE] px-5 py-3.5">
        <div className="min-w-0">
          <DialogPrimitive.Title className="font-serif-muye text-[17px] font-semibold text-[#1F211C]">
            {title}
          </DialogPrimitive.Title>
          {description && (
            <DialogPrimitive.Description className="mt-0.5 text-[12.5px] text-[#5C5E55]">
              {description}
            </DialogPrimitive.Description>
          )}
        </div>
        <DialogPrimitive.Close
          aria-label="关闭抽屉"
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-[#5C5E55] transition-colors hover:bg-[#E8E3D8] hover:text-[#1F211C]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </DialogPrimitive.Close>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
SheetContent.displayName = 'SheetContent';
