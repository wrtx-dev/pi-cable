/**
 * `ssh-probe.ts` 的单测（AGENTS.md §4.2）。
 *
 * 只测输出解析：真连主机需要网络与凭据，放在人工验收里做。
 */

import { describe, expect, it } from "vitest";
import { parseProbeOutput } from "./ssh-probe";

describe("parseProbeOutput", () => {
  it("解析 Linux 主机的三行输出", () => {
    expect(parseProbeOutput("Linux\nx86_64\n/usr/local/bin/pi\n")).toEqual({
      os: "Linux",
      arch: "x86_64",
      piPath: "/usr/local/bin/pi",
    });
  });

  it("pi 不在 PATH 时 piPath 为 undefined", () => {
    const result = parseProbeOutput("Darwin\narm64\n\n");
    expect(result.os).toBe("Darwin");
    expect(result.piPath).toBeUndefined();
  });

  it("容忍 CRLF、空行与 unknown 占位", () => {
    const result = parseProbeOutput("unknown\r\naarch64\r\n");
    expect(result.os).toBeUndefined();
    expect(result.arch).toBe("aarch64");
  });

  it("完全空的输出不会抛出", () => {
    expect(parseProbeOutput("")).toEqual({ os: undefined, arch: undefined, piPath: undefined });
  });
});
