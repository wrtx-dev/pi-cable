/**
 * 左栏顶部品牌行（AGENTS.md §7.5）。
 *
 * 产品名与图标从原来的顶部横栏搬到左栏顶部：红绿灯（macOS）之下、
 * `＋新建工作区` 之上。它随侧栏一起移动，侧栏折叠时一起消失。
 *
 * 整行都是拖拽区：无边框窗口必须始终有一块可拖动窗口的地方，
 * 而左栏顶部是唯一不会被列表滚动带走的稳定区域。
 */

/** macOS 红绿灯占用的宽度（含左侧内边距），与主进程 `trafficLightPosition` 对应。 */
const MAC_TRAFFIC_LIGHT_WIDTH = 76;

/**
 * 应用标记（内联 SVG）。
 *
 * 与 `resources/icon.svg` 同构但做了 16px 级简化：暗板 + 暖白插头 + 几字缆线，
 * 小尺寸下不再画网格与套环（§17.2 的退化规则）。
 * 欢迎页用 56px 大标，品牌行用 24px（`size` 参数）。
 *
 * @param props.size 渲染尺寸（px）。
 */
export function AppMark({ size = 24 }: { size?: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id="pi-cable-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1C2129" />
          <stop offset="1" stopColor="#0B0E12" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#pi-cable-mark)" />
      <rect x="4" y="13" width="8" height="8" rx="2" fill="#E9E4D8" />
      <path
        d="M8 13 C7 10 9 7 12 6 C15 5 18 7 19 10"
        stroke="#E9E4D8"
        strokeWidth="1.8"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * 左栏品牌行。
 *
 * @param props.platform 当前平台，用于给 macOS 红绿灯让位；未知时按非 macOS 处理。
 */
export function BrandBar({ platform }: { platform: string | undefined }): JSX.Element {
  const isMac = platform === "darwin";

  return (
    <div
      // drag 只作用于这一层；子元素若将来加按钮必须显式 no-drag（§7.5）。
      className="drag-region flex h-11 shrink-0 select-none items-center gap-2 pl-4"
      style={isMac ? { paddingLeft: MAC_TRAFFIC_LIGHT_WIDTH } : undefined}
    >
      <AppMark />
      <span className="t-display text-base">Pi Cable</span>
    </div>
  );
}
