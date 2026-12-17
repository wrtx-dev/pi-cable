/** 过程折叠区收起后的滚动位置修正（AGENTS.md §7.3）。 */

import { describe, expect, it } from "vitest";
import { revealCollapsedHeaderScrollTop } from "./chat-scroll";

describe("revealCollapsedHeaderScrollTop", () => {
  it("标题在视口上方时，把标题拉回视口顶部", () => {
    expect(revealCollapsedHeaderScrollTop(4200, 80, 100)).toBe(4200 - 20);
  });

  it("标题在视口下方时保持滚动位置不变", () => {
    expect(revealCollapsedHeaderScrollTop(0, 100, 100)).toBe(0);
    expect(revealCollapsedHeaderScrollTop(100, 420, 100)).toBe(100);
  });

  it("结果不会小于 0", () => {
    expect(revealCollapsedHeaderScrollTop(10, 0, 100)).toBe(0);
    expect(revealCollapsedHeaderScrollTop(0, 50, 100)).toBe(0);
  });
});
