import React, { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import { RED_TEAM_META } from '../../shared/engine';
import type { Market, RedTeamAttackId } from '../../shared/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

interface RedTeamMenuProps {
  readonly hasActiveBlock?: boolean;
  readonly onTriggerAttack: (attackId: RedTeamAttackId, targetMarket: Market) => void;
  readonly onRunNaiveAiTrap: () => void;
  readonly onRestoreAllClean: () => void;
  readonly aiBusy: boolean;
}

export const RedTeamMenu: React.FC<RedTeamMenuProps> = ({
  hasActiveBlock = false,
  onTriggerAttack,
  onRunNaiveAiTrap,
  onRestoreAllClean,
  aiBusy,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant={hasActiveBlock ? 'danger' : 'secondary'}
          size="sm"
          className="gap-1.5"
        >
          <ShieldAlert
            className={`h-3.5 w-3.5 ${hasActiveBlock ? 'text-[#B8352B]' : 'text-[#7C5D43]'}`}
            aria-hidden="true"
          />
          <span>红队测试</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
        </Button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="popover-panel z-50 max-h-[82dvh] w-[min(368px,calc(100vw-24px))] overflow-y-auto rounded-[var(--radius-card)] border border-[#D6D0C3] bg-[#FFFDF7] p-3.5 shadow-[var(--shadow-popover)]"
        >
          <div className="mb-2.5 border-b border-[#EAE5D9] pb-2.5">
            <div className="font-serif-muye text-[15px] font-semibold text-[#1F211C]">
              防伪门禁红队注入（6 类高频失真）
            </div>
            <div className="mt-0.5 text-[12px] text-[#5C5E55]">
              注入单市场篡改，验证 0 ms 阻断与其余三国 Δ0 隔离
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            {RED_TEAM_META.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onTriggerAttack(item.id, item.market);
                  setOpen(false);
                }}
                className="btn-press hover-surface flex min-h-[44px] w-full items-start justify-between gap-2 rounded-[var(--radius-md)] border border-[#E2DCCF] bg-[#FAF7F0] p-2.5 text-left transition-colors hover:border-[#BFB8A9]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#1F211C]">
                    <Badge tone="danger" className="font-mono-tech px-1.5 py-0 text-[11px] font-semibold">
                      {item.market} · {item.ruleTag}
                    </Badge>
                    <span className="truncate">{item.labelZh}</span>
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#5C5E55]">{item.detailZh}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-3 flex flex-col gap-1.5 border-t border-[#EAE5D9] pt-3">
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => {
                onRunNaiveAiTrap();
                setOpen(false);
              }}
              className="btn-press flex min-h-[40px] w-full items-center justify-between rounded-[var(--radius-md)] border border-[#9A5B13]/35 bg-[#FBF4E6] px-3 py-2 text-left text-[12.5px] font-medium text-[#1F211C] hover:border-[#9A5B13]/60 disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" aria-hidden="true" />
                <span>对照实验：裸大模型直译 SG 页</span>
              </span>
              <Badge tone="warn" className="font-mono-tech text-[11px]">拦截</Badge>
            </button>

            <Button
              variant="subtle"
              size="md"
              onClick={() => {
                onRestoreAllClean();
                setOpen(false);
              }}
              className="w-full"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>全部恢复为主档合规基线</span>
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
