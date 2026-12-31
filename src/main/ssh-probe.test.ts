/**
 * `ssh-probe.ts` 的单测（AGENTS.md §4.2）。
 *
 * 只测输出解析：真连主机需要网络与凭据，放在人工验收里做。
 */

import { describe, expect, it } from "vitest";
import { parseProbeOutput } from "./ssh-probe";

describe("parseProbeOutput", () => {
  it("解析 Linux 主机的四行输出（含 PATH 前缀）", () => {
    expect(
      parseProbeOutput("Linux\nx86_64\n/home/u/.pi/agent/bin/pi\n/home/u/.nvm/versions/node/v22/bin\n"),
    ).toEqual({
      os: "Linux",
      arch: "x86_64",
      piPath: "/home/u/.pi/agent/bin/pi",
      pathPrefix: "/home/u/.nvm/versions/node/v22/bin",
    });
  });

  it("没有可用前缀时 pathPrefix 为 undefined", () => {
    expect(parseProbeOutput("Linux\nx86_64\n/usr/local/bin/pi\n\n").pathPrefix).toBeUndefined();
  });

  it("找不到 pi 时 piPath 为 undefined", () => {
    const result = parseProbeOutput("Darwin\narm64\n\n");
    expect(result.os).toBe("Darwin");
    expect(result.piPath).toBeUndefined();
  });

  it("容忍 CRLF、空行与 unknown 占位", () => {
    const result = parseProbeOutput("unknown\r\naarch64\r\n");
    expect(result.os).toBeUndefined();
    expect(result.arch).toBe("aarch64");
  });

  it("解析 Windows 探测输出（Windows / x64 / pi.cmd）", () => {
    expect(
      parseProbeOutput("Windows\nx64\nC:\\Users\\u\\.pi\\agent\\bin\\pi.cmd\n\n"),
    ).toEqual({
      os: "Windows",
      arch: "x64",
      piPath: "C:\\Users\\u\\.pi\\agent\\bin\\pi.cmd",
      pathPrefix: undefined,
    });
  });

  it("完全空的输出不会抛出", () => {
    expect(parseProbeOutput("")).toEqual({ os: undefined, arch: undefined, piPath: undefined });
  });
});
