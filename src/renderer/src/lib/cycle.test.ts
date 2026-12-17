/**
 * 模型 / 思考等级循环的下标运算（AGENTS.md §7.13）。
 *
 * 为什么单独测：反向切换没有 RPC，只能「在可用列表里取前一项」，
 * 而首项要回绕到末项、找不到当前项时要能退回第一个 —— 这些都是边界，
 * 写错了会表现为「按一次没反应」或「跳到最后一项」。
 */

import { describe, expect, it } from "vitest";
import type { ModelInfo } from "@shared/types";
import {
  findModelIndex,
  findValueIndex,
  pickPreviousModel,
  pickPreviousValue,
  previousIndex,
} from "./cycle";

/**
 * 造一个模型条目（只填界面用到的字段）。
 *
 * @param provider 提供商。
 * @param id 模型 id。
 * @returns 模型信息。
 */
function model(provider: string, id: string): ModelInfo {
  return { provider, id, name: id, contextWindow: 1000, reasoning: false };
}

describe("previousIndex", () => {
  it("反向首尾相接", () => {
    expect(previousIndex(2, 3)).toBe(1);
    expect(previousIndex(0, 3)).toBe(2);
  });

  it("没有当前项（-1）时从末项开始", () => {
    expect(previousIndex(-1, 3)).toBe(2);
  });

  it("列表为空时返回 -1（调用方据此判断无可切换）", () => {
    expect(previousIndex(0, 0)).toBe(-1);
  });

  it("越界下标按末项处理（不返回一个会被当成 undefined 的下标）", () => {
    expect(previousIndex(9, 3)).toBe(2);
  });
});

describe("pickPreviousModel", () => {
  it("取前一项，首位回绕到末项", () => {
    const models = [model("a", "1"), model("a", "2")];
    expect(pickPreviousModel(models, { provider: "a", id: "2" })?.id).toBe("1");
    expect(pickPreviousModel(models, { provider: "a", id: "1" })?.id).toBe("2");
  });

  it("只有一个模型时返回 null（避免把同一个模型再 set 一遍）", () => {
    expect(pickPreviousModel([model("a", "1")], { provider: "a", id: "1" })).toBeNull();
    expect(pickPreviousModel([], { provider: "a", id: "1" })).toBeNull();
  });

  it("当前模型不在列表里时从末项开始", () => {
    const models = [model("a", "1"), model("a", "2")];
    expect(pickPreviousModel(models, { provider: "x", id: "9" })?.id).toBe("2");
    expect(pickPreviousModel(models, undefined)?.id).toBe("2");
  });
});

describe("pickPreviousValue", () => {
  it("取前一项并回绕", () => {
    expect(pickPreviousValue(["off", "low", "high"], "high")).toBe("low");
    expect(pickPreviousValue(["off", "low"], "off")).toBe("low");
  });

  it("只有一个等级或找不到时返回 null", () => {
    expect(pickPreviousValue(["off"], "off")).toBeNull();
    expect(pickPreviousValue([], "off")).toBeNull();
    // 未知等级：按末项算，末项恰好等于当前值时返回 null。
    expect(pickPreviousValue(["a", "b"], "b")).toBe("a");
  });
});

describe("findModelIndex", () => {
  it("provider 与 id 一起比较（同一 id 可能被多个 provider 提供）", () => {
    const models = [model("anthropic", "sonnet"), model("opencode-go", "sonnet")];
    expect(findModelIndex(models, { provider: "opencode-go", id: "sonnet" })).toBe(1);
  });

  it("找不到或没有当前模型时返回 -1", () => {
    expect(findModelIndex([model("a", "x")], { provider: "a", id: "y" })).toBe(-1);
    expect(findModelIndex([model("a", "x")], undefined)).toBe(-1);
  });
});

describe("findValueIndex", () => {
  it("返回值在列表中的下标", () => {
    expect(findValueIndex(["off", "low", "high"], "high")).toBe(2);
  });

  it("未知值或未定义时返回 -1", () => {
    expect(findValueIndex(["off", "low"], "max")).toBe(-1);
    expect(findValueIndex(["off", "low"], undefined)).toBe(-1);
  });
});
