/**
 * `remote-workspace.ts` 的单测（AGENTS.md §4.2、§7.10）。
 *
 * 只测纯函数：路径引用与 Pi 配置目录判定的规则如果错了，
 * 要么远端命令被注入拆坏，要么在 Pi 的配置目录里建目录（§0.1）。
 */

import { describe, expect, it } from "vitest";
import {
  buildWindowsPrepareWorkspaceScript,
  isPiConfigPath,
  quoteRemotePath,
} from "./remote-workspace";

describe("quoteRemotePath", () => {
  it("`~` 交给远端展开", () => {
    expect(quoteRemotePath("~")).toBe('"$HOME"');
  });

  it("`~/x` 用 $HOME + 单引号段拼接，避免本机猜测远端家目录", () => {
    expect(quoteRemotePath("~/proj")).toBe(`"$HOME"/'proj'`);
  });

  it("含空格的绝对路径整体单引号包裹", () => {
    expect(quoteRemotePath("/srv/my app")).toBe("'/srv/my app'");
  });

  it("路径里的单引号被正确转义（不会提前闭合）", () => {
    expect(quoteRemotePath("/a'b")).toBe(`'/a'\\''b'`);
  });

  it("`$` 与反引号在单引号内不被展开", () => {
    expect(quoteRemotePath("/x/$HOME/`id`")).toBe("'/x/$HOME/`id`'");
  });
});

describe("isPiConfigPath", () => {
  it("拦截 Pi 自己的配置目录（各种写法）", () => {
    for (const path of ["~/.pi", "~/.pi/agent", "/home/u/.pi/x", "/Users/u/.pi/agent"]) {
      expect(isPiConfigPath(path)).toBe(true);
    }
  });

  it("不放行看起来相似但不属于 Pi 的目录", () => {
    for (const path of ["~/projects/.pixel", "~/.piconf", "/srv/.pi-app/x", "/home/u/proj"]) {
      expect(isPiConfigPath(path)).toBe(false);
    }
  });
});

describe("相对路径与 .pi 拦截（评审补）", () => {
  it("拒绝相对路径（会按远端家目录落定，且绕过 .pi 检查）", async () => {
    const { prepareRemoteWorkspace } = await import("./remote-workspace");
    expect((await prepareRemoteWorkspace("h", ".pi/agent")).ok).toBe(false);
    expect((await prepareRemoteWorkspace("h", "proj")).ok).toBe(false);
  });

  it("相对形式的 .pi 也判定为 Pi 配置目录", () => {
    expect(isPiConfigPath(".pi/agent")).toBe(true);
    expect(isPiConfigPath("/root/.pi")).toBe(true);
  });
});

describe("$HOME 形式（验收发现）", () => {
  it("不会在本地校验阶段被拒（交给远端展开）", async () => {
    const { prepareRemoteWorkspace } = await import("./remote-workspace");
    // 主机名不存在 → 只在进入 ssh 之前做本地校验，因此这里断言的是错误内容不是「请填写绝对路径」。
    const result = await prepareRemoteWorkspace("no-such-host.invalid", "$HOME/proj", true);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error.includes("请填写绝对路径")).toBe(false);
  }, 30000);
});

describe("Windows workspace 支持", () => {
  it("拦截 Windows 路径里的 .pi 段（含反斜杠）", () => {
    expect(isPiConfigPath("C:\\Users\\u\\.pi\\agent")).toBe(true);
    expect(isPiConfigPath("C:\\Users\\u\\proj")).toBe(false);
  });

  it("生成 PowerShell 准备脚本：mkdir 受 create 控制、退出码 3/4/6", () => {
    const create = buildWindowsPrepareWorkspaceScript("C:\\w\\proj", true);
    expect(create).toContain("$create = $true");
    expect(create).toContain("Test-PiPath");
    expect(create).toContain("exit 6");
    expect(create).toContain("Write-Output $item.FullName");
    expect(buildWindowsPrepareWorkspaceScript("C:\\w\\proj", false)).toContain(
      "$create = $false",
    );
    // 原始路径经 Base64 传入。
    expect(create).not.toContain("C:\\w\\proj");
  });
});
