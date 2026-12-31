/**
 * `probeRemote` 的 Windows 回退（AGENTS.md §4.2）。
 *
 * 用 mock 的 runSsh 验证：POSIX 探测返回 0 但拿不到 OS（Windows cmd 执行多行脚本）
 * 或非 255 失败时回退 PowerShell 探测；ssh 连接失败 255 不二次探测。
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const runSshMock = vi.hoisted(() => vi.fn());
vi.mock("./ssh-exec", () => ({
  runSsh: runSshMock,
  summarizeSshError: (text: string) => text.trim(),
}));

import { probeRemote } from "./ssh-probe";

const result = (over: Partial<{ code: number | null; stdout: string; stderr: string; timedOut: boolean; spawnError: string }>) => ({
  code: 0,
  stdout: "",
  stderr: "",
  timedOut: false,
  ...over,
});

beforeEach(() => {
  runSshMock.mockReset();
});

describe("probeRemote Windows 回退", () => {
  it("POSIX 成功时直接解析，不调用 PowerShell", async () => {
    runSshMock.mockResolvedValue(
      result({ stdout: "Linux\nx86_64\n/usr/local/bin/pi\n/usr/local/bin\n" }),
    );
    await expect(probeRemote("host")).resolves.toEqual({
      ok: true,
      os: "Linux",
      arch: "x86_64",
      piPath: "/usr/local/bin/pi",
      pathPrefix: "/usr/local/bin",
    });
    expect(runSshMock).toHaveBeenCalledTimes(1);
  });

  it("POSIX 退出 0 但 os 为 unknown 时回退 PowerShell（Windows cmd）", async () => {
    runSshMock
      .mockResolvedValueOnce(result({ stdout: "unknown\nunknown\n\n\n" }))
      .mockResolvedValueOnce(
        result({ stdout: "Windows\nx64\nC:\\Users\\u\\.pi\\agent\\bin\\pi.cmd\n\n" }),
      );
    await expect(probeRemote("host")).resolves.toEqual({
      ok: true,
      os: "Windows",
      arch: "x64",
      piPath: "C:\\Users\\u\\.pi\\agent\\bin\\pi.cmd",
      pathPrefix: undefined,
    });
    expect(String(runSshMock.mock.calls[1]?.[1])).toContain("powershell ");
  });

  it("POSIX 非 255 失败时回退 PowerShell", async () => {
    runSshMock
      .mockResolvedValueOnce(result({ code: 1, stderr: "'uname' 不是内部或外部命令" }))
      .mockResolvedValueOnce(result({ stdout: "Windows\narm64\n\n\n" }));
    await expect(probeRemote("host")).resolves.toMatchObject({
      ok: true,
      os: "Windows",
      arch: "arm64",
    });
  });

  it("ssh 连接失败（255）不重试并返回可读错误", async () => {
    runSshMock.mockResolvedValue(result({ code: 255, stderr: "Permission denied (publickey)" }));
    await expect(probeRemote("host")).resolves.toEqual({
      ok: false,
      error: "Permission denied (publickey)",
    });
    expect(runSshMock).toHaveBeenCalledTimes(1);
  });

  it("Windows 回退也失败时保留原 POSIX 错误", async () => {
    runSshMock
      .mockResolvedValueOnce(result({ code: 1, stderr: "shell failed" }))
      .mockResolvedValueOnce(result({ code: 1, stderr: "powershell failed" }));
    await expect(probeRemote("host")).resolves.toEqual({ ok: false, error: "shell failed" });
  });
});
