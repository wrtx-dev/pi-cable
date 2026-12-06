/**
 * 工作文案随机选择的单测（AGENTS.md §7.1）。
 *
 * 关心两件事：下标永远落在池子里；连着两轮不会出现同一句。
 */

import { describe, expect, it } from "vitest";
import { pickWorkPhraseIndex, WORK_PHRASE_KEYS } from "./work-phrases";

describe("pickWorkPhraseIndex", () => {
  it("随机源给边界值也落在合法范围", () => {
    expect(pickWorkPhraseIndex(undefined, () => 0)).toBe(0);
    expect(pickWorkPhraseIndex(undefined, () => 0.999999)).toBe(WORK_PHRASE_KEYS.length - 1);
    expect(pickWorkPhraseIndex(undefined, () => 1)).toBe(WORK_PHRASE_KEYS.length - 1);
  });

  it("不会与上一句重复（撞上就顺延一格）", () => {
    const first = pickWorkPhraseIndex(undefined, () => 0.5);
    const second = pickWorkPhraseIndex(first, () => 0.5);
    expect(second).not.toBe(first);
    expect(second).toBe((first + 1) % WORK_PHRASE_KEYS.length);
  });

  it("首尾相接：最后一句撞上时环回第一句", () => {
    const last = WORK_PHRASE_KEYS.length - 1;
    expect(pickWorkPhraseIndex(last, () => 0.999999)).toBe(0);
  });

  it("文案池至少有 20 句（够撑住多轮不重复）", () => {
    expect(WORK_PHRASE_KEYS.length).toBeGreaterThanOrEqual(20);
  });
});
