/**
 * Pi 运行时设置归一化的单测（AGENTS.md §19）。
 *
 * 值来自 `get_state`（Pi 运行时真值），缺失 / 异常字段按默认值处理：
 * 两个投递模式非 `"all"` 即 `one-at-a-time`，两个开关只有显式 `false` 才关。
 */

import { describe, expect, it } from "vitest";
import { buildRuntimeSettings } from "./pi-runtime-settings";

describe("buildRuntimeSettings", () => {
  it("缺失 state 时回退默认值", () => {
    expect(buildRuntimeSettings(undefined)).toEqual({
      steeringMode: "one-at-a-time",
      followUpMode: "one-at-a-time",
      autoCompaction: true,
      autoRetry: true,
    });
  });

  it("读取合法值", () => {
    expect(
      buildRuntimeSettings({
        steeringMode: "all",
        followUpMode: "all",
        autoCompactionEnabled: false,
        autoRetryEnabled: false,
      }),
    ).toEqual({
      steeringMode: "all",
      followUpMode: "all",
      autoCompaction: false,
      autoRetry: false,
    });
  });

  it("非法类型回退安全默认", () => {
    expect(
      buildRuntimeSettings({
        steeringMode: "weird",
        followUpMode: 1,
        autoCompactionEnabled: "no",
        autoRetryEnabled: 0,
      }),
    ).toEqual({
      steeringMode: "one-at-a-time",
      followUpMode: "one-at-a-time",
      autoCompaction: true,
      autoRetry: true,
    });
  });
});
