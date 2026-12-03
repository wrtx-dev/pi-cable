/**
 * 设置页的通用小部件。
 *
 * 把「一个标题 + 一句说明 + 控件」的重复结构收敛成组件，
 * 让四个分类表单保持同样的排版节奏。
 */

import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/**
 * 一行设置项。
 *
 * @param props.label 设置名。
 * @param props.description 作用说明（可选）。
 * @param props.children 控件。
 * @param props.overridden 被环境变量覆盖时的说明；有值时控件应只读。
 */
export function SettingRow({
  label,
  description,
  children,
  overridden,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
  overridden?: string;
}): JSX.Element {
  const { t } = useSettings();
  return (
    <div className="border-b border-border py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 flex-1">
          <div className="t-label text-xs">{label}</div>
          {description ? (
            <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
          {/* 被环境变量覆盖时如实说明原因，不静默忽略用户输入。 */}
          {overridden ? (
            <p className="mt-1 text-2xs text-amber-600 dark:text-amber-500">
              {t("settings.overriddenByEnv", { name: overridden })}
            </p>
          ) : null}
        </div>
        <div className="shrink-0">{children}</div>
      </div>
    </div>
  );
}

/**
 * 设置页的分组标题。
 *
 * @param props.title 标题。
 * @param props.description 组说明。
 */
export function SettingsGroup({
  title,
  description,
}: {
  title: string;
  description?: string;
}): JSX.Element {
  return (
    <div className="mb-3 mt-7 first:mt-0">
      <h3 className="t-section flex items-center gap-2 text-muted-foreground">
        {/* 一条短竖条：黑白界面里用结构而不是颜色区分层级。 */}
        <span className="h-3 w-[2px] rounded-full bg-foreground/60" aria-hidden />
        {title}
      </h3>
      {description ? (
        // 组说明比行标签更轻：它是「这一组讲什么」，不该和设置名抢同一层。
        <p className="mt-1.5 text-xs font-normal leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
    </div>
  );
}

/**
 * 分段选择器（用于 2–4 个互斥选项）。
 *
 * @param props.options 选项列表。
 * @param props.value 当前值。
 * @param props.onChange 变更回调。
 * @param props.disabled 是否禁用。
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md border border-border p-0.5",
        disabled && "pointer-events-none opacity-50",
      )}
      role="radiogroup"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded px-2 py-1 text-2xs transition-colors",
            value === option.value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-accent",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * 开关。
 *
 * 用原生 checkbox + 视觉切换，避免为两个布尔项引入额外依赖。
 *
 * @param props.checked 是否开启。
 * @param props.onChange 变更回调。
 * @param props.disabled 是否禁用。
 */
export function Toggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-5 w-9 rounded-full transition-colors",
        checked ? "bg-primary" : "bg-muted",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 size-4 rounded-full bg-background shadow transition-transform",
          checked ? "translate-x-4.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

/**
 * 数字步进器（字号这类小范围整数）。
 *
 * @param props.value 当前值。
 * @param props.min 最小值。
 * @param props.max 最大值。
 * @param props.onChange 变更回调。
 */
export function NumberStepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}): JSX.Element {
  const { t } = useSettings();
  return (
    <div className="inline-flex items-center gap-0.5 rounded-md border border-border p-0.5">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        className="rounded px-2 py-1 text-2xs text-muted-foreground transition-colors hover:bg-accent disabled:opacity-40"
        aria-label={t("common.decrease")}
      >
        −
      </button>
      <span className="w-8 text-center font-mono text-2xs">{value}</span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        className="rounded px-2 py-1 text-2xs text-muted-foreground transition-colors hover:bg-accent disabled:opacity-40"
        aria-label={t("common.increase")}
      >
        +
      </button>
    </div>
  );
}
