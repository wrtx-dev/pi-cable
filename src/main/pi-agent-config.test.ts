/**
 * 写入目标守卫（AGENTS.md §0.2 第 1 条例外）。
 *
 * 规则：应用可以把写入目标交给 Pi（`--session-dir`）、建 workspace、导出到用户选的路径，
 * 但这些目标**不能落在 Pi 的配置目录里**（唯一豁免：Pi 自己的 `<agentDir>/sessions`）。
 *
 * 这里只测纯路径判断；三个入口是否调用它由 `redline.test.ts` 的源码扫描保证。
 */

import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkWritableTarget, isInsideAgentDir } from "./pi-agent-config";

/** 固定的 agent 目录（通过环境变量注入，避免依赖真实 HOME）。 */
const AGENT = "/tmp/pi-cable-test-agent";

afterEach(() => {
  delete process.env.PI_GUI_AGENT_DIR;
});

/**
 * 设置覆盖目录。
 */
function useAgentDir(): void {
  process.env.PI_GUI_AGENT_DIR = AGENT;
}

describe("isInsideAgentDir", () => {
  it("目录自身与子路径都算在内", () => {
    useAgentDir();
    expect(isInsideAgentDir(AGENT)).toBe(true);
    expect(isInsideAgentDir(join(AGENT, "settings.json"))).toBe(true);
    expect(isInsideAgentDir(join(AGENT, "sessions", "x.jsonl"))).toBe(true);
  });

  it("前缀相同但不是子路径的目录不算（`agent-other`）", () => {
    useAgentDir();
    expect(isInsideAgentDir("/tmp/pi-cable-test-agent-other")).toBe(false);
    expect(isInsideAgentDir("/tmp")).toBe(false);
  });

  it("相对路径按 cwd 解析后判断", () => {
    useAgentDir();
    expect(isInsideAgentDir(".")).toBe(false);
  });
});

describe("checkWritableTarget", () => {
  it("配置目录之外的路径允许", () => {
    useAgentDir();
    expect(checkWritableTarget("/tmp/work/sessions")).toBeNull();
    expect(checkWritableTarget(resolve("/srv/project"))).toBeNull();
  });

  it("配置目录自身与其中的普通文件一律拒绝（文案随语言，断言含路径）", () => {
    useAgentDir();
    for (const target of [AGENT, join(AGENT, "settings.json"), join(AGENT, "models.json")]) {
      const error = checkWritableTarget(target);
      expect(error, target).toBeTruthy();
      expect(error).toContain(target);
    }
  });

  it("豁免 Pi 自己的 sessions 目录（与默认行为等价）", () => {
    useAgentDir();
    expect(checkWritableTarget(join(AGENT, "sessions"))).toBeNull();
    expect(checkWritableTarget(join(AGENT, "sessions", "--proj--"))).toBeNull();
  });
});
