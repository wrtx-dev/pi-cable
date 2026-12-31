/** 远程 Windows 平台辅助（AGENTS.md §4.2）。 */

import { describe, expect, it } from "vitest";
import {
  base64Utf8,
  buildInteractivePowerShellCommand,
  buildPowerShellCommand,
  isWindowsRemoteOs,
  isWindowsRemotePath,
  psUtf8Expression,
  quoteCmdArg,
} from "./remote-platform";

describe("remote-platform", () => {
  it("识别 Windows os 与绝对路径（盘符 / UNC）", () => {
    expect(isWindowsRemoteOs("Windows")).toBe(true);
    expect(isWindowsRemoteOs("Windows_NT")).toBe(true);
    expect(isWindowsRemoteOs("Linux")).toBe(false);
    expect(isWindowsRemotePath("C:\\Users\\u\\proj")).toBe(true);
    expect(isWindowsRemotePath("D:/work")).toBe(true);
    expect(isWindowsRemotePath("\\\\server\\share")).toBe(true);
    expect(isWindowsRemotePath("/srv/app")).toBe(false);
    expect(isWindowsRemotePath("C:relative")).toBe(false);
  });

  it("路径用 Base64 传进 PowerShell，不拼原字符", () => {
    const value = "C:\\a ' $b";
    const encoded = base64Utf8(value);
    expect(Buffer.from(encoded, "base64").toString("utf8")).toBe(value);
    const expression = psUtf8Expression(value);
    expect(expression).toContain(encoded);
    expect(expression).not.toContain(value);
  });

  it("包装 PowerShell 脚本并关闭进度 / 设 UTF-8 输出", () => {
    for (const command of [
      buildPowerShellCommand("Write-Output 'x'"),
      buildInteractivePowerShellCommand("Set-Location x"),
    ]) {
      expect(command).toContain("powershell ");
      const match = /-EncodedCommand ([A-Za-z0-9+/=]+)$/u.exec(command);
      expect(match).not.toBeNull();
      const script = Buffer.from(match?.[1] ?? "", "base64").toString("utf16le");
      expect(script).toContain("$ProgressPreference='SilentlyContinue'");
      expect(script).toContain("[Console]::OutputEncoding=[Text.Encoding]::UTF8");
    }
    expect(buildPowerShellCommand("x")).toContain("-NonInteractive");
    expect(buildInteractivePowerShellCommand("x")).toContain("-NoExit");
    expect(buildInteractivePowerShellCommand("x")).not.toContain("-NonInteractive");
  });

  it("cmd 参数用双引号包住并转义内部引号", () => {
    expect(quoteCmdArg("C:\\Program Files\\pi.cmd")).toBe('"C:\\Program Files\\pi.cmd"');
    expect(quoteCmdArg('a"b')).toBe('"a""b"');
  });
});
