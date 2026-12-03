/**
 * 设置页的左栏导航（AGENTS.md §7.6）。
 *
 * 与对话态的侧栏**同一列、同一宽度**（240px、canvas 底）：切换视图时列宽不跳，
 * 品牌行也留在原地（§7.5）。返回按钮不在这里 —— 它在主区顶行（§7.5）。
 *
 * 选中项沿用「会话列表选中态」的语言：灰底上的一块白色 pill。
 */

import { BrandBar } from "@renderer/components/BrandBar";
import { useSettings } from "@renderer/hooks/useSettings";
import { SETTINGS_SECTIONS, type SettingsPane } from "@renderer/lib/settings-sections";
import { cn } from "@renderer/lib/utils";

/**
 * 设置页左栏导航。
 *
 * @param props.platform 当前平台，品牌行据此给 macOS 红绿灯让位。
 * @param props.active 当前选中的分类。
 * @param props.onChange 切换分类。
 */
export function SettingsNav({
  platform,
  active,
  onChange,
}: {
  platform: string | undefined;
  active: SettingsPane;
  onChange: (pane: SettingsPane) => void;
}): JSX.Element {
  const { t } = useSettings();

  return (
    <aside className="flex w-60 shrink-0 flex-col bg-canvas">
      <BrandBar platform={platform} />

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-1">
        <ul className="space-y-0.5">
          {SETTINGS_SECTIONS.map(({ key, labelKey, icon: Icon }) => {
            const selected = key === active;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => onChange(key)}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors duration-150",
                    selected
                      ? // 灰底上的白色 pill：与侧栏的当前会话同一套「抬起」语言。
                        "bg-background font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{t(labelKey)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
