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
          className="btn-press inline-flex min-h-[34px] items-center gap-1 px-1.5 text-[13px] font-medium text-[#141615] hover:text-[#23529A]"
        >
          <span>红队测试</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#525854]" />
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="popover-panel z-50 max-h-[82dvh] w-[min(356px,calc(100vw-24px))] overflow-y-auto border border-[#141615] bg-white p-3 shadow-xl"
        >
          <div className="mb-2 border-b border-[#E1E3E0] pb-2">
            <div className="text-[13.5px] font-semibold text-[#141615]">
              防伪门禁红队注入（6 类高频翻车）
            </div>
            <div className="text-[12px] text-[#525854]">
              注入单市场篡改，验证 0ms 阻断与其余三国 Δ0 隔离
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
                className="btn-press hover-surface flex min-h-[44px] w-full items-start justify-between gap-2 border border-[#E1E3E0] p-2.5 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#141615]">
                    <span className="font-mono-tech border border-[#C2362B]/40 bg-[#C2362B]/10 px-1 text-[11px] font-semibold text-[#C2362B]">
                      {item.market} · {item.ruleTag}
                    </span>
                    <span className="truncate">{item.labelZh}</span>
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#525854]">{item.detailZh}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="mt-2.5 space-y-1.5 border-t border-[#E1E3E0] pt-2.5">
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => {
                onRunNaiveAiTrap();
                setOpen(false);
              }}
              className="btn-press flex min-h-[42px] w-full items-center justify-between border border-[#A86B14]/50 bg-[#A86B14]/10 px-2.5 py-2 text-left text-[12.5px] font-medium text-[#141615]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#A86B14]" />
                <span>对照实验：裸大模型直译 SG 页</span>
              </span>
              <span className="font-mono-tech shrink-0 text-[11px] text-[#A86B14]">拦截</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onRestoreAllClean();
                setOpen(false);
              }}
              className="btn-press hover-surface flex min-h-[42px] w-full items-center justify-center gap-1.5 border border-[#C5C9C4] bg-[#F4F5F3] px-2.5 py-1.5 text-[13px] font-medium text-[#141615]"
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
