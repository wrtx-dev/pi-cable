/**
 * 会话目录绝对化（AGENTS.md §0.2 第 1 条例外）。
 *
 * 这条规则的价值在「守卫的基准」：相对路径必须按 **workspace** 解析，
 * 与 Pi 子进程的解析方式一致；否则守卫判安全、Pi 却写进配置目录。
 */

import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isSessionDirPending, resolveSessionDir } from "./session-dir";

describe("resolveSessionDir", () => {
  it("空值返回 null（不传 --session-dir）", () => {
    expect(resolveSessionDir(undefined, "/work")).toBeNull();
    expect(resolveSessionDir("", "/work")).toBeNull();
    expect(resolveSessionDir("   ", "/work")).toBeNull();
  });

  it("绝对路径原样返回（不做归一化之外的改写）", () => {
    expect(resolveSessionDir("/var/sessions", "/work")).toBe("/var/sessions");
  });

  it("相对路径按 workspace 解析（不是应用进程 cwd）", () => {
    expect(resolveSessionDir(".pi/agent", "/home/me/proj")).toBe("/home/me/proj/.pi/agent");
    expect(resolveSessionDir("../shared", "/home/me/proj")).toBe("/home/me/shared");
  });

  it("没有 workspace 时退回进程 cwd（与 Pi 的 cwd 一致）", () => {
    expect(resolveSessionDir("sessions", undefined)).toBe(resolve(process.cwd(), "sessions"));
  });
});

describe("isSessionDirPending", () => {
  const base = "/home/me/proj";

  it("配置值与生效值一致时不需要重启", () => {
    expect(isSessionDirPending("/var/sessions", "/var/sessions", base)).toBe(false);
    expect(isSessionDirPending("", null, base)).toBe(false);
  });

  it("尾斜杠 / 相对写法归一化后相等则不算改动", () => {
    expect(isSessionDirPending("/var/sessions/", "/var/sessions", base)).toBe(false);
    expect(isSessionDirPending("./sessions", "/home/me/proj/sessions", base)).toBe(false);
  });

  it("改值或清空时需要重启应用", () => {
    expect(isSessionDirPending("/var/other", "/var/sessions", base)).toBe(true);
    expect(isSessionDirPending("", "/var/sessions", base)).toBe(true);
    expect(isSessionDirPending("/var/sessions", null, base)).toBe(true);
  });

  it("相对路径用**启动时**的基准判定（切换项目不会误报）", () => {
    // 启动时基准是 base → 生效值 /home/me/proj/sessions；
    // 即使之后 lastWorkspace 变成别的目录，判定仍用 base。
    expect(isSessionDirPending("sessions", "/home/me/proj/sessions", base)).toBe(false);
  });
});
