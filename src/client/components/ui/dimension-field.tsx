import React, { useEffect, useId, useState } from 'react';
import { Camera } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface DimensionFieldProps {
  readonly fieldKey?: string;
  readonly indexTag?: string; // e.g. '①', '②'
  readonly label: string;
  readonly valueCm: number | null;
  readonly source?: 'preset' | 'manual' | 'photo';
  readonly uncertaintyCm?: number | null;
  readonly hint?: string;
  readonly min?: number;
  readonly max?: number;
  readonly unit?: string;
  readonly placeholder?: string;
  readonly highlighted?: boolean;
  readonly onFocusField?: () => void;
  readonly onBlurField?: () => void;
  readonly onChangeCm: (nextCm: number | null) => void;
  readonly onOpenCamera?: () => void;
  readonly compact?: boolean;
}

/**
 * Human-first numeric dimension input (`Field` + `InputGroup` pattern):
 * - Separates draft string from parsed numeric value so clearing/typing "85." never snaps back
 * - Uses `type="text" inputMode="decimal"` to avoid browser scroll-wheel hijacking & native spinners
 * - 16px on mobile to prevent iOS auto-zoom; >= 40px touch height
 */
export const DimensionField: React.FC<DimensionFieldProps> = ({
  fieldKey,
  indexTag,
  label,
  valueCm,
  source,
  uncertaintyCm,
  hint,
  min = 1,
  max = 999,
  unit = 'cm',
  placeholder = '请输入',
  highlighted = false,
  onFocusField,
  onBlurField,
  onChangeCm,
  onOpenCamera,
  compact = false,
}) => {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(valueCm === null ? '' : String(valueCm));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!focused) {
      setDraft(valueCm === null ? '' : String(valueCm));
      setErrorMsg(null);
    }
  }, [valueCm, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[^\d.]/g, '');
    // Prevent multiple decimals
    const parts = raw.split('.');
    const clean = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : raw;
    setDraft(clean);
    setErrorMsg(null);

    if (clean === '') {
      onChangeCm(null);
      return;
    }
    const parsed = Number(clean);
    if (!Number.isFinite(parsed)) return;
    if (parsed >= min && parsed <= max) {
      onChangeCm(Math.round(parsed * 10) / 10);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    onBlurField?.();
    if (draft.trim() === '') {
      setErrorMsg(null);
      onChangeCm(null);
      return;
    }
    const parsed = Number(draft);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      setErrorMsg(`请输入 ${min}–${max} ${unit}`);
      onChangeCm(null);
      return;
    }
    const rounded = Math.round(parsed * 10) / 10;
    setDraft(String(rounded));
    setErrorMsg(null);
    if (valueCm === null || Math.abs(rounded - valueCm) > 1e-6) {
      onChangeCm(rounded);
    }
  };

  const sourceTag =
    source === 'photo'
      ? uncertaintyCm
        ? `拍照 ±${uncertaintyCm.toFixed(1)}`
        : '拍照'
      : source === 'manual'
        ? '实测'
        : null;

  return (
    <div
      className="flex flex-col gap-1"
      onMouseEnter={() => onFocusField?.()}
      onMouseLeave={() => {
        if (!focused) onBlurField?.();
      }}
    >
      <div className="flex items-center justify-between gap-1.5">
        <label
          htmlFor={id}
          className="flex min-w-0 items-center gap-1 text-[12.5px] font-medium text-[#3F4139]"
        >
          {indexTag && (
            <span
              className={cn(
                'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold transition-colors',
                highlighted || focused
                  ? 'bg-[#1F2A22] text-[#FFFDF7]'
                  : 'bg-[#E8E3D8] text-[#5C5E55]',
              )}
            >
              {indexTag}
            </span>
          )}
          <span className="truncate">{label}</span>
        </label>

        <div className="flex shrink-0 items-center gap-1.5">
          {sourceTag && (
            <span
              className={cn(
                'font-mono-tech rounded-[var(--radius-xs)] px-1.5 py-0.5 text-[10.5px] font-medium',
                source === 'photo'
                  ? 'bg-[#FBF3E5] text-[#9A5B13]'
                  : 'bg-[#EBF4EE] text-[#23533A]',
              )}
            >
              {sourceTag}
            </span>
          )}
          {onOpenCamera && (
            <button
              type="button"
              onClick={onOpenCamera}
              title="拍照测量该项尺寸"
              className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11.5px] font-medium text-[#7C5D43] transition-colors hover:bg-[#EFECE3] hover:text-[#1F211C]"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">拍照</span>
            </button>
          )}
        </div>
      </div>

      <div
        className={cn(
          'flex items-center overflow-hidden rounded-[var(--radius-md)] border bg-[#FFFDF7] transition-colors',
          errorMsg
            ? 'border-[#B8352B] ring-1 ring-[#B8352B]/25'
            : highlighted || focused
              ? 'border-[#1F2A22] ring-2 ring-[#1F2A22]/15'
              : 'border-[#CFC8B9] hover:border-[#9E9585]',
          compact ? 'h-9' : 'h-10',
        )}
      >
        <input
          id={id}
          data-field-key={fieldKey}
          type="text"
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={errorMsg ? 'true' : undefined}
          placeholder={placeholder}
          value={draft}
          onChange={handleChange}
          onFocus={(e) => {
            setFocused(true);
            onFocusField?.();
            e.currentTarget.select();
          }}
          onBlur={handleBlur}
          className="font-mono-tech h-full min-w-0 flex-1 bg-transparent px-2.5 text-[16px] font-semibold text-[#1F211C] placeholder:font-normal placeholder:text-[#A39E92] focus:outline-none sm:text-[14.5px]"
        />
        <span className="shrink-0 select-none border-l border-[#EAE4D7] bg-[#F8F5EE] px-2.5 text-[12px] font-medium text-[#6B6B63]">
          {unit}
        </span>
      </div>

      {errorMsg ? (
        <p className="text-[11.5px] text-[#B8352B]" role="alert">
          {errorMsg}
        </p>
      ) : hint ? (
        <p className="text-[11.5px] leading-snug text-[#787870]">{hint}</p>
      ) : null}
    </div>
  );
};
