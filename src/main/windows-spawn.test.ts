/**
 * Windows 可执行文件解析与批处理启动的单测（AGENTS.md §6.1、§20.3）。
 *
 * Windows 本地最难发现的回归：`pi` 实际是 `pi.cmd`，而 Node 22 禁止直接 spawn
 * `.cmd`（EINVAL）；这里用临时目录里的假批处理验证 PATH 解析与参数转义。
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildBatchCommandLine,
  quoteCmdArgument,
  resolveExecutablePath,
  spawnExecutable,
} from "./windows-spawn";

const isWindows = process.platform === "win32";

describe("buildBatchCommandLine / quoteCmdArgument（纯函数，跨平台可测）", () => {
  it("批处理命令与参数按二次解析规则引用：空格 / 元字符 / % / 内嵌引号 / 尾部反斜杠", () => {
    const line = buildBatchCommandLine("C:\\Program Files\\pi.cmd", [
      "--mode",
      "rpc",
      "50%PATH%",
      "a&b|c",
      'say "hi"',
      "C:\\dir with space\\",
    ]);
    expect(line).toBe(
      '"C:\\Program Files\\pi.cmd" "--mode" "rpc" "50%%cd:~,%PATH%%cd:~,%" "a&b|c" "say ""hi""" "C:\\dir with space\\\\"',
    );
  });

  it("cmd /c 单参数引用：双引号包裹、阻断 %、拒绝换行", () => {
    expect(quoteCmdArgument("C:\\w\\p&echo pwned")).toBe('"C:\\w\\p&echo pwned"');
    expect(quoteCmdArgument("C:\\100%\\x")).toBe('"C:\\100%%cd:~,%\\x"');
    expect(() => quoteCmdArgument("a\nb")).toThrow();
  });
});

describe("resolveExecutablePath", () => {
  it("非 Windows 平台原样返回（不引入任何解析）", () => {
    expect(resolveExecutablePath("pi", process.env, "linux")).toBe("pi");
    expect(resolveExecutablePath("/usr/local/bin/pi", process.env, "darwin")).toBe(
      "/usr/local/bin/pi",
    );
  });

  it.skipIf(!isWindows)("裸名按 PATH 与 PATHEXT 解析，优先真实 .cmd 而不是无扩展名脚本", () => {
    const dir = mkdtempSync(join(tmpdir(), "pc-winspawn-"));
    try {
      // 模拟 Pi 的 Windows 安装布局：同时存在 POSIX 用的 `pi` 与真正的 `pi.cmd`。
      writeFileSync(join(dir, "pi"), "#!/bin/sh\n");
      writeFileSync(join(dir, "pi.cmd"), "@echo off\r\necho 9.9.9\r\n");
      const env = { ...process.env, PATH: dir, PATHEXT: ".COM;.EXE;.BAT;.CMD" };
      // 扩展名大小写来自 PATHEXT；Windows 文件系统不区分大小写，比较时统一小写。
      expect(resolveExecutablePath("pi", env, "win32").toLowerCase()).toBe(
        win32.join(dir, "pi.cmd").toLowerCase(),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!isWindows)("绝对路径无扩展名时自动补全同目录的 .cmd", () => {
    const dir = mkdtempSync(join(tmpdir(), "pc-winspawn-"));
    try {
      const extensionless = join(dir, "pi");
      writeFileSync(extensionless, "#!/bin/sh\n");
      writeFileSync(`${extensionless}.cmd`, "@echo off\r\n");
      expect(resolveExecutablePath(extensionless, process.env, "win32").toLowerCase()).toBe(
        `${extensionless}.cmd`.toLowerCase(),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("spawnExecutable", () => {
  it.skipIf(!isWindows)("批处理文件经 cmd.exe 启动，参数中的空格 / 元字符 / % 原样送达", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pc-winspawn-"));
    try {
      const script = join(dir, "print-args.cjs");
      writeFileSync(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)));", "utf8");
      const batch = join(dir, "fake.cmd");
      writeFileSync(
        batch,
        `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`,
        "utf8",
      );
      mkdirSync(join(dir, "nested"), { recursive: true });
      const args = [
        "plain",
        "two words",
        "a&b|c",
        "50%PATH%",
        'say "hi"',
        "C:\\dir with space\\",
      ];
      const child = spawnExecutable(batch, args, {
        stdio: ["ignore", "pipe", "pipe"],
      });
      const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
        (resolve, reject) => {
          let stdout = "";
          let stderr = "";
          child.stdout?.on("data", (chunk: Buffer) => {
            stdout += chunk.toString("utf8");
          });
          child.stderr?.on("data", (chunk: Buffer) => {
            stderr += chunk.toString("utf8");
          });
          child.on("error", reject);
          child.on("close", (code) => resolve({ code, stdout, stderr }));
        },
      );
      expect(result.code, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual(args);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
