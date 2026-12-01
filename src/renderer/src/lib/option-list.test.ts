import { describe, expect, it } from "vitest";
import { composeChoiceAnswer, isMultiSelectHint, parseNumberedOptions } from "./option-list";

describe("parseNumberedOptions", () => {
  it("解析多行编号（1) / 2. / 3、），并保留说明文字", () => {
    const text = "选择要启用的功能：\n1) 登录\n2. 支付\n3、搜索";
    expect(parseNumberedOptions(text)).toEqual({
      intro: "选择要启用的功能：",
      options: [
        { key: "1", label: "登录" },
        { key: "2", label: "支付" },
        { key: "3", label: "搜索" },
      ],
    });
  });

  it("解析 [1] 与字母编号", () => {
    expect(parseNumberedOptions("[1] 甲\n[2] 乙")?.options).toEqual([
      { key: "1", label: "甲" },
      { key: "2", label: "乙" },
    ]);
    expect(parseNumberedOptions("A) foo\nB) bar")?.options).toEqual([
      { key: "A", label: "foo" },
      { key: "B", label: "bar" },
    ]);
  });

  it("只有一项或没有编号时返回 null", () => {
    expect(parseNumberedOptions("1) 只有一个")).toBeNull();
    expect(parseNumberedOptions("请选择：登录 / 支付")).toBeNull();
    expect(parseNumberedOptions("")).toBeNull();
  });

  it("正文里夹着编号句子不会被误判为多选", () => {
    // 只有一行匹配 → 不足两项
    expect(parseNumberedOptions("说明：1) 先安装依赖，然后再运行")).toBeNull();
  });
});

describe("isMultiSelectHint", () => {
  it("题干出现「哪些 / 多选」判为多选", () => {
    expect(isMultiSelectHint("选择要启用的哪些功能")).toBe(true);
    expect(isMultiSelectHint("可多选")).toBe(true);
  });

  it("占位提示带逗号判为多选", () => {
    expect(isMultiSelectHint("选择功能", "如 1,3")).toBe(true);
  });

  it("默认按单选处理", () => {
    expect(isMultiSelectHint("选择一项", "如 1")).toBe(false);
    expect(isMultiSelectHint("选择功能")).toBe(false);
  });
});

describe("composeChoiceAnswer", () => {
  it("逗号连接，保持选择顺序", () => {
    expect(composeChoiceAnswer(["1", "3"])).toBe("1,3");
    expect(composeChoiceAnswer([])).toBe("");
  });
});
