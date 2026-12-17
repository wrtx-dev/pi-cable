/**
 * Pi 运行时设置的归一化（AGENTS.md §19.2 第一层、§0.2 第 6 条）。
 *
 * 这里的值**来自 `get_state`**（Pi 的运行时真值），不读也不写任何配置文件。
 * 四个开关通过 RPC setter 下发，由 **Pi 自己**决定是否落盘 —— 应用不碰
 * `settings.json`（见 §0 红线）。
 */

import type { PiRuntimeSettings } from "../shared/types";

/**
 * 归一化运行时设置视图。
 *
 * @param state `get_state` 的原始 data。
 * @returns 运行时设置视图。
 */
export function buildRuntimeSettings(state: Record<string, unknown> | undefined): PiRuntimeSettings {
  const steering = state?.steeringMode === "all" ? "all" : "one-at-a-time";
  const followUp = state?.followUpMode === "all" ? "all" : "one-at-a-time";

  return {
    steeringMode: steering,
    followUpMode: followUp,
    autoCompaction: state?.autoCompactionEnabled !== false,
    autoRetry: state?.autoRetryEnabled !== false,
  };
}
