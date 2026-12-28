import React, { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, RotateCcw, Sparkles } from 'lucide-react';
import { RED_TEAM_META } from '../../shared/engine';
import type { Market, RedTeamAttackId } from '../../shared/types';

interface RedTeamMenuProps {
  readonly onTriggerAttack: (attackId: RedTeamAttackId, targetMarket: Market) => void;
  readonly onRunNaiveAiTrap: () => void;
  readonly onRestoreAllClean: () => void;
  readonly aiBusy: boolean;
}

export const RedTeamMenu: React.FC<RedTeamMenuProps> = ({
  onTriggerAttack,
  onRunNaiveAiTrap,
  onRestoreAllClean,
  aiBusy,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="btn-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[#1F2A22] px-3.5 text-[12.5px] font-medium tracking-[0.04em] text-[#FFFDF7] hover:bg-[#2A382E]"
        >
          <span>红队测试</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#FFFDF7]/80" />
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="popover-panel z-50 max-h-[82dvh] w-[min(360px,calc(100vw-24px))] overflow-y-auto border border-[#1F211C] bg-[#FFFDF7] p-3.5 shadow-xl"
        >
          <div className="mb-2.5 border-b border-[#D6D0C3] pb-2">
            <div className="font-serif-muye text-[15px] font-semibold text-[#1F211C]">
              防伪门禁红队注入（6 类高频失真）
            </div>
            <div className="text-[12px] text-[#5C5E55]">
              注入单市场篡改，验证 0 ms 阻断与其余三国 Δ0 隔离
            </div>
          </div>

          <div className="space-y-1.5">
            {RED_TEAM_META.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onTriggerAttack(item.id, item.market);
                  setOpen(false);
                }}
                className="btn-press hover-surface flex min-h-[44px] w-full items-start justify-between gap-2 border border-[#D6D0C3] bg-[#F3F0E8]/45 p-2.5 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#1F211C]">
                    <span className="font-mono-tech border border-[#B8352B]/40 bg-[#B8352B]/10 px-1.5 text-[11px] font-semibold text-[#B8352B]">
                      {item.market} · {item.ruleTag}
                    </span>
                    <span className="truncate">{item.labelZh}</span>
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#5C5E55]">{item.detailZh}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-2.5 space-y-1.5 border-t border-[#D6D0C3] pt-2.5">
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => {
                onRunNaiveAiTrap();
                setOpen(false);
              }}
              className="btn-press flex min-h-[42px] w-full items-center justify-between border border-[#9A5B13]/45 bg-[#9A5B13]/10 px-2.5 py-2 text-left text-[12.5px] font-medium text-[#1F211C]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
                <span>对照实验：裸大模型直译 SG 页</span>
              </span>
              <span className="font-mono-tech shrink-0 text-[11px] font-semibold text-[#9A5B13]">拦截</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onRestoreAllClean();
                setOpen(false);
              }}
              className="btn-press hover-surface flex min-h-[42px] w-full items-center justify-center gap-1.5 border border-[#BFB8A9] bg-[#F3F0E8] px-2.5 py-1.5 text-[13px] font-medium text-[#1F211C]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>全部恢复为主档合规基线</span>
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
