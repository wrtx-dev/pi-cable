/**
 * 模型与思考等级的「循环切换」（AGENTS.md §7.13，对齐 TUI 的
 * `app.model.cycleForward/Backward` 与 `app.thinking.cycle`）。
 *
 * 正向切换用 RPC 的 `cycle_model` / `cycle_thinking_level`（Pi 自己决定顺序，
 * 也自己处理 scoped models）。**反向切换没有对应的 RPC**，因此这里提供纯函数：
 * 在「当前可用列表」里取前一项（首尾相接），由调用方再调 `set_model` /
 * `set_thinking_level`。
 *
 * 只做下标运算与「取前一项」，便于单测覆盖「首项回绕到末项」「列表只有一个」这类边界。
 * 上游 RPC 一旦支持 `direction`（core 已支持，RPC 层尚未透传），这套前端逻辑即可删除。
 */

import type { ModelInfo } from "@shared/types";

/**
 * 取上一个下标（首尾相接）。
 *
 * @param index 当前下标；`-1` 表示「没有当前项」。
 * @param length 列表长度。
 * @returns 上一个下标；列表为空时返回 -1；越界下标按「末项」处理。
 */
export function previousIndex(index: number, length: number): number {
  if (length <= 0) return -1;
  if (index < 0 || index >= length) return length - 1;
  return index === 0 ? length - 1 : index - 1;
}

/**
 * 在模型列表里定位当前模型。
 *
 * 按 `provider` + `id` 一起比较：同一个模型 id 可能被多个 provider 提供，
 * 只比 id 会在多 provider 下切到错误的那一个。
 *
 * @param models 可用模型列表。
 * @param current 当前模型（`get_state` 的 `model`）。
 * @returns 下标；找不到时 -1。
 */
export function findModelIndex(
  models: ModelInfo[],
  current: { provider: string; id: string } | undefined,
): number {
  if (!current) return -1;
  return models.findIndex(
    (model) => model.provider === current.provider && model.id === current.id,
  );
}

/**
 * 在字符串列表里定位当前值。
 *
 * @param values 列表（例如思考等级）。
 * @param current 当前值。
 * @returns 下标；找不到时 -1。
 */
export function findValueIndex(values: string[], current: string | undefined): number {
  if (current === undefined) return -1;
  return values.indexOf(current);
}

/**
 * 在模型列表里取「上一个模型」。
 *
 * 反向切换没有 RPC，必须在前端自己算；这里把所有退化情形收在一处：
 * - 列表为空或只有一个模型 → null（不能把同一个模型再 `set_model` 一遍，
 *   那样界面会谎报「已切换」）；
 * - 目标与当前完全相同（provider + id）→ null；
 * - 当前模型不在列表里 → 从末项开始。
 *
 * @param models 可用模型列表。
 * @param current 当前模型。
 * @returns 上一个模型；无可切换时为 null。
 */
export function pickPreviousModel(
  models: ModelInfo[],
  current: { provider: string; id: string } | undefined,
): ModelInfo | null {
  if (models.length <= 1) return null;
  const index = findModelIndex(models, current);
  const target = models[previousIndex(index, models.length)];
  if (!target) return null;
  if (current && target.provider === current.provider && target.id === current.id) return null;
  return target;
}

/**
 * 在等级列表里取「上一个等级」。
 *
 * @param levels 可用等级。
 * @param current 当前等级。
 * @returns 上一个等级；无可切换时为 null。
 */
export function pickPreviousValue(levels: string[], current: string | undefined): string | null {
  if (levels.length <= 1) return null;
  const index = findValueIndex(levels, current);
  const target = levels[previousIndex(index, levels.length)];
  return target === current ? null : (target ?? null);
}
