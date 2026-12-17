/**
 * 写入目标守卫（AGENTS.md §0.2 第 1 条例外）。
 *
 * 规则：应用可以把写入目标交给 Pi（`--session-dir`）、建 workspace、导出到用户选的路径，
 * 但这些目标**不能落在 Pi 的配置目录里**（唯一豁免：Pi 自己的 `<agentDir>/sessions`）。
 *
 * 这里只测纯路径判断；三个入口是否调用它由 `redline.test.ts` 的源码扫描保证。
 */

import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { checkWritableTarget, checkWritableTargetReal } from "./pi-agent-config";

/**
 * 本次测试的 agent 目录。
 *
 * 用 `mkdtemp` 而不是硬编码 `/tmp/...`：并行跑测试或残留目录会互踩。
 * 在 `beforeAll` 里创建，路径本身不需要事先存在（守卫只看字符串）。
 */
let AGENT = "";

beforeAll(async () => {
  AGENT = await mkdtemp(join(tmpdir(), "pi-cable-agent-test-"));
});

afterEach(() => {
  delete process.env.PI_GUI_AGENT_DIR;
  delete process.env.PI_CODING_AGENT_DIR;
});

describe("checkWritableTargetReal", () => {
  it("符号链接指回配置目录时同样拒绝", async () => {
    useAgentDir();
    const dir = await mkdtemp(join(tmpdir(), "pi-cable-guard-"));
    try {
      // 目标必须真实存在，否则 realpath 失败会回退到字面路径（那是正确行为）。
      await mkdir(AGENT, { recursive: true });
      const link = join(dir, "link-to-agent");
      await symlink(AGENT, link);
      await expect(checkWritableTargetReal(join(link, "settings.json"))).resolves.toBeTruthy();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("普通路径放行（agent 目录存在时也走 realpath 分支）", async () => {
    useAgentDir();
    const dir = await mkdtemp(join(tmpdir(), "pi-cable-guard-ok-"));
    try {
      await mkdir(AGENT, { recursive: true });
      await expect(checkWritableTargetReal(join(dir, "out.html"))).resolves.toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("realpath 版同样只豁免 <agentDir>/sessions", async () => {
    useAgentDir();
    await mkdir(join(AGENT, "sessions"), { recursive: true });
    try {
      const allow = { allowDefaultSessions: true };
      await expect(checkWritableTargetReal(join(AGENT, "sessions"), allow)).resolves.toBeNull();
      await expect(
        checkWritableTargetReal(join(AGENT, "sessions", "x"), allow),
      ).resolves.toBeNull();
      await expect(
        checkWritableTargetReal(join(AGENT, "settings.json"), allow),
      ).resolves.toBeTruthy();
      // 不带选项时，sessions 目录同样被拒（workspace / 导出目标）。
      await expect(checkWritableTargetReal(join(AGENT, "sessions"))).resolves.toBeTruthy();
    } finally {
      await rm(join(AGENT, "sessions"), { recursive: true, force: true });
    }
  });
});

/**
 * 设置覆盖目录。
 */
function useAgentDir(): void {
  // 同时设置两个根：常见情形是「本应用与 Pi 用同一个目录」。
  // 双根不同的情形单独有用例。
  process.env.PI_GUI_AGENT_DIR = AGENT;
  process.env.PI_CODING_AGENT_DIR = AGENT;
}

describe("isInsideAgentDir（通过 checkWritableTarget 观察）", () => {
  it("目录自身与子路径都算在内", () => {
    useAgentDir();
    expect(checkWritableTarget(AGENT)).toBeTruthy();
    expect(checkWritableTarget(join(AGENT, "settings.json"))).toBeTruthy();
    expect(checkWritableTarget(join(AGENT, "sessions", "x.jsonl"))).toBeTruthy();
  });

  it("前缀相同但不是子路径的目录不算（`agent-other`）", () => {
    useAgentDir();
    expect(checkWritableTarget(`${AGENT}-other`)).toBeNull();
    expect(checkWritableTarget("/tmp")).toBeNull();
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

  it("Pi 自己的 sessions 目录只对 `--session-dir` 豁免", () => {
    useAgentDir();
    // workspace / 导出目标不传这个选项：在配置目录里建目录或写文件仍然违规。
    expect(checkWritableTarget(join(AGENT, "sessions"))).not.toBeNull();
    expect(checkWritableTarget(join(AGENT, "sessions", "--proj--"))).not.toBeNull();

    const allow = { allowDefaultSessions: true };
    expect(checkWritableTarget(join(AGENT, "sessions"), allow)).toBeNull();
    expect(checkWritableTarget(join(AGENT, "sessions", "--proj--"), allow)).toBeNull();
    // 豁免不能扩散到 sessions 之外的配置目录路径。
    expect(checkWritableTarget(join(AGENT, "settings.json"), allow)).not.toBeNull();
  });
});

describe("双根（本应用覆盖目录 ≠ Pi 真实目录）", () => {
  it("Pi 真实目录里的写入同样拒绝；sessions 豁免只给 Pi 真实目录", async () => {
    process.env.PI_GUI_AGENT_DIR = AGENT;
    const realPi = await mkdtemp(join(tmpdir(), "pi-cable-real-pi-"));
    process.env.PI_CODING_AGENT_DIR = realPi;
    try {
      // 落进 Pi 真实目录：拒绝（即使本应用的目录是另一个）。
      expect(checkWritableTarget(join(realPi, "settings.json"))).toBeTruthy();
      // Pi 真实目录的 sessions：`--session-dir` 豁免。
      expect(checkWritableTarget(join(realPi, "sessions"), { allowDefaultSessions: true })).toBeNull();
      // 本应用覆盖目录的 sessions：**不**豁免（Pi 不会写那里）。
      expect(checkWritableTarget(join(AGENT, "sessions"), { allowDefaultSessions: true })).toBeTruthy();
    } finally {
      await rm(realPi, { recursive: true, force: true });
    }
  });
});

describe("realpath 版的双根豁免", () => {
  it("只有 Pi 真实根的 sessions 被豁免", async () => {
    process.env.PI_GUI_AGENT_DIR = AGENT;
    const realPi = await mkdtemp(join(tmpdir(), "pi-cable-real-pi-"));
    process.env.PI_CODING_AGENT_DIR = realPi;
    try {
      await mkdir(join(AGENT, "sessions"), { recursive: true });
      await mkdir(join(realPi, "sessions"), { recursive: true });
      const allow = { allowDefaultSessions: true };

      await expect(checkWritableTargetReal(join(realPi, "sessions"), allow)).resolves.toBeNull();
      await expect(checkWritableTargetReal(join(realPi, "settings.json"), allow)).resolves.toBeTruthy();
      // 本应用覆盖目录不是 Pi 的写入目标：其 sessions 不享受豁免。
      await expect(checkWritableTargetReal(join(AGENT, "sessions"), allow)).resolves.toBeTruthy();
    } finally {
      await rm(join(AGENT, "sessions"), { recursive: true, force: true });
      await rm(realPi, { recursive: true, force: true });
    }
  });
});
