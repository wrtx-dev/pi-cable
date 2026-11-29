import { describe, expect, it } from "vitest";
import { clampIndex, isAlertRequest, isDrawerRequest, splitRequests } from "./extension-ui-queue";
import type { ExtensionUiDialogRequest } from "@shared/types";

const select = (id: string): ExtensionUiDialogRequest => ({
  id,
  method: "select",
  title: `q-${id}`,
  options: ["a", "b"],
});
const input = (id: string): ExtensionUiDialogRequest => ({ id, method: "input", title: `q-${id}` });
const editor = (id: string): ExtensionUiDialogRequest => ({ id, method: "editor", title: `q-${id}` });
const confirm = (id: string): ExtensionUiDialogRequest => ({ id, method: "confirm", title: `q-${id}` });

describe("分类", () => {
  it("select/input/editor 进抽屉，confirm 进告警", () => {
    expect(isDrawerRequest(select("1"))).toBe(true);
    expect(isDrawerRequest(input("2"))).toBe(true);
    expect(isDrawerRequest(editor("3"))).toBe(true);
    expect(isDrawerRequest(confirm("4"))).toBe(false);
    expect(isAlertRequest(confirm("4"))).toBe(true);
  });

  it("拆分保持到达顺序", () => {
    const split = splitRequests([select("1"), confirm("2"), input("3"), confirm("4")]);
    expect(split.drawer.map((item) => item.id)).toEqual(["1", "3"]);
    expect(split.alerts.map((item) => item.id)).toEqual(["2", "4"]);
  });

  it("没有请求时两路都为空", () => {
    expect(splitRequests([])).toEqual({ drawer: [], alerts: [] });
  });
});

describe("clampIndex", () => {
  it("夹紧到合法区间", () => {
    expect(clampIndex(-1, 3)).toBe(0);
    expect(clampIndex(0, 3)).toBe(0);
    expect(clampIndex(2, 3)).toBe(2);
    expect(clampIndex(9, 3)).toBe(2);
  });

  it("队列为空时返回 0，非法输入也返回 0", () => {
    expect(clampIndex(5, 0)).toBe(0);
    expect(clampIndex(Number.NaN, 3)).toBe(0);
    expect(clampIndex(1.7, 3)).toBe(1);
  });
});
